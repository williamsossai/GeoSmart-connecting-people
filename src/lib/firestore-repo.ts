import type { User } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  AccessibleEventBranch,
  AdminAccessLogEntry,
  BlockedRelativeRecord,
  BranchAuditAction,
  BranchAuditLogEntry,
  BranchPermissionLevel,
  BranchPermissionRecord,
  BranchScope,
  CommunityConnectionType,
  CommunityType,
  CommunityWithConnection,
  ConsentRecord,
  ElderConsentMethod,
  FamilyEventRecord,
  FamilyEventRecurrence,
  FamilyEventRsvpRecord,
  FamilyEventRsvpStatus,
  FamilyEventSourceKind,
  FamilyEventType,
  FamilyGroup,
  FamilyGroupComment,
  FamilyGroupInvitationSummary,
  FamilyGroupMember,
  FamilyGroupPost,
  FamilyInvitationRecord,
  FamilyMemberWithPerson,
  FamilyStorySummary,
  FamilyTreeGraph,
  FamilyTreeNode,
  FieldVisibilityLevel,
  GeoSmartOverview,
  InvitationShareMode,
  KinProfileSuggestionRecord,
  KinSuggestionFactField,
  KinSuggestionKind,
  KinSuggestionPermissionProof,
  KinSuggestionStatus,
  KinshipDiscoveryMatch,
  LifeHighlightItem,
  PersonProfileFieldKey,
  PersonProfileFieldVisibilityMap,
  PlaceConnectionType,
  PlaceWithConnection,
  RelationshipConfidence,
  RelationshipType,
  SharedBranchMemberRecord,
  SharedBranchSummary,
  SharingAuditEntry,
  StoryItemKind,
  StoryMediaType,
  StoryNarratorMode,
  TraitCatalogEntry,
  TraitCategory,
  TraitSuggestionRecord,
  TraitSuggestionStatus,
  UserTraitSelection,
  VisibilitySetting,
} from '../types.ts';
import {
  DEFAULT_AVATAR_STYLE,
  isValidAvatarUrlString,
  normalizeAvatarStyle,
  type AvatarStyle,
} from './avatar-presets.ts';
import {
  DEFAULT_PROFILE_FIELD_VISIBILITY,
  PROFILE_FIELD_KEYS,
  PROFILE_FIELD_LABELS,
  computeNextAnnualOccurrenceYmd,
  deriveProfileVisibilityFromFields,
  formatFieldVisibilityLabel,
  normalizeFieldVisibility,
  normalizeIsoDateYmd,
  normalizeLanguagesList,
  normalizeLifeHighlightsList,
  safeFieldVisibilityLevel,
} from './profile-visibility.ts';
import {
  STARTER_TRAIT_CATALOG,
  isAllowedTraitCategory,
  matchTraitInCatalog,
  mergeTraitCatalog,
  normalizeTraitTerm,
  normalizeUserTraitsList,
  safeTraitCategory,
  type TraitCatalogMatch,
} from './trait-catalog.ts';
import {
  buildBranchOptions,
  buildInvitationLink,
  filterMembersForBranch,
  formatAuditActionLabel,
} from './branch-sharing.ts';
import {
  getRelationshipGenerationDelta,
  getGenerationTitle,
  resolveKinshipForChain,
  validateFamilyRecordConstraints,
} from './family-relationships.ts';
import {
  getInternalMetricsFs,
  getUtcIsoWeekInfo,
  reconcileInternalMetricsBaselineFs,
  BOOTSTRAP_ADMIN_EMAIL,
  recordAccountDeletedMetricFs,
  recordActiveFamilyThisWeekFs,
  recordHomePlaceTransitionMetricFs,
  recordInvitationAcceptedMetricFs,
  recordInvitationSentMetricFs,
  recordNewUserMetricFs,
  recordReturningUserIfEligibleFs,
  userHasHomePlaceSet,
} from './internal-metrics.ts';

export { getInternalMetricsFs };
const SUPPORTED_GENDERS = new Set(['female', 'male', 'non_binary', 'another', 'unspecified']);
const SUPPORTED_VISIBILITIES = new Set<VisibilitySetting>(['private', 'shared', 'public']);
const SUPPORTED_RELATIONSHIPS = new Set<RelationshipType>([
  'parent',
  'child',
  'spouse',
  'sibling',
  'grandparent',
  'grandchild',
  'relative',
  'other',
]);

function toNumericId(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = (hash >>> 0) % 2000000000;
  return positive >= 1 ? positive : 1;
}

function clamp(val: string | null | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function safeVisibility(val?: string | null): VisibilitySetting {
  if (val && SUPPORTED_VISIBILITIES.has(val as VisibilitySetting)) {
    return val as VisibilitySetting;
  }
  return 'private';
}

function safeGender(val?: string | null): string {
  if (val && SUPPORTED_GENDERS.has(val)) return val;
  return 'unspecified';
}

function safeRelationship(val?: string | null): RelationshipType {
  if (val && SUPPORTED_RELATIONSHIPS.has(val as RelationshipType)) {
    return val as RelationshipType;
  }
  return 'other';
}

function safeConfidence(val?: string | null): RelationshipConfidence {
  return val === 'unconfirmed' ? 'unconfirmed' : 'confirmed';
}

function generateSafeId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${raw}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function generateInviteCode(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function tsToIso(value: unknown): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function tsToMs(value: unknown): number {
  return new Date(tsToIso(value)).getTime();
}

export function getInverseRelationship(type: RelationshipType): RelationshipType {
  switch (type) {
    case 'parent':
      return 'child';
    case 'child':
      return 'parent';
    case 'spouse':
      return 'spouse';
    case 'sibling':
      return 'sibling';
    case 'grandparent':
      return 'grandchild';
    case 'grandchild':
      return 'grandparent';
    case 'relative':
      return 'relative';
    default:
      return 'other';
  }
}

function requireVerifiedCurrentUser(): User {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  if (!user.emailVerified) {
    throw new Error('Verify your email address before saving or modifying records.');
  }
  return user;
}

function isBootstrapAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL,
  );
}

interface UserAccountDoc {
  uid: string;
  numericId: number;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  otherNames: string;
  gender: string;
  isLiving: boolean;
  bio: string;
  tagline?: string;
  occupation?: string;
  currentCity?: string;
  languages?: string[];
  traits?: UserTraitSelection[];
  lifeHighlights?: LifeHighlightItem[];
  birthDate?: string;
  anniversaryDate?: string;
  fieldVisibility?: Partial<PersonProfileFieldVisibilityMap>;
  currentResidenceSummary: string;
  originSummary: string;
  avatarUrl?: string;
  avatarStyle?: AvatarStyle;
  visibility: VisibilitySetting;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  onboardingCompleted: boolean;
  alertsEnabled: boolean;
  activityReadAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

const USER_ACCOUNT_ALLOWED_KEYS = new Set<string>([
  'uid',
  'numericId',
  'email',
  'displayName',
  'firstName',
  'lastName',
  'otherNames',
  'gender',
  'isLiving',
  'bio',
  'tagline',
  'occupation',
  'currentCity',
  'languages',
  'traits',
  'lifeHighlights',
  'birthDate',
  'anniversaryDate',
  'fieldVisibility',
  'currentResidenceSummary',
  'originSummary',
  'avatarUrl',
  'avatarStyle',
  'visibility',
  'role',
  'status',
  'onboardingCompleted',
  'alertsEnabled',
  'activityReadAt',
  'createdAt',
  'updatedAt',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidSafeDocId(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
}

function isValidEmailFormat(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length >= 3 &&
    val.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)
  );
}

function isOfflineOrUnavailableError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code || '').toLowerCase();
  const msg = String((err as { message?: string } | null)?.message || err || '').toLowerCase();
  return (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

async function getUserDocFresh(uid: string): Promise<DocumentSnapshot> {
  const ref = doc(db, 'users', uid);
  try {
    return await getDocFromServer(ref);
  } catch (serverErr) {
    if (!isOfflineOrUnavailableError(serverErr)) {
      throw serverErr;
    }
    return await getDoc(ref);
  }
}

function buildUserAccountSanitizationPatch(
  rawExisting: Record<string, unknown>,
  fbUser?: User | null,
  targetUid?: string,
  hasPendingWrites = false,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const expectedUid = targetUid || fbUser?.uid || (typeof rawExisting.uid === 'string' ? rawExisting.uid : '');
  if (expectedUid && (!isValidSafeDocId(rawExisting.uid) || rawExisting.uid !== expectedUid)) {
    patch.uid = expectedUid;
  }

  if (
    typeof rawExisting.numericId !== 'number' ||
    !Number.isSafeInteger(rawExisting.numericId) ||
    rawExisting.numericId < 1
  ) {
    patch.numericId = toNumericId(expectedUid || 'member');
  }

  const authEmailLower = (fbUser?.email || '').trim().toLowerCase();
  if (!isValidEmailFormat(rawExisting.email) && isValidEmailFormat(authEmailLower)) {
    patch.email = authEmailLower;
  }

  const emailSource =
    typeof rawExisting.email === 'string' && rawExisting.email.trim()
      ? rawExisting.email.trim()
      : authEmailLower;

  const rawFirst = typeof rawExisting.firstName === 'string' ? rawExisting.firstName.trim() : '';
  const fallbackFirst = clamp(
    rawFirst ||
      (fbUser?.displayName || emailSource.split('@')[0] || 'Member').trim().split(/\s+/)[0] ||
      'Member',
    80,
  ) || 'Member';
  if (typeof rawExisting.firstName !== 'string' || rawFirst.length < 1 || rawExisting.firstName.length > 80) {
    patch.firstName = fallbackFirst;
  }
  const effectiveFirst = typeof patch.firstName === 'string' ? patch.firstName : (rawExisting.firstName as string);

  if (typeof rawExisting.lastName !== 'string' || rawExisting.lastName.length > 80) {
    patch.lastName = typeof rawExisting.lastName === 'string' ? rawExisting.lastName.slice(0, 80) : '';
  }
  const effectiveLast = typeof patch.lastName === 'string' ? patch.lastName : (rawExisting.lastName as string);

  if (typeof rawExisting.displayName !== 'string' || rawExisting.displayName.length > 120) {
    patch.displayName = clamp(
      (typeof rawExisting.displayName === 'string' ? rawExisting.displayName : '') ||
        `${effectiveFirst} ${effectiveLast}`.trim() ||
        'Member',
      120,
    );
  }

  if (typeof rawExisting.otherNames !== 'string' || rawExisting.otherNames.length > 120) {
    patch.otherNames = typeof rawExisting.otherNames === 'string' ? rawExisting.otherNames.slice(0, 120) : '';
  }

  if (typeof rawExisting.gender !== 'string' || !SUPPORTED_GENDERS.has(rawExisting.gender)) {
    patch.gender = 'unspecified';
  }

  if (typeof rawExisting.isLiving !== 'boolean') {
    patch.isLiving = true;
  }

  if (typeof rawExisting.bio !== 'string' || rawExisting.bio.length > 1500) {
    patch.bio = typeof rawExisting.bio === 'string' ? rawExisting.bio.slice(0, 1500) : '';
  }

  if (typeof rawExisting.currentResidenceSummary !== 'string' || rawExisting.currentResidenceSummary.length > 200) {
    patch.currentResidenceSummary =
      typeof rawExisting.currentResidenceSummary === 'string'
        ? rawExisting.currentResidenceSummary.slice(0, 200)
        : '';
  }

  if (typeof rawExisting.originSummary !== 'string' || rawExisting.originSummary.length > 200) {
    patch.originSummary =
      typeof rawExisting.originSummary === 'string' ? rawExisting.originSummary.slice(0, 200) : '';
  }

  if (typeof rawExisting.visibility !== 'string' || !SUPPORTED_VISIBILITIES.has(rawExisting.visibility as VisibilitySetting)) {
    patch.visibility = 'private';
  }

  if (rawExisting.role !== 'user' && rawExisting.role !== 'admin') {
    patch.role = 'user';
  }

  if (rawExisting.status !== 'active' && rawExisting.status !== 'suspended') {
    patch.status = 'active';
  }

  if (typeof rawExisting.onboardingCompleted !== 'boolean') {
    patch.onboardingCompleted = false;
  }

  if (typeof rawExisting.alertsEnabled !== 'boolean') {
    patch.alertsEnabled = true;
  }

  const hasPendingServerTimestampPlaceholder = (key: string) =>
    hasPendingWrites && key in rawExisting && rawExisting[key] === null;

  if (
    !hasPendingServerTimestampPlaceholder('activityReadAt') &&
    !isFirestoreTimestampLike(rawExisting.activityReadAt)
  ) {
    patch.activityReadAt = serverTimestamp();
  }

  if (
    !hasPendingServerTimestampPlaceholder('createdAt') &&
    !isFirestoreTimestampLike(rawExisting.createdAt)
  ) {
    patch.createdAt = serverTimestamp();
  }

  if ('tagline' in rawExisting && (typeof rawExisting.tagline !== 'string' || rawExisting.tagline.length > 160)) {
    patch.tagline = typeof rawExisting.tagline === 'string' ? rawExisting.tagline.slice(0, 160) : '';
  }

  if ('occupation' in rawExisting && (typeof rawExisting.occupation !== 'string' || rawExisting.occupation.length > 120)) {
    patch.occupation = typeof rawExisting.occupation === 'string' ? rawExisting.occupation.slice(0, 120) : '';
  }

  if ('currentCity' in rawExisting && (typeof rawExisting.currentCity !== 'string' || rawExisting.currentCity.length > 120)) {
    patch.currentCity = typeof rawExisting.currentCity === 'string' ? rawExisting.currentCity.slice(0, 120) : '';
  }

  if ('languages' in rawExisting) {
    const langs = rawExisting.languages;
    const validLangs =
      Array.isArray(langs) &&
      langs.length <= 12 &&
      langs.every((lang) => typeof lang === 'string' && lang.length >= 1 && lang.length <= 40);
    if (!validLangs) {
      patch.languages = normalizeLanguagesList(langs);
    }
  }

  if ('traits' in rawExisting) {
    const traitItems = rawExisting.traits;
    const allValidTraits =
      Array.isArray(traitItems) &&
      traitItems.length <= 24 &&
      traitItems.every(
        (item) =>
          isPlainRecord(item) &&
          typeof item.id === 'string' &&
          item.id.length >= 1 &&
          item.id.length <= 64 &&
          typeof item.name === 'string' &&
          item.name.length >= 1 &&
          item.name.length <= 80 &&
          isAllowedTraitCategory(item.category) &&
          Object.keys(item).every((k) => k === 'id' || k === 'name' || k === 'category'),
      );
    if (!allValidTraits || (Array.isArray(traitItems) && traitItems.length === 0)) {
      patch.traits = deleteField();
    }
  }

  if ('lifeHighlights' in rawExisting) {
    const items = rawExisting.lifeHighlights;
    const allValidHighlights =
      Array.isArray(items) &&
      items.length <= 12 &&
      items.every(
        (item) =>
          isPlainRecord(item) &&
          typeof item.id === 'string' &&
          item.id.length >= 1 &&
          item.id.length <= 64 &&
          typeof item.title === 'string' &&
          item.title.length >= 1 &&
          item.title.length <= 120 &&
          typeof item.period === 'string' &&
          item.period.length <= 40 &&
          typeof item.detail === 'string' &&
          item.detail.length <= 400 &&
          Object.keys(item).every((k) => k === 'id' || k === 'title' || k === 'period' || k === 'detail'),
      );
    if (!allValidHighlights || (Array.isArray(items) && items.length === 0)) {
      patch.lifeHighlights = deleteField();
    }
  }

  if ('birthDate' in rawExisting) {
    const rawBd = rawExisting.birthDate;
    const cleanBd = typeof rawBd === 'string' ? normalizeIsoDateYmd(rawBd) : '';
    if (typeof rawBd !== 'string' || (rawBd !== '' && cleanBd === '')) {
      patch.birthDate = cleanBd;
    }
  }

  if ('anniversaryDate' in rawExisting) {
    const rawAd = rawExisting.anniversaryDate;
    const cleanAd = typeof rawAd === 'string' ? normalizeIsoDateYmd(rawAd) : '';
    if (typeof rawAd !== 'string' || (rawAd !== '' && cleanAd === '')) {
      patch.anniversaryDate = cleanAd;
    }
  }

  if ('fieldVisibility' in rawExisting) {
    const fv = rawExisting.fieldVisibility;
    const allowedFvKeys = new Set<string>(PROFILE_FIELD_KEYS);
    const validFv =
      isPlainRecord(fv) &&
      Object.entries(fv).every(
        ([k, v]) => allowedFvKeys.has(k) && (v === 'private' || v === 'kin' || v === 'community'),
      );
    if (!validFv) {
      patch.fieldVisibility = normalizeFieldVisibility(
        isPlainRecord(fv) ? (fv as Partial<Record<PersonProfileFieldKey, string | null | undefined>>) : null,
        safeVisibility(typeof rawExisting.visibility === 'string' ? rawExisting.visibility : null),
      );
    }
  }

  if (
    'avatarUrl' in rawExisting &&
    (typeof rawExisting.avatarUrl !== 'string' ||
      rawExisting.avatarUrl.length > 500 ||
      !isValidAvatarUrlString(rawExisting.avatarUrl))
  ) {
    patch.avatarUrl = '';
  }

  if ('avatarStyle' in rawExisting) {
    const style = rawExisting.avatarStyle;
    const normalized = normalizeAvatarStyle(
      isPlainRecord(style) ? (style as Partial<AvatarStyle>) : null,
    );
    const hasExactShape =
      isPlainRecord(style) &&
      Object.keys(style).length === 5 &&
      style.mode === normalized.mode &&
      style.character === normalized.character &&
      style.backdrop === normalized.backdrop &&
      style.frame === normalized.frame &&
      style.flair === normalized.flair;
    if (!hasExactShape) {
      patch.avatarStyle = normalized;
    }
  }

  for (const key of Object.keys(rawExisting)) {
    if (!USER_ACCOUNT_ALLOWED_KEYS.has(key)) {
      patch[key] = deleteField();
    }
  }

  return patch;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = String((err as { code?: string } | null)?.code || '').toLowerCase();
  const msg = String((err as { message?: string } | null)?.message || err || '').toLowerCase();
  return code.includes('permission-denied') || msg.includes('missing or insufficient permissions');
}

function summarizeFieldTypesNonPii(record: Record<string, unknown>): Record<string, string> {
  const summary: Record<string, string> = {};
  for (const key of Object.keys(record).sort()) {
    const val = record[key];
    if (val === null) {
      summary[key] = 'null';
    } else if (Array.isArray(val)) {
      summary[key] = `array(${val.length})`;
    } else if (isFirestoreTimestampLike(val)) {
      summary[key] = 'timestamp';
    } else if (val && typeof val === 'object' && '_methodName' in (val as Record<string, unknown>)) {
      summary[key] = `sentinel:${String((val as { _methodName?: unknown })._methodName || 'field')}`;
    } else {
      summary[key] = typeof val;
    }
  }
  return summary;
}

const REQUIRED_USER_ACCOUNT_KEYS = [
  'uid',
  'numericId',
  'email',
  'displayName',
  'firstName',
  'lastName',
  'otherNames',
  'gender',
  'isLiving',
  'bio',
  'currentResidenceSummary',
  'originSummary',
  'visibility',
  'role',
  'status',
  'onboardingCompleted',
  'alertsEnabled',
  'activityReadAt',
  'createdAt',
  'updatedAt',
] as const;

function isServerTimestampSentinelLike(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      '_methodName' in (val as Record<string, unknown>) &&
      String((val as { _methodName?: unknown })._methodName) === 'serverTimestamp',
  );
}

function diagnoseUsersUpdateRejectionNonPii(
  caller: string,
  uid: string,
  existingDoc: Record<string, unknown>,
  payload: Record<string, unknown>,
  tokenClaims?: Record<string, unknown> | null,
): string {
  const mergedKeys = new Set<string>(Object.keys(existingDoc));
  const mergedDoc: Record<string, unknown> = { ...existingDoc };
  const addedKeys: string[] = [];
  const changedKeys: string[] = [];
  const removedKeys: string[] = [];

  for (const [key, val] of Object.entries(payload)) {
    const isDelete =
      Boolean(val) &&
      typeof val === 'object' &&
      '_methodName' in (val as Record<string, unknown>) &&
      String((val as { _methodName?: unknown })._methodName) === 'deleteField';
    if (isDelete) {
      mergedKeys.delete(key);
      delete mergedDoc[key];
      if (key in existingDoc) removedKeys.push(key);
    } else {
      mergedKeys.add(key);
      mergedDoc[key] = val;
      if (!(key in existingDoc)) {
        addedKeys.push(key);
      } else {
        changedKeys.push(key);
      }
    }
  }

  const missingRequired = REQUIRED_USER_ACCOUNT_KEYS.filter((k) => !mergedKeys.has(k));
  const extraKeys = Array.from(mergedKeys).filter((k) => !USER_ACCOUNT_ALLOWED_KEYS.has(k));
  const issues: string[] = [];
  if (missingRequired.length) issues.push(`missingReq=${missingRequired.join(',')}`);
  if (extraKeys.length) issues.push(`extraKeys=${extraKeys.join(',')}`);
  if (auth.currentUser?.uid !== uid) issues.push('authUidMismatch');
  if (!auth.currentUser?.emailVerified) issues.push('emailUnverified');
  if (tokenClaims && tokenClaims.email_verified !== true) issues.push('tokenUnverified');
  if (tokenClaims && typeof tokenClaims.email !== 'string') issues.push('noTokenEmail');

  const ruleFails: string[] = [];
  if (!isValidSafeDocId(uid)) ruleFails.push('badPathUid');
  if (!isValidSafeDocId(mergedDoc.uid) || mergedDoc.uid !== uid) ruleFails.push('badDocUid');
  if (typeof mergedDoc.numericId !== 'number' || !Number.isFinite(mergedDoc.numericId) || mergedDoc.numericId < 1) {
    ruleFails.push('badNumericId');
  }
  if (!isValidEmailFormat(mergedDoc.email)) ruleFails.push('badEmail');
  if (typeof mergedDoc.displayName !== 'string' || mergedDoc.displayName.length > 120) ruleFails.push('badDisplayName');
  if (typeof mergedDoc.firstName !== 'string' || mergedDoc.firstName.length < 1 || mergedDoc.firstName.length > 80) {
    ruleFails.push('badFirstName');
  }
  if (typeof mergedDoc.lastName !== 'string' || mergedDoc.lastName.length > 80) ruleFails.push('badLastName');
  if (typeof mergedDoc.otherNames !== 'string' || mergedDoc.otherNames.length > 120) ruleFails.push('badOtherNames');
  if (typeof mergedDoc.gender !== 'string' || !SUPPORTED_GENDERS.has(mergedDoc.gender)) ruleFails.push('badGender');
  if (typeof mergedDoc.isLiving !== 'boolean') ruleFails.push('badIsLiving');
  if (typeof existingDoc.isLiving === 'boolean' && mergedDoc.isLiving !== existingDoc.isLiving) {
    ruleFails.push('isLivingChanged');
  }
  if (typeof mergedDoc.bio !== 'string' || mergedDoc.bio.length > 1500) ruleFails.push('badBio');
  if ('tagline' in mergedDoc && (typeof mergedDoc.tagline !== 'string' || mergedDoc.tagline.length > 160)) {
    ruleFails.push('badTagline');
  }
  if ('occupation' in mergedDoc && (typeof mergedDoc.occupation !== 'string' || mergedDoc.occupation.length > 120)) {
    ruleFails.push('badOccupation');
  }
  if ('currentCity' in mergedDoc && (typeof mergedDoc.currentCity !== 'string' || mergedDoc.currentCity.length > 120)) {
    ruleFails.push('badCurrentCity');
  }
  if ('languages' in mergedDoc) {
    const langs = mergedDoc.languages;
    if (
      !Array.isArray(langs) ||
      langs.length > 12 ||
      (langs.length > 0 && (typeof langs[0] !== 'string' || langs[0].length < 1 || langs[0].length > 40))
    ) {
      ruleFails.push('badLanguages');
    }
  }
  if ('traits' in mergedDoc) {
    const tList = mergedDoc.traits;
    const t0 = Array.isArray(tList) && tList.length > 0 ? tList[0] : null;
    const t0Ok =
      !t0 ||
      (isPlainRecord(t0) &&
        typeof t0.id === 'string' &&
        t0.id.length >= 1 &&
        t0.id.length <= 64 &&
        typeof t0.name === 'string' &&
        t0.name.length >= 1 &&
        t0.name.length <= 80 &&
        isAllowedTraitCategory(t0.category) &&
        Object.keys(t0).length === 3);
    if (!Array.isArray(tList) || tList.length > 24 || !t0Ok) ruleFails.push('badTraits');
  }
  if ('lifeHighlights' in mergedDoc) {
    const hl = mergedDoc.lifeHighlights;
    const h0 = Array.isArray(hl) && hl.length > 0 ? hl[0] : null;
    const h0Ok =
      !h0 ||
      (isPlainRecord(h0) &&
        typeof h0.id === 'string' &&
        h0.id.length >= 1 &&
        h0.id.length <= 64 &&
        typeof h0.title === 'string' &&
        h0.title.length >= 1 &&
        h0.title.length <= 120 &&
        typeof h0.period === 'string' &&
        h0.period.length <= 40 &&
        typeof h0.detail === 'string' &&
        h0.detail.length <= 400 &&
        Object.keys(h0).length === 4);
    if (!Array.isArray(hl) || hl.length > 12 || !h0Ok) ruleFails.push('badLifeHighlights');
  }
  if ('birthDate' in mergedDoc) {
    const bd = mergedDoc.birthDate;
    if (typeof bd !== 'string' || bd.length > 16 || (bd !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(bd))) {
      ruleFails.push('badBirthDate');
    }
  }
  if ('anniversaryDate' in mergedDoc) {
    const ad = mergedDoc.anniversaryDate;
    if (typeof ad !== 'string' || ad.length > 16 || (ad !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(ad))) {
      ruleFails.push('badAnniversaryDate');
    }
  }
  if ('fieldVisibility' in mergedDoc) {
    const fv = mergedDoc.fieldVisibility;
    const allowedFv = new Set<string>(PROFILE_FIELD_KEYS);
    if (
      !isPlainRecord(fv) ||
      !Object.entries(fv).every(([k, v]) => allowedFv.has(k) && (v === 'private' || v === 'kin' || v === 'community'))
    ) {
      ruleFails.push('badFieldVisibility');
    }
  }
  if (typeof mergedDoc.currentResidenceSummary !== 'string' || mergedDoc.currentResidenceSummary.length > 200) {
    ruleFails.push('badResidenceSummary');
  }
  if (typeof mergedDoc.originSummary !== 'string' || mergedDoc.originSummary.length > 200) {
    ruleFails.push('badOriginSummary');
  }
  if ('avatarUrl' in mergedDoc) {
    if (
      typeof mergedDoc.avatarUrl !== 'string' ||
      mergedDoc.avatarUrl.length > 500 ||
      !isValidAvatarUrlString(mergedDoc.avatarUrl)
    ) {
      ruleFails.push('badAvatarUrl');
    }
  }
  if ('avatarStyle' in mergedDoc) {
    const st = mergedDoc.avatarStyle;
    const norm = normalizeAvatarStyle(isPlainRecord(st) ? (st as Partial<AvatarStyle>) : null);
    if (
      !isPlainRecord(st) ||
      Object.keys(st).length !== 5 ||
      st.mode !== norm.mode ||
      st.character !== norm.character ||
      st.backdrop !== norm.backdrop ||
      st.frame !== norm.frame ||
      st.flair !== norm.flair
    ) {
      ruleFails.push('badAvatarStyle');
    }
  }
  if (typeof mergedDoc.visibility !== 'string' || !SUPPORTED_VISIBILITIES.has(mergedDoc.visibility as VisibilitySetting)) {
    ruleFails.push('badVisibility');
  }
  if (mergedDoc.role !== 'user' && mergedDoc.role !== 'admin') ruleFails.push('badRole');
  if (mergedDoc.status !== 'active' && mergedDoc.status !== 'suspended') ruleFails.push('badStatus');
  if ((existingDoc.status === 'active' || existingDoc.status === 'suspended') && mergedDoc.status !== existingDoc.status) {
    ruleFails.push('statusChanged');
  }
  if (typeof mergedDoc.onboardingCompleted !== 'boolean') ruleFails.push('badOnboarding');
  if (typeof mergedDoc.alertsEnabled !== 'boolean') ruleFails.push('badAlerts');
  if (!isFirestoreTimestampLike(mergedDoc.activityReadAt) && !isServerTimestampSentinelLike(mergedDoc.activityReadAt)) {
    ruleFails.push('badActivityReadAt');
  }
  if (!isFirestoreTimestampLike(mergedDoc.createdAt) && !isServerTimestampSentinelLike(mergedDoc.createdAt)) {
    ruleFails.push('badCreatedAt');
  }
  if (!isServerTimestampSentinelLike(mergedDoc.updatedAt)) ruleFails.push('badUpdatedAt');

  const existingRole = typeof existingDoc.role === 'string' ? existingDoc.role : typeof existingDoc.role;
  const existingStatus = typeof existingDoc.status === 'string' ? existingDoc.status : typeof existingDoc.status;
  const numType = typeof existingDoc.numericId;
  const avatarKind =
    !('avatarUrl' in existingDoc)
      ? 'absent'
      : existingDoc.avatarUrl === ''
        ? 'empty'
        : typeof existingDoc.avatarUrl !== 'string'
          ? typeof existingDoc.avatarUrl
          : existingDoc.avatarUrl.startsWith('/api/profile/avatar/')
            ? 'api'
            : existingDoc.avatarUrl.startsWith('https://')
              ? 'https'
              : 'other';

  const existingKeys = Object.keys(existingDoc).sort().join(',');
  const numSafeInt =
    typeof existingDoc.numericId === 'number' && Number.isSafeInteger(existingDoc.numericId);
  const authEmailLower = (auth.currentUser?.email || '').trim().toLowerCase();
  const emailEqAuth =
    typeof existingDoc.email === 'string' &&
    Boolean(authEmailLower) &&
    existingDoc.email === authEmailLower;
  const avatarLen = typeof existingDoc.avatarUrl === 'string' ? existingDoc.avatarUrl.length : -1;
  const avatarRe =
    typeof existingDoc.avatarUrl === 'string'
      ? isValidAvatarUrlString(existingDoc.avatarUrl)
      : true;
  const hasAvatarStyle = 'avatarStyle' in existingDoc;
  const avatarMode = isPlainRecord(existingDoc.avatarStyle)
    ? String(existingDoc.avatarStyle.mode ?? 'missing')
    : 'none';
  const createdAtTs = existingDoc.createdAt instanceof Timestamp;
  const activityReadAtTs = existingDoc.activityReadAt instanceof Timestamp;
  const tokEmail = Boolean(tokenClaims && typeof tokenClaims.email === 'string');
  const tokVer = tokenClaims?.email_verified === true;
  const traitsVal = mergedDoc.traits;
  const traitsLen = Array.isArray(traitsVal) ? traitsVal.length : 'traits' in mergedDoc ? -1 : -2;
  const t0Obj = Array.isArray(traitsVal) && traitsVal.length > 0 && isPlainRecord(traitsVal[0]) ? traitsVal[0] : null;
  const t0Keys = t0Obj ? Object.keys(t0Obj).sort().join(',') : 'none';
  const t0IdLen = t0Obj && typeof t0Obj.id === 'string' ? t0Obj.id.length : -1;
  const t0NameLen = t0Obj && typeof t0Obj.name === 'string' ? t0Obj.name.length : -1;
  const t0Cat = t0Obj && typeof t0Obj.category === 'string' ? t0Obj.category : 'none';

  return [
    `caller=${caller}`,
    `added=[${addedKeys.sort().join(',')}]`,
    `changed=[${changedKeys.sort().join(',')}]`,
    `removed=[${removedKeys.sort().join(',')}]`,
    `existingRole=${existingRole}`,
    `existingStatus=${existingStatus}`,
    `existingNumType=${numType}`,
    `numSafeInt=${numSafeInt}`,
    `emailEqAuth=${emailEqAuth}`,
    `avatarKind=${avatarKind}`,
    `avatarLen=${avatarLen}`,
    `avatarRe=${avatarRe}`,
    `hasAvatarStyle=${hasAvatarStyle}`,
    `avatarMode=${avatarMode}`,
    `createdAtTs=${createdAtTs}`,
    `activityReadAtTs=${activityReadAtTs}`,
    `tokEmail=${tokEmail}`,
    `tokVer=${tokVer}`,
    `traitsLen=${traitsLen}`,
    `t0Keys=[${t0Keys}]`,
    `t0IdLen=${t0IdLen}`,
    `t0NameLen=${t0NameLen}`,
    `t0Cat=${t0Cat}`,
    `existingKeys=[${existingKeys}]`,
    ...(ruleFails.length ? [`ruleFails=[${ruleFails.join(',')}]`] : []),
    ...issues,
  ].join('; ');
}

async function updateUsersDocWithHealingFs(
  uid: string,
  caller: string,
  buildPayload: (
    rawExisting: Record<string, unknown>,
    sanitizationPatch: Record<string, unknown>,
  ) => Record<string, unknown>,
  initialExisting: Record<string, unknown>,
  initialSanitizationPatch: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  const firstPayload = buildPayload(initialExisting, initialSanitizationPatch);
  try {
    await updateDoc(docRef, firstPayload);
    return firstPayload;
  } catch (firstErr) {
    if (!isPermissionDeniedError(firstErr)) {
      handleFirestoreError(firstErr, OperationType.UPDATE, path);
    }

    let retryExisting = initialExisting;
    let retryPayload = firstPayload;
    let freshSanitizationPatch: Record<string, unknown> = {};
    let tokenClaims: Record<string, unknown> | null = null;
    try {
      // Force-refresh Firebase Auth user + ID token in case email_verified or claims changed recently
      await auth.currentUser?.reload().catch(() => undefined);
      const tokenRes = await auth.currentUser?.getIdTokenResult(true).catch(() => null);
      tokenClaims = (tokenRes?.claims as Record<string, unknown> | undefined) || null;

      const freshSnap = await getDocFromServer(docRef);
      if (!freshSnap.exists()) {
        throw firstErr;
      }
      retryExisting = freshSnap.data() as Record<string, unknown>;
      freshSanitizationPatch = buildUserAccountSanitizationPatch(
        retryExisting,
        auth.currentUser,
        uid,
        false,
      );
      if (
        typeof retryExisting.numericId === 'number' &&
        Number.isFinite(retryExisting.numericId) &&
        retryExisting.numericId >= 1 &&
        !Number.isSafeInteger(retryExisting.numericId)
      ) {
        freshSanitizationPatch.numericId = Math.trunc(retryExisting.numericId);
      }
      const authEmailLower = (auth.currentUser?.email || '').trim().toLowerCase();
      if (isValidEmailFormat(authEmailLower) && retryExisting.email !== authEmailLower) {
        freshSanitizationPatch.email = authEmailLower;
      }
      retryPayload = buildPayload(retryExisting, freshSanitizationPatch);
      await updateDoc(docRef, retryPayload);
      return retryPayload;
    } catch (retryErr) {
      let baseProbe = 'skipped';
      let connProbe = 'skipped';
      if (isPermissionDeniedError(retryErr)) {
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          connProbe = 'ok';
        } catch (connErr) {
          connProbe = isPermissionDeniedError(connErr) ? 'denied' : 'err';
        }
        try {
          await updateDoc(docRef, {
            ...freshSanitizationPatch,
            updatedAt: serverTimestamp(),
          });
          baseProbe = 'ok';
        } catch (probeErr) {
          baseProbe = isPermissionDeniedError(probeErr) ? 'denied' : 'err';
        }
      }
      const diag = `${diagnoseUsersUpdateRejectionNonPii(
        caller,
        uid,
        retryExisting,
        retryPayload,
        tokenClaims,
      )}; baseProbe=${baseProbe}; connProbe=${connProbe}`;
      console.warn('[GeoSmart] users/{uid} update rejected', {
        diag,
        payloadKeys: Object.keys(retryPayload).sort(),
        existingFieldTypes: summarizeFieldTypesNonPii(retryExisting),
        payloadFieldTypes: summarizeFieldTypesNonPii(retryPayload),
      });
      const baseMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
      const wrapped = new Error(`${baseMsg} [${diag}]`);
      handleFirestoreError(wrapped, OperationType.UPDATE, path);
    }
  }
}

async function updateUserAccountFieldsFs(
  uid: string,
  fields: Record<string, unknown>,
): Promise<void> {
  const path = `users/${uid}`;
  let snap;
  try {
    snap = await getUserDocFresh(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) {
    throw new Error('Account profile not found.');
  }
  const rawExisting = snap.data() as Record<string, unknown>;
  const sanitizationPatch = buildUserAccountSanitizationPatch(
    rawExisting,
    auth.currentUser,
    uid,
    snap.metadata?.hasPendingWrites,
  );
  await updateUsersDocWithHealingFs(
    uid,
    'updateUserAccountFieldsFs',
    (_doc, sanPatch) => ({
      ...sanPatch,
      ...fields,
      updatedAt: serverTimestamp(),
    }),
    rawExisting,
    sanitizationPatch,
  );
}

interface PlaceDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  name: string;
  country: string;
  stateRegion: string;
  districtLga: string;
  townCity: string;
  villageLocality: string;
  placeType: string;
  connectionType: PlaceConnectionType;
  humanLabel: string;
  isCurrent: boolean;
  notes: string;
  visibility: VisibilitySetting;
  createdAt: unknown;
  updatedAt: unknown;
}

interface CommunityDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  name: string;
  communityType: CommunityType;
  description: string;
  associatedPlaceName: string;
  associatedPlaceCountry: string;
  connectionType: CommunityConnectionType;
  humanLabel: string;
  notes: string;
  visibility: 'private';
  createdAt: unknown;
  updatedAt: unknown;
}

interface FamilyMemberDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  linkedUid: string;
  pendingInviteId: string;
  firstName: string;
  lastName: string;
  otherNames: string;
  gender: string;
  isLiving: boolean;
  birthDate?: string;
  deathDate?: string;
  relationshipType: RelationshipType;
  inverseRelationshipType: RelationshipType;
  anchorPersonNumericId?: number;
  anchorRelationshipType?: RelationshipType;
  coAnchorPersonNumericId?: number;
  relationshipConfidence?: RelationshipConfidence;
  notes: string;
  visibility: VisibilitySetting;
  originPlaceName: string;
  originPlaceCountry: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface ActivityEventDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  eventType: string;
  summary: string;
  targetType: string;
  scope: string;
  previousVisibility: string;
  selectedVisibility: string;
  createdAt: unknown;
}

interface SharedProfileDoc {
  uid: string;
  numericId: number;
  displayName: string;
  firstName: string;
  lastName: string;
  otherNames: string;
  gender: string;
  bio?: string;
  tagline?: string;
  occupation?: string;
  currentCity?: string;
  languages?: string[];
  traits?: UserTraitSelection[];
  lifeHighlights?: LifeHighlightItem[];
  birthDate?: string;
  anniversaryDate?: string;
  fieldVisibility?: Partial<PersonProfileFieldVisibilityMap>;
  originSummary: string;
  currentResidenceSummary: string;
  placeOfOriginName: string;
  placeOfOriginCountry: string;
  sharedPlacesCount: number;
  avatarUrl?: string;
  avatarStyle?: AvatarStyle;
  visibility: VisibilitySetting;
  updatedAt: unknown;
}

const SUPPORTED_PERMISSION_LEVELS = new Set<BranchPermissionLevel>(['view', 'add', 'edit']);
const SUPPORTED_BRANCH_SCOPES = new Set<BranchScope>([
  'all',
  'ancestors',
  'descendants',
  'siblings',
  'spouse_children',
  'person',
]);

function safePermissionLevel(val?: string | null): BranchPermissionLevel {
  if (val && SUPPORTED_PERMISSION_LEVELS.has(val as BranchPermissionLevel)) {
    return val as BranchPermissionLevel;
  }
  return 'view';
}

function safeBranchScope(val?: string | null): BranchScope {
  if (val && SUPPORTED_BRANCH_SCOPES.has(val as BranchScope)) {
    return val as BranchScope;
  }
  return 'all';
}

interface FamilyInvitationDoc {
  id: string;
  numericId: number;
  inviterUid: string;
  inviterName: string;
  inviterFirstName: string;
  inviterLastName: string;
  inviterGender: string;
  memberId: string;
  memberNumericId: number;
  personName: string;
  inviteeEmail: string;
  shareMode?: InvitationShareMode;
  branchId?: string;
  branchScope?: BranchScope;
  branchRootPersonId?: number;
  branchLabel?: string;
  permissionLevel?: BranchPermissionLevel;
  inviteCodeHash: string;
  relationshipType: RelationshipType;
  gender: string;
  inviterFamilyCount: number;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked';
  acceptedByUid: string;
  declinedByUid?: string;
  expiresAt: unknown;
  acceptedAt?: unknown;
  declinedAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

interface BranchPermissionDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  ownerName: string;
  granteeUid: string;
  granteeName: string;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  permissionLevel: BranchPermissionLevel;
  status: 'active' | 'revoked';
  invitationId: string;
  createdAt: unknown;
  updatedAt: unknown;
  revokedAt?: unknown;
}

interface SharedBranchDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  ownerName: string;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  viewerUids: string[];
  contributorUids: string[];
  editorUids: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

interface SharedBranchMemberDoc {
  id: string;
  numericId: number;
  branchKey: string;
  ownerUid: string;
  sourceMemberId: string;
  sourceMemberNumericId: number;
  linkedUid: string;
  firstName: string;
  lastName: string;
  gender: string;
  isLiving: boolean;
  birthDate?: string;
  deathDate?: string;
  relationshipType: RelationshipType;
  relationshipConfidence: RelationshipConfidence;
  anchorPersonNumericId?: number;
  anchorRelationshipType?: RelationshipType;
  coAnchorPersonNumericId?: number;
  originPlaceName: string;
  originPlaceCountry: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface BranchAuditLogDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  actorUid: string;
  actorName: string;
  action: BranchAuditAction;
  branchId: string;
  branchLabel: string;
  invitationId: string;
  permissionId: string;
  targetUid: string;
  targetName: string;
  previousPermission: '' | BranchPermissionLevel;
  newPermission: '' | BranchPermissionLevel;
  summary: string;
  createdAt: unknown;
}

interface StoryDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  ownerName: string;
  title: string;
  description: string;
  itemKind?: StoryItemKind;
  mediaType: StoryMediaType;
  contentType: string;
  fileSize: number;
  storagePath?: string;
  personNumericId?: number;
  personName?: string;
  language?: string;
  visibility: 'private' | 'family';
  promptId?: string;
  promptQuestion?: string;
  narratorMode?: StoryNarratorMode;
  narratorName?: string;
  dictatedByPersonNumericId?: number;
  elderConsentId?: string;
  elderConsentSummary?: string;
  createdAt: unknown;
}

interface SharedFamilyStoryDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  ownerName: string;
  title: string;
  description: string;
  itemKind?: StoryItemKind;
  mediaType: StoryMediaType;
  contentType: string;
  fileSize: number;
  storagePath: string;
  personNumericId?: number;
  personName?: string;
  language?: string;
  visibility: 'family';
  promptId?: string;
  promptQuestion?: string;
  narratorMode?: StoryNarratorMode;
  narratorName?: string;
  dictatedByPersonNumericId?: number;
  elderConsentId?: string;
  elderConsentSummary?: string;
  allowedUids: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

interface ConsentRecordDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  subjectName: string;
  personNumericId: number;
  scope: 'elder_story_dictation';
  purpose: string;
  method: ElderConsentMethod;
  storyId: string;
  status: 'active' | 'revoked';
  note: string;
  consentedAtIso: string;
  revokedAtIso: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface PromptSkipDoc {
  id: string;
  ownerUid: string;
  skippedAt: unknown;
}

interface FamilyGroupDoc {
  id: string;
  numericId: number;
  name: string;
  description: string;
  organizerUid: string;
  organizerName: string;
  memberUids: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

interface FamilyGroupMemberDoc {
  uid: string;
  numericId: number;
  groupId: string;
  name: string;
  personNumericId: number;
  relationshipType: string;
  isOrganizer: boolean;
  joinedAt: unknown;
}

interface FamilyGroupInvitationDoc {
  id: string;
  numericId: number;
  groupId: string;
  groupName: string;
  groupDescription: string;
  inviterUid: string;
  inviterName: string;
  inviteeUid: string;
  inviteeName: string;
  personNumericId: number;
  relationshipType: RelationshipType;
  status: 'pending' | 'accepted' | 'declined' | 'revoked';
  expiresAt: unknown;
  acceptedAt?: unknown;
  invitedAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

interface FamilyGroupPostDoc {
  id: string;
  numericId: number;
  groupId: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: unknown;
}

interface FamilyGroupCommentDoc {
  id: string;
  numericId: number;
  groupId: string;
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: unknown;
}

interface AdminLogDoc {
  id: string;
  numericId: number;
  adminUid: string;
  adminNumericId: number;
  adminEmail: string;
  action: string;
  targetUid: string;
  targetNumericId: number;
  targetAccountCode: string;
  reason: string;
  result: 'SUCCESS' | 'DENIED' | 'ERROR';
  timestamp: unknown;
}

async function recordActivityEventFs(
  uid: string,
  eventType: string,
  summary: string,
  targetType = '',
  privacyMeta?: { scope: string; previous: string; selected: string },
): Promise<void> {
  const eventId = generateSafeId('evt');
  const path = `users/${uid}/activityEvents/${eventId}`;
  const payload = {
    id: eventId,
    numericId: toNumericId(eventId),
    ownerUid: uid,
    eventType: clamp(eventType, 64) || 'ACTIVITY',
    summary: clamp(summary, 250) || 'Account updated',
    targetType: clamp(targetType, 40),
    scope: clamp(privacyMeta?.scope, 48),
    previousVisibility: clamp(privacyMeta?.previous, 16),
    selectedVisibility: clamp(privacyMeta?.selected, 16),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'activityEvents', eventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function listOwnerSubcollection<T>(uid: string, subcollectionName: string): Promise<T[]> {
  const path = `users/${uid}/${subcollectionName}`;
  try {
    const q = query(
      collection(db, 'users', uid, subcollectionName),
      where('ownerUid', '==', uid),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function getSharedProfileDocFresh(uid: string): Promise<DocumentSnapshot | null> {
  const ref = doc(db, 'sharedProfiles', uid);
  try {
    return await getDocFromServer(ref);
  } catch (serverErr) {
    if (!isOfflineOrUnavailableError(serverErr)) {
      // If reading fails (e.g. permission or uninitialized), fall back to null so caller handles safely
      return null;
    }
    return await getDoc(ref).catch(() => null);
  }
}

interface UserTraitDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  name: string;
  category: TraitCategory;
  createdAt: unknown;
  updatedAt: unknown;
}

interface UserLifeHighlightDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  title: string;
  period: string;
  detail: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface SharedProfileTraitDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  name: string;
  category: TraitCategory;
  visibility: 'kin' | 'community';
  updatedAt: unknown;
}

interface SharedProfileHighlightDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  title: string;
  period: string;
  detail: string;
  visibility: 'kin' | 'community';
  updatedAt: unknown;
}

function mergeTraitsFromSubcollectionAndLegacy(
  subcollectionDocs: UserTraitDoc[],
  legacyTraits: unknown,
): UserTraitSelection[] {
  if (subcollectionDocs.length > 0) {
    return normalizeUserTraitsList(subcollectionDocs).sort((a, b) => a.name.localeCompare(b.name));
  }
  return normalizeUserTraitsList(legacyTraits);
}

function mergeHighlightsFromSubcollectionAndLegacy(
  subcollectionDocs: UserLifeHighlightDoc[],
  legacyHighlights: unknown,
): LifeHighlightItem[] {
  if (subcollectionDocs.length > 0) {
    const sorted = [...subcollectionDocs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
    return normalizeLifeHighlightsList(sorted);
  }
  return normalizeLifeHighlightsList(legacyHighlights);
}

async function syncUserTraitsSubcollectionFs(
  uid: string,
  nextTraits: UserTraitSelection[] | null | undefined,
): Promise<UserTraitSelection[]> {
  const cleanTraits = normalizeUserTraitsList(nextTraits);
  const path = `users/${uid}/traits`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'traits'), where('ownerUid', '==', uid)),
    );
    const desiredById = new Map(cleanTraits.map((item) => [item.id, item]));
    const existingById = new Map<string, (typeof existingSnap.docs)[number]>();

    const batch = writeBatch(db);
    let opCount = 0;

    for (const d of existingSnap.docs) {
      existingById.set(d.id, d);
      if (!desiredById.has(d.id)) {
        batch.delete(d.ref);
        opCount += 1;
      }
    }

    for (const item of cleanTraits) {
      const existingDoc = existingById.get(item.id);
      const raw = existingDoc?.data() as Partial<UserTraitDoc> | undefined;
      const canUpdateInPlace =
        Boolean(existingDoc) &&
        raw?.id === item.id &&
        raw?.ownerUid === uid &&
        typeof raw?.numericId === 'number' &&
        Number.isSafeInteger(raw.numericId) &&
        raw.numericId >= 1 &&
        isFirestoreTimestampLike(raw.createdAt);

      if (canUpdateInPlace && existingDoc) {
        if (raw?.name !== item.name || raw?.category !== item.category) {
          batch.update(existingDoc.ref, {
            name: item.name,
            category: item.category,
            updatedAt: serverTimestamp(),
          });
          opCount += 1;
        }
      } else {
        batch.set(doc(db, 'users', uid, 'traits', item.id), {
          id: item.id,
          numericId: toNumericId(item.id),
          ownerUid: uid,
          name: item.name,
          category: item.category,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
    return cleanTraits;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function syncUserLifeHighlightsSubcollectionFs(
  uid: string,
  nextHighlights: LifeHighlightItem[] | null | undefined,
): Promise<LifeHighlightItem[]> {
  const cleanHighlights = normalizeLifeHighlightsList(nextHighlights);
  const path = `users/${uid}/lifeHighlights`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'lifeHighlights'), where('ownerUid', '==', uid)),
    );
    const desiredById = new Map(cleanHighlights.map((item) => [item.id, item]));
    const existingById = new Map<string, (typeof existingSnap.docs)[number]>();

    const batch = writeBatch(db);
    let opCount = 0;

    for (const d of existingSnap.docs) {
      existingById.set(d.id, d);
      if (!desiredById.has(d.id)) {
        batch.delete(d.ref);
        opCount += 1;
      }
    }

    for (const item of cleanHighlights) {
      const existingDoc = existingById.get(item.id);
      const raw = existingDoc?.data() as Partial<UserLifeHighlightDoc> | undefined;
      const canUpdateInPlace =
        Boolean(existingDoc) &&
        raw?.id === item.id &&
        raw?.ownerUid === uid &&
        typeof raw?.numericId === 'number' &&
        Number.isSafeInteger(raw.numericId) &&
        raw.numericId >= 1 &&
        isFirestoreTimestampLike(raw.createdAt);

      if (canUpdateInPlace && existingDoc) {
        if (
          raw?.title !== item.title ||
          raw?.period !== item.period ||
          raw?.detail !== item.detail
        ) {
          batch.update(existingDoc.ref, {
            title: item.title,
            period: item.period,
            detail: item.detail,
            updatedAt: serverTimestamp(),
          });
          opCount += 1;
        }
      } else {
        batch.set(doc(db, 'users', uid, 'lifeHighlights', item.id), {
          id: item.id,
          numericId: toNumericId(item.id),
          ownerUid: uid,
          title: item.title,
          period: item.period,
          detail: item.detail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
    return cleanHighlights;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function syncSharedProfileTraitsSubcollectionFs(
  uid: string,
  traits: UserTraitSelection[],
  fieldVis: FieldVisibilityLevel,
): Promise<void> {
  const path = `sharedProfiles/${uid}/traits`;
  const shouldShare = fieldVis === 'kin' || fieldVis === 'community';
  const desiredTraits = shouldShare ? normalizeUserTraitsList(traits) : [];
  try {
    const existingSnap = await getDocs(collection(db, 'sharedProfiles', uid, 'traits'));
    const desiredById = new Map(desiredTraits.map((item) => [item.id, item]));
    const existingById = new Map<string, (typeof existingSnap.docs)[number]>();

    const batch = writeBatch(db);
    let opCount = 0;

    for (const d of existingSnap.docs) {
      existingById.set(d.id, d);
      if (!desiredById.has(d.id)) {
        batch.delete(d.ref);
        opCount += 1;
      }
    }

    if (shouldShare) {
      const vis: 'kin' | 'community' = fieldVis;
      for (const item of desiredTraits) {
        const existingDoc = existingById.get(item.id);
        const raw = existingDoc?.data() as Partial<SharedProfileTraitDoc> | undefined;
        const canUpdate =
          Boolean(existingDoc) &&
          raw?.id === item.id &&
          raw?.ownerUid === uid &&
          typeof raw?.numericId === 'number' &&
          Number.isSafeInteger(raw.numericId) &&
          raw.numericId >= 1;

        if (canUpdate && existingDoc) {
          if (raw?.name !== item.name || raw?.category !== item.category || raw?.visibility !== vis) {
            batch.update(existingDoc.ref, {
              name: item.name,
              category: item.category,
              visibility: vis,
              updatedAt: serverTimestamp(),
            });
            opCount += 1;
          }
        } else {
          batch.set(doc(db, 'sharedProfiles', uid, 'traits', item.id), {
            id: item.id,
            numericId: toNumericId(item.id),
            ownerUid: uid,
            name: item.name,
            category: item.category,
            visibility: vis,
            updatedAt: serverTimestamp(),
          });
          opCount += 1;
        }
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function syncSharedProfileHighlightsSubcollectionFs(
  uid: string,
  highlights: LifeHighlightItem[],
  fieldVis: FieldVisibilityLevel,
): Promise<void> {
  const path = `sharedProfiles/${uid}/lifeHighlights`;
  const shouldShare = fieldVis === 'kin' || fieldVis === 'community';
  const desiredItems = shouldShare ? normalizeLifeHighlightsList(highlights) : [];
  try {
    const existingSnap = await getDocs(collection(db, 'sharedProfiles', uid, 'lifeHighlights'));
    const desiredById = new Map(desiredItems.map((item) => [item.id, item]));
    const existingById = new Map<string, (typeof existingSnap.docs)[number]>();

    const batch = writeBatch(db);
    let opCount = 0;

    for (const d of existingSnap.docs) {
      existingById.set(d.id, d);
      if (!desiredById.has(d.id)) {
        batch.delete(d.ref);
        opCount += 1;
      }
    }

    if (shouldShare) {
      const vis: 'kin' | 'community' = fieldVis;
      for (const item of desiredItems) {
        const existingDoc = existingById.get(item.id);
        const raw = existingDoc?.data() as Partial<SharedProfileHighlightDoc> | undefined;
        const canUpdate =
          Boolean(existingDoc) &&
          raw?.id === item.id &&
          raw?.ownerUid === uid &&
          typeof raw?.numericId === 'number' &&
          Number.isSafeInteger(raw.numericId) &&
          raw.numericId >= 1;

        if (canUpdate && existingDoc) {
          if (
            raw?.title !== item.title ||
            raw?.period !== item.period ||
            raw?.detail !== item.detail ||
            raw?.visibility !== vis
          ) {
            batch.update(existingDoc.ref, {
              title: item.title,
              period: item.period,
              detail: item.detail,
              visibility: vis,
              updatedAt: serverTimestamp(),
            });
            opCount += 1;
          }
        } else {
          batch.set(doc(db, 'sharedProfiles', uid, 'lifeHighlights', item.id), {
            id: item.id,
            numericId: toNumericId(item.id),
            ownerUid: uid,
            title: item.title,
            period: item.period,
            detail: item.detail,
            visibility: vis,
            updatedAt: serverTimestamp(),
          });
          opCount += 1;
        }
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function clearSharedProfileSubcollectionsFs(uid: string): Promise<void> {
  for (const sub of ['traits', 'lifeHighlights'] as const) {
    try {
      const snap = await getDocs(collection(db, 'sharedProfiles', uid, sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        for (const d of snap.docs) batch.delete(d.ref);
        await batch.commit();
      }
    } catch {
      // Ignore if parent sharedProfile or subcollection does not exist
    }
  }
}

async function syncSharedProfileFs(uid: string): Promise<void> {
  const userPath = `users/${uid}`;
  const sharedPath = `sharedProfiles/${uid}`;
  let userSnap;
  try {
    userSnap = await getUserDocFresh(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
  if (!userSnap.exists()) return;
  const user = userSnap.data() as UserAccountDoc;
  const fv = normalizeFieldVisibility(user.fieldVisibility, user.visibility);
  const derivedVisibility = deriveProfileVisibilityFromFields(fv);
  const hasAnySharedField = PROFILE_FIELD_KEYS.some((key) => fv[key] !== 'private');

  const [places, traitDocs, highlightDocs] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places').catch(() => [] as PlaceDoc[]),
    listOwnerSubcollection<UserTraitDoc>(uid, 'traits').catch(() => [] as UserTraitDoc[]),
    listOwnerSubcollection<UserLifeHighlightDoc>(uid, 'lifeHighlights').catch(
      () => [] as UserLifeHighlightDoc[],
    ),
  ]);
  const sharedPlaces = places.filter((p) => p.visibility === 'shared' || p.visibility === 'public');
  const effectiveTraits = mergeTraitsFromSubcollectionAndLegacy(traitDocs, user.traits);
  const effectiveHighlights = mergeHighlightsFromSubcollectionAndLegacy(
    highlightDocs,
    user.lifeHighlights,
  );

  // If every profile field is private AND legacy visibility is private,
  // delete sharedProfiles/{uid} and its subcollections so nothing is exposed outside the owner account.
  if (!hasAnySharedField && user.visibility === 'private') {
    await clearSharedProfileSubcollectionsFs(uid);
    try {
      const existingShared = await getSharedProfileDocFresh(uid);
      if (existingShared && existingShared.exists()) {
        await deleteDoc(doc(db, 'sharedProfiles', uid));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, sharedPath);
    }
    return;
  }

  const effectiveDocVisibility: VisibilitySetting = hasAnySharedField
    ? derivedVisibility
    : user.visibility === 'private'
      ? 'shared'
      : user.visibility;

  const originPlace = sharedPlaces.find(
    (p) => p.connectionType === 'origin' || p.connectionType === 'birthplace' || p.connectionType === 'residence',
  );

  const cityVal = clamp(user.currentCity || user.currentResidenceSummary, 120);
  const residenceVal = clamp(user.currentResidenceSummary || user.currentCity, 200);
  const canSharePhoto = fv.photo !== 'private';
  const safeNumericId =
    typeof user.numericId === 'number' && Number.isSafeInteger(user.numericId) && user.numericId >= 1
      ? user.numericId
      : toNumericId(uid);

  const sharedPayload: Record<string, unknown> = {
    uid,
    numericId: safeNumericId,
    displayName: clamp(user.displayName, 120),
    firstName: clamp(user.firstName, 80) || 'Member',
    lastName: clamp(user.lastName, 80),
    otherNames: clamp(user.otherNames, 120),
    gender: safeGender(user.gender),
    bio: fv.bio !== 'private' ? clamp(user.bio, 1500) : '',
    tagline: fv.tagline !== 'private' ? clamp(user.tagline, 160) : '',
    occupation: fv.occupation !== 'private' ? clamp(user.occupation, 120) : '',
    currentCity: fv.currentCity !== 'private' ? cityVal : '',
    languages: fv.languages !== 'private' ? normalizeLanguagesList(user.languages) : [],
    birthDate: fv.birthDate !== 'private' ? normalizeIsoDateYmd(user.birthDate) : '',
    anniversaryDate: fv.anniversaryDate !== 'private' ? normalizeIsoDateYmd(user.anniversaryDate) : '',
    fieldVisibility: fv,
    originSummary: fv.originSummary !== 'private' ? clamp(user.originSummary, 200) : '',
    currentResidenceSummary: fv.currentCity !== 'private' ? residenceVal : '',
    placeOfOriginName: fv.originSummary !== 'private' ? clamp(originPlace?.name, 120) : '',
    placeOfOriginCountry: fv.originSummary !== 'private' ? clamp(originPlace?.country, 100) : '',
    sharedPlacesCount: Math.min(sharedPlaces.length, 500),
    avatarUrl: canSharePhoto && isValidAvatarUrlString(user.avatarUrl) ? clamp(user.avatarUrl, 500) : '',
    avatarStyle: canSharePhoto ? normalizeAvatarStyle(user.avatarStyle) : DEFAULT_AVATAR_STYLE,
    visibility: effectiveDocVisibility,
    updatedAt: serverTimestamp(),
  };

  const sharedRef = doc(db, 'sharedProfiles', uid);
  const existingShared = await getSharedProfileDocFresh(uid);
  const existingRaw = existingShared?.exists()
    ? (existingShared.data() as Record<string, unknown>)
    : null;

  // If a legacy sharedProfiles/{uid} exists with a mismatched uid/numericId, remove it cleanly before recreating
  if (
    existingRaw &&
    ((typeof existingRaw.uid === 'string' && existingRaw.uid !== uid) ||
      (typeof existingRaw.numericId === 'number' && existingRaw.numericId !== safeNumericId))
  ) {
    await deleteDoc(sharedRef).catch(() => undefined);
  }

  try {
    await setDoc(sharedRef, sharedPayload);
  } catch (firstErr) {
    if (!isPermissionDeniedError(firstErr)) {
      handleFirestoreError(firstErr, OperationType.WRITE, sharedPath);
    }
    try {
      await auth.currentUser?.reload().catch(() => undefined);
      await auth.currentUser?.getIdToken(true).catch(() => undefined);
      // Delete and recreate to recover from any immutable-field or legacy key conflict on sharedProfiles/{uid}
      await deleteDoc(sharedRef).catch(() => undefined);
      await setDoc(sharedRef, sharedPayload);
    } catch (retryErr) {
      const diag = [
        'caller=syncSharedProfileFs',
        `hasExisting=${Boolean(existingRaw)}`,
        `vis=${effectiveDocVisibility}`,
        `sharedPlaces=${Math.min(sharedPlaces.length, 500)}`,
        `canSharePhoto=${canSharePhoto}`,
        `authMatch=${auth.currentUser?.uid === uid}`,
        `emailVerified=${Boolean(auth.currentUser?.emailVerified)}`,
      ].join('; ');
      console.warn('[GeoSmart] sharedProfiles/{uid} sync rejected', {
        diag,
        payloadFieldTypes: summarizeFieldTypesNonPii(sharedPayload),
      });
      const baseMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
      handleFirestoreError(new Error(`${baseMsg} [${diag}]`), OperationType.WRITE, sharedPath);
    }
  }

  await Promise.all([
    syncSharedProfileTraitsSubcollectionFs(uid, effectiveTraits, fv.traits),
    syncSharedProfileHighlightsSubcollectionFs(uid, effectiveHighlights, fv.lifeHighlights),
  ]);
}

export async function ensureUserDocumentFs(fbUser: User): Promise<UserAccountDoc> {
  const uid = fbUser.uid;
  const path = `users/${uid}`;
  let snap;
  try {
    snap = await getUserDocFresh(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const isBootstrap = isBootstrapAdminUser(fbUser);

  if (snap.exists()) {
    const rawExisting = snap.data() as Record<string, unknown>;
    const existing = rawExisting as unknown as UserAccountDoc;
    const sanitizationPatch = buildUserAccountSanitizationPatch(
      rawExisting,
      fbUser,
      uid,
      snap.metadata?.hasPendingWrites,
    );

    if (isBootstrap && existing.role !== 'admin') {
      const applied = await updateUsersDocWithHealingFs(
        uid,
        'ensureUserDocumentFs:promoteBootstrapAdmin',
        (_doc, sanPatch) => ({
          ...sanPatch,
          role: 'admin',
          updatedAt: serverTimestamp(),
        }),
        rawExisting,
        sanitizationPatch,
      );
      return { ...existing, ...applied, role: 'admin' } as UserAccountDoc;
    }
    if (!isBootstrap && existing.role === 'admin') {
      let hasExplicitAdminDoc = false;
      try {
        const adminSnap = await getDocFromServer(doc(db, 'admins', uid));
        hasExplicitAdminDoc = adminSnap.exists();
      } catch {
        hasExplicitAdminDoc = false;
      }
      if (!hasExplicitAdminDoc) {
        const applied = await updateUsersDocWithHealingFs(
          uid,
          'ensureUserDocumentFs:demoteAdmin',
          (_doc, sanPatch) => ({
            ...sanPatch,
            role: 'user',
            updatedAt: serverTimestamp(),
          }),
          rawExisting,
          sanitizationPatch,
        );
        void recordReturningUserIfEligibleFs(uid, existing.createdAt);
        return { ...existing, ...applied, role: 'user' } as UserAccountDoc;
      }
    }
    if (Object.keys(sanitizationPatch).length > 0) {
      const applied = await updateUsersDocWithHealingFs(
        uid,
        'ensureUserDocumentFs:sanitize',
        (_doc, sanPatch) => ({
          ...sanPatch,
          updatedAt: serverTimestamp(),
        }),
        rawExisting,
        sanitizationPatch,
      );
      if (!isBootstrap) {
        void recordReturningUserIfEligibleFs(uid, existing.createdAt);
      }
      return { ...existing, ...applied } as UserAccountDoc;
    }
    if (!isBootstrap) {
      void recordReturningUserIfEligibleFs(uid, existing.createdAt);
    }
    return existing;
  }

  const emailLower = (fbUser.email || '').trim().toLowerCase();
  const baseName = (fbUser.displayName || emailLower.split('@')[0] || 'Member').trim();
  const parts = baseName.split(/\s+/).filter(Boolean);
  const firstName = clamp(parts[0] || 'User', 80);
  const lastName = clamp(parts.length > 1 ? parts.slice(1).join(' ') : 'Member', 80);
  const displayName = clamp(fbUser.displayName || `${firstName} ${lastName}`.trim(), 120);

  const newUserDoc = {
    uid,
    numericId: toNumericId(uid),
    email: clamp(emailLower, 254),
    displayName,
    firstName,
    lastName,
    otherNames: '',
    gender: 'unspecified',
    isLiving: true,
    bio: '',
    tagline: '',
    occupation: '',
    currentCity: '',
    languages: [] as string[],
    fieldVisibility: { ...DEFAULT_PROFILE_FIELD_VISIBILITY },
    currentResidenceSummary: '',
    originSummary: '',
    visibility: 'private' as VisibilitySetting,
    role: (isBootstrap ? 'admin' : 'user') as 'user' | 'admin',
    status: 'active' as const,
    onboardingCompleted: false,
    alertsEnabled: true,
    activityReadAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid), newUserDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (!isBootstrap) {
    void recordNewUserMetricFs(uid);
  }
  await recordActivityEventFs(uid, 'USER_CREATED', `Account created for ${emailLower}`, 'user');

  try {
    const created = await getDoc(doc(db, 'users', uid));
    return created.data() as UserAccountDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserOverviewFs(uid: string): Promise<GeoSmartOverview> {
  const userPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let userData: UserAccountDoc;
  if (!userSnap.exists()) {
    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== uid) {
      throw new Error('User account record could not be found.');
    }
    userData = await ensureUserDocumentFs(fbUser);
  } else {
    userData = userSnap.data() as UserAccountDoc;
  }

  const [places, communities, familyMembers, activityEvents, traitDocs, highlightDocs] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places'),
    listOwnerSubcollection<CommunityDoc>(uid, 'communities'),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
    listOwnerSubcollection<ActivityEventDoc>(uid, 'activityEvents'),
    listOwnerSubcollection<UserTraitDoc>(uid, 'traits').catch(() => [] as UserTraitDoc[]),
    listOwnerSubcollection<UserLifeHighlightDoc>(uid, 'lifeHighlights').catch(
      () => [] as UserLifeHighlightDoc[],
    ),
  ]);

  const sortedEvents = [...activityEvents].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
  const recentActivity = sortedEvents.slice(0, 5).map((ev) => ({
    id: ev.numericId,
    summary: ev.summary,
    createdAt: tsToIso(ev.createdAt),
  }));

  const privacyHistory = sortedEvents
    .filter(
      (ev) =>
        ev.eventType === 'PROFILE_SHARING_PREFERENCE_UPDATED' ||
        ev.eventType === 'PLACE_SHARING_PREFERENCE_UPDATED',
    )
    .slice(0, 5)
    .map((ev) => ({
      id: ev.numericId,
      previous: safeVisibility(ev.previousVisibility),
      selected: safeVisibility(ev.selectedVisibility),
      scope: (ev.scope === 'place_connection' ? 'Place' : 'Profile') as 'Profile' | 'Place',
      createdAt: tsToIso(ev.createdAt),
    }));

  const distinctCountries = new Set(places.map((p) => p.country.trim().toLowerCase()).filter(Boolean)).size;

  if (familyMembers.length > 0 && userData.email.trim().toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL) {
    void recordActiveFamilyThisWeekFs(uid);
  }

  return {
    user: {
      id: userData.numericId,
      uid: userData.uid,
      email: userData.email,
      displayName: userData.displayName || null,
      role: userData.role,
      status: userData.status,
      onboardingCompleted: userData.onboardingCompleted,
      createdAt: tsToIso(userData.createdAt),
    },
    person: {
      id: userData.numericId,
      userId: userData.numericId,
      firstName: userData.firstName,
      lastName: userData.lastName,
      otherNames: userData.otherNames || null,
      gender: userData.gender === 'unspecified' ? null : userData.gender,
      birthDate: normalizeIsoDateYmd(userData.birthDate) || null,
      isLiving: userData.isLiving,
      createdByUserId: userData.numericId,
    },
    profile: {
      id: userData.numericId,
      personId: userData.numericId,
      bio: userData.bio || null,
      tagline: userData.tagline || null,
      occupation: userData.occupation || null,
      currentCity: userData.currentCity || userData.currentResidenceSummary || null,
      languages: normalizeLanguagesList(userData.languages),
      traits: mergeTraitsFromSubcollectionAndLegacy(traitDocs, userData.traits),
      lifeHighlights: mergeHighlightsFromSubcollectionAndLegacy(
        highlightDocs,
        userData.lifeHighlights,
      ),
      birthDate: normalizeIsoDateYmd(userData.birthDate) || null,
      anniversaryDate: normalizeIsoDateYmd(userData.anniversaryDate) || null,
      fieldVisibility: normalizeFieldVisibility(userData.fieldVisibility, userData.visibility),
      currentResidenceSummary: userData.currentResidenceSummary || userData.currentCity || null,
      originSummary: userData.originSummary || null,
      avatarUrl: userData.avatarUrl || null,
      avatarStyle: userData.avatarStyle ? normalizeAvatarStyle(userData.avatarStyle) : DEFAULT_AVATAR_STYLE,
      visibility: userData.visibility,
    },
    stats: {
      countriesCount: distinctCountries,
      placesCount: places.length,
      communitiesCount: communities.length,
      familyCount: familyMembers.length,
    },
    recentActivity,
    privacyHistory,
  };
}

export async function updateUserProfileFs(
  uid: string,
  data: {
    firstName?: string;
    lastName?: string;
    otherNames?: string | null;
    bio?: string | null;
    tagline?: string | null;
    occupation?: string | null;
    currentCity?: string | null;
    languages?: string[] | null;
    traits?: UserTraitSelection[] | null;
    lifeHighlights?: LifeHighlightItem[] | null;
    birthDate?: string | null;
    anniversaryDate?: string | null;
    fieldVisibility?: Partial<PersonProfileFieldVisibilityMap> | null;
    currentResidenceSummary?: string | null;
    originSummary?: string | null;
    visibility?: VisibilitySetting;
    avatarUrl?: string | null;
    avatarStyle?: AvatarStyle | null;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const path = `users/${uid}`;
  let snap;
  try {
    snap = await getUserDocFresh(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) throw new Error('Account profile not found.');
  const rawCurrent = snap.data() as Record<string, unknown>;
  const current = rawCurrent as unknown as UserAccountDoc;
  const sanitizationPatch = buildUserAccountSanitizationPatch(
    rawCurrent,
    auth.currentUser,
    uid,
    snap.metadata?.hasPendingWrites,
  );

  const currentFieldVisibility = normalizeFieldVisibility(current.fieldVisibility, current.visibility);

  const buildProfileUpdates = (
    rawDoc: Record<string, unknown>,
    sanPatch: Record<string, unknown>,
  ): Record<string, unknown> => {
    const docData = rawDoc as unknown as UserAccountDoc;
    const payload: Record<string, unknown> = {
      ...sanPatch,
      updatedAt: serverTimestamp(),
    };

    const safeFirst = clamp(docData.firstName, 80) || 'Member';
    const safeLast = clamp(docData.lastName, 80);
    if (data.firstName !== undefined) {
      payload.firstName = clamp(data.firstName, 80) || safeFirst;
    }
    if (data.lastName !== undefined) {
      payload.lastName = clamp(data.lastName, 80);
    }
    if (data.firstName !== undefined || data.lastName !== undefined || 'firstName' in sanPatch || 'lastName' in sanPatch) {
      const effectiveFirst = typeof payload.firstName === 'string' ? payload.firstName : safeFirst;
      const effectiveLast = typeof payload.lastName === 'string' ? payload.lastName : safeLast;
      payload.displayName =
        clamp(`${effectiveFirst} ${effectiveLast}`.trim(), 120) ||
        clamp(docData.displayName, 120) ||
        'Member';
    }

    if (data.otherNames !== undefined) {
      payload.otherNames = clamp(data.otherNames, 120);
    }
    if (data.bio !== undefined) {
      payload.bio = clamp(data.bio, 1500);
    }
    if (data.tagline !== undefined) {
      const cleanTagline = clamp(data.tagline, 160);
      if (cleanTagline || 'tagline' in rawDoc) {
        payload.tagline = cleanTagline;
      }
    }
    if (data.occupation !== undefined) {
      const cleanOccupation = clamp(data.occupation, 120);
      if (cleanOccupation || 'occupation' in rawDoc) {
        payload.occupation = cleanOccupation;
      }
    }
    if (data.currentCity !== undefined || data.currentResidenceSummary !== undefined) {
      const cleanCity =
        data.currentCity !== undefined
          ? clamp(data.currentCity, 120)
          : clamp(data.currentResidenceSummary, 120);
      if (cleanCity || 'currentCity' in rawDoc) {
        payload.currentCity = cleanCity;
      }
      payload.currentResidenceSummary =
        data.currentResidenceSummary !== undefined
          ? clamp(data.currentResidenceSummary, 200)
          : clamp(data.currentCity, 200);
    }
    if (data.originSummary !== undefined) {
      payload.originSummary = clamp(data.originSummary, 200);
    }
    if (data.languages !== undefined) {
      const cleanLangs = normalizeLanguagesList(data.languages);
      if (cleanLangs.length > 0 || 'languages' in rawDoc) {
        payload.languages = cleanLangs;
      }
    }
    if (data.traits !== undefined && 'traits' in rawDoc) {
      payload.traits = deleteField();
    }
    if (data.lifeHighlights !== undefined && 'lifeHighlights' in rawDoc) {
      payload.lifeHighlights = deleteField();
    }
    if (data.birthDate !== undefined) {
      const cleanBirthDate = normalizeIsoDateYmd(data.birthDate);
      if (cleanBirthDate || 'birthDate' in rawDoc) {
        payload.birthDate = cleanBirthDate;
      }
    }
    if (data.anniversaryDate !== undefined) {
      const cleanAnniversaryDate = normalizeIsoDateYmd(data.anniversaryDate);
      if (cleanAnniversaryDate || 'anniversaryDate' in rawDoc) {
        payload.anniversaryDate = cleanAnniversaryDate;
      }
    }

    if (data.fieldVisibility !== undefined || data.visibility !== undefined) {
      const baseFieldVis = normalizeFieldVisibility(docData.fieldVisibility, docData.visibility);
      let computedFieldVis: PersonProfileFieldVisibilityMap = { ...baseFieldVis };
      if (data.fieldVisibility) {
        for (const key of PROFILE_FIELD_KEYS) {
          if (data.fieldVisibility[key] !== undefined) {
            computedFieldVis[key] = safeFieldVisibilityLevel(data.fieldVisibility[key]);
          }
        }
        payload.fieldVisibility = computedFieldVis;
        payload.visibility = deriveProfileVisibilityFromFields(computedFieldVis);
      } else if (data.visibility !== undefined) {
        const nextVis = safeVisibility(data.visibility);
        payload.visibility = nextVis;
        if (nextVis === 'private') {
          computedFieldVis = { ...DEFAULT_PROFILE_FIELD_VISIBILITY };
          payload.fieldVisibility = computedFieldVis;
        }
      }
    }

    if (data.avatarUrl !== undefined) {
      const cleanUrl = clamp(data.avatarUrl, 500);
      if (!isValidAvatarUrlString(cleanUrl)) {
        throw new Error('Invalid profile picture URL.');
      }
      if (cleanUrl || 'avatarUrl' in rawDoc) {
        payload.avatarUrl = cleanUrl;
      }
    }

    if (data.avatarStyle !== undefined) {
      payload.avatarStyle = normalizeAvatarStyle(data.avatarStyle);
    }

    return payload;
  };

  if (data.avatarUrl !== undefined) {
    const cleanUrl = clamp(data.avatarUrl, 500);
    if (!isValidAvatarUrlString(cleanUrl)) {
      throw new Error('Invalid profile picture URL.');
    }
  }

  if (data.birthDate !== undefined && data.birthDate && !normalizeIsoDateYmd(data.birthDate)) {
    throw new Error('Please enter a valid birthday date (YYYY-MM-DD).');
  }
  if (data.anniversaryDate !== undefined && data.anniversaryDate && !normalizeIsoDateYmd(data.anniversaryDate)) {
    throw new Error('Please enter a valid anniversary date (YYYY-MM-DD).');
  }

  if (data.traits !== undefined) {
    await syncUserTraitsSubcollectionFs(uid, data.traits);
  }
  if (data.lifeHighlights !== undefined) {
    await syncUserLifeHighlightsSubcollectionFs(uid, data.lifeHighlights);
  }

  const existingPlacesForHomeCheck = await listOwnerSubcollection<PlaceDoc>(uid, 'places').catch(
    () => [] as PlaceDoc[],
  );
  const hadHomePlace = userHasHomePlaceSet(existingPlacesForHomeCheck, current);

  const previewPayload = buildProfileUpdates(rawCurrent, sanitizationPatch);
  const hasRootUserUpdates = Object.keys(previewPayload).some((k) => k !== 'updatedAt');
  const updates = hasRootUserUpdates
    ? await updateUsersDocWithHealingFs(
        uid,
        'updateUserProfileFs',
        buildProfileUpdates,
        rawCurrent,
        sanitizationPatch,
      )
    : ({} as Record<string, unknown>);

  const hasHomePlace = userHasHomePlaceSet(existingPlacesForHomeCheck, {
    originSummary: String(('originSummary' in updates ? updates.originSummary : current.originSummary) || ''),
    currentResidenceSummary: String(
      ('currentResidenceSummary' in updates ? updates.currentResidenceSummary : current.currentResidenceSummary) || '',
    ),
  });
  void recordHomePlaceTransitionMetricFs(uid, hadHomePlace, hasHomePlace);

  await syncSharedProfileFs(uid);
  await syncAutoRecurringEventsFs(uid).catch(() => undefined);
  await recordActivityEventFs(uid, 'PROFILE_UPDATED', 'Personal profile information updated', 'profile');

  const appliedFieldVisibility = normalizeFieldVisibility(
    ('fieldVisibility' in updates
      ? updates.fieldVisibility
      : current.fieldVisibility) as Partial<PersonProfileFieldVisibilityMap>,
    ('visibility' in updates ? updates.visibility : current.visibility) as VisibilitySetting,
  );
  const appliedVisibility = safeVisibility(
    ('visibility' in updates ? updates.visibility : current.visibility) as string | null,
  );

  // Log individual per-field visibility changes in the owner-visible audit trail
  for (const fieldKey of PROFILE_FIELD_KEYS) {
    const prevLevel = currentFieldVisibility[fieldKey];
    const nextLevel = appliedFieldVisibility[fieldKey];
    if (prevLevel !== nextLevel) {
      await recordActivityEventFs(
        uid,
        'PROFILE_FIELD_VISIBILITY_UPDATED',
        `Changed "${PROFILE_FIELD_LABELS[fieldKey]}" privacy from ${formatFieldVisibilityLabel(prevLevel)} to ${formatFieldVisibilityLabel(nextLevel)}.`,
        'profile',
        {
          scope: `field_${fieldKey}`,
          previous: prevLevel,
          selected: nextLevel,
        },
      );
    }
  }

  if (appliedVisibility !== current.visibility && !data.fieldVisibility) {
    await recordActivityEventFs(
      uid,
      'PROFILE_SHARING_PREFERENCE_UPDATED',
      'Profile sharing preference changed',
      'profile',
      {
        scope: 'profile_details_through_family_connections',
        previous: current.visibility,
        selected: appliedVisibility,
      },
    );
  }
}

export async function updateProfileFieldVisibilityFs(
  uid: string,
  fieldKey: PersonProfileFieldKey,
  level: FieldVisibilityLevel,
): Promise<void> {
  await updateUserProfileFs(uid, {
    fieldVisibility: { [fieldKey]: safeFieldVisibilityLevel(level) },
  });
}

export async function updateUserAvatarFs(
  uid: string,
  input: {
    avatarUrl: string | null;
    avatarStyle: AvatarStyle;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanUrl = clamp(input.avatarUrl, 500);
  if (!isValidAvatarUrlString(cleanUrl)) {
    throw new Error('Invalid profile picture reference.');
  }

  await updateUserAccountFieldsFs(uid, {
    avatarUrl: cleanUrl,
    avatarStyle: normalizeAvatarStyle(input.avatarStyle),
  });

  await syncSharedProfileFs(uid);
  await recordActivityEventFs(uid, 'PROFILE_AVATAR_UPDATED', 'Updated profile picture and avatar look', 'profile');
}

export async function completeOnboardingFs(uid: string): Promise<void> {
  requireVerifiedCurrentUser();
  await updateUserAccountFieldsFs(uid, {
    onboardingCompleted: true,
  });
  await recordActivityEventFs(uid, 'ONBOARDING_COMPLETED', 'User completed initial onboarding tour', 'user');
}

function defaultPlaceHumanLabel(connectionType: PlaceConnectionType): string {
  switch (connectionType) {
    case 'residence':
      return 'Where I live';
    case 'origin':
      return "Where I'm from";
    case 'family_ancestral':
      return 'Family/ancestral place';
    case 'birthplace':
      return 'Birthplace';
    case 'work':
      return 'Work location';
    case 'study':
      return 'Study location';
    default:
      return 'Connected place';
  }
}

export async function getUserPlacesFs(uid: string): Promise<PlaceWithConnection[]> {
  const docs = await listOwnerSubcollection<PlaceDoc>(uid, 'places');
  const sorted = [...docs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
  return sorted.map((p) => ({
    id: p.numericId,
    connectionId: p.numericId,
    name: p.name,
    country: p.country,
    stateRegion: p.stateRegion || null,
    districtLga: p.districtLga || null,
    townCity: p.townCity || null,
    villageLocality: p.villageLocality || null,
    placeType: p.placeType || 'geographic_place',
    connectionType: p.connectionType,
    humanLabel: p.humanLabel || null,
    isCurrent: p.isCurrent,
    notes: p.notes || null,
    visibility: p.visibility,
  }));
}

export async function addPlaceConnectionFs(
  uid: string,
  data: {
    name: string;
    country: string;
    stateRegion?: string | null;
    districtLga?: string | null;
    townCity?: string | null;
    villageLocality?: string | null;
    placeType?: string;
    connectionType: PlaceConnectionType;
    humanLabel?: string | null;
    isCurrent?: boolean;
    notes?: string | null;
    visibility?: VisibilitySetting;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanName = clamp(data.name, 120);
  const cleanCountry = clamp(data.country, 100);
  if (!cleanName || !cleanCountry) {
    throw new Error('Place name and country are required.');
  }

  const [existingPlaces, userSnap] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places'),
    getDoc(doc(db, 'users', uid)).catch(() => null),
  ]);
  const userDocForHome = userSnap?.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const hadHomePlace = userHasHomePlaceSet(existingPlaces, userDocForHome);

  const duplicate = existingPlaces.find(
    (p) =>
      p.name.trim().toLowerCase() === cleanName.toLowerCase() &&
      p.country.trim().toLowerCase() === cleanCountry.toLowerCase() &&
      p.connectionType === data.connectionType,
  );
  if (duplicate) return;

  const placeId = generateSafeId('plc');
  const humanLabel = clamp(data.humanLabel, 120) || defaultPlaceHumanLabel(data.connectionType);
  const path = `users/${uid}/places/${placeId}`;

  const payload = {
    id: placeId,
    numericId: toNumericId(placeId),
    ownerUid: uid,
    name: cleanName,
    country: cleanCountry,
    stateRegion: clamp(data.stateRegion, 120),
    districtLga: clamp(data.districtLga, 120),
    townCity: clamp(data.townCity, 120),
    villageLocality: clamp(data.villageLocality, 120),
    placeType: clamp(data.placeType || 'geographic_place', 40) || 'geographic_place',
    connectionType: data.connectionType,
    humanLabel,
    isCurrent: Boolean(data.isCurrent),
    notes: clamp(data.notes, 600),
    visibility: safeVisibility(data.visibility),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'places', placeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const hasHomePlace = userHasHomePlaceSet(
    [...existingPlaces, { connectionType: payload.connectionType, isCurrent: payload.isCurrent }],
    userDocForHome,
  );
  void recordHomePlaceTransitionMetricFs(uid, hadHomePlace, hasHomePlace);

  await syncSharedProfileFs(uid);
  await recordActivityEventFs(uid, 'PLACE_ADDED', `Added place connection: ${cleanName}, ${cleanCountry} (${humanLabel})`, 'place');
}

export async function updatePlaceConnectionFs(
  uid: string,
  connectionId: number,
  data: {
    name: string;
    country: string;
    stateRegion?: string | null;
    districtLga?: string | null;
    townCity?: string | null;
    villageLocality?: string | null;
    placeType?: string;
    connectionType: PlaceConnectionType;
    humanLabel?: string | null;
    isCurrent?: boolean;
    notes?: string | null;
    visibility?: VisibilitySetting;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const [places, userSnap] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places'),
    getDoc(doc(db, 'users', uid)).catch(() => null),
  ]);
  const existing = places.find((p) => p.numericId === connectionId);
  if (!existing) throw new Error('Place connection not found.');
  const userDocForHome = userSnap?.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const hadHomePlace = userHasHomePlaceSet(places, userDocForHome);

  const cleanName = clamp(data.name, 120) || existing.name;
  const cleanCountry = clamp(data.country, 100) || existing.country;
  const nextVisibility = safeVisibility(data.visibility ?? existing.visibility);
  const path = `users/${uid}/places/${existing.id}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'places', existing.id), {
      name: cleanName,
      country: cleanCountry,
      stateRegion: clamp(data.stateRegion, 120),
      districtLga: clamp(data.districtLga, 120),
      townCity: clamp(data.townCity, 120),
      villageLocality: clamp(data.villageLocality, 120),
      placeType: clamp(data.placeType || existing.placeType || 'geographic_place', 40),
      connectionType: data.connectionType,
      humanLabel: clamp(data.humanLabel, 120),
      isCurrent: Boolean(data.isCurrent),
      notes: clamp(data.notes, 600),
      visibility: nextVisibility,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const updatedPlaces = places.map((p) =>
    p.numericId === connectionId
      ? { ...p, connectionType: data.connectionType, isCurrent: Boolean(data.isCurrent) }
      : p,
  );
  const hasHomePlace = userHasHomePlaceSet(updatedPlaces, userDocForHome);
  void recordHomePlaceTransitionMetricFs(uid, hadHomePlace, hasHomePlace);

  await syncSharedProfileFs(uid);
  if (data.visibility && data.visibility !== existing.visibility) {
    await recordActivityEventFs(
      uid,
      'PLACE_SHARING_PREFERENCE_UPDATED',
      `Place sharing changed for ${cleanName}, ${cleanCountry} (${existing.visibility} → ${nextVisibility})`,
      'place_connection',
      {
        scope: 'place_connection',
        previous: existing.visibility,
        selected: nextVisibility,
      },
    );
  }
  await recordActivityEventFs(uid, 'PLACE_UPDATED', `Updated place connection: ${cleanName}, ${cleanCountry}`, 'place');
}

export async function removePlaceConnectionFs(uid: string, connectionId: number): Promise<void> {
  requireVerifiedCurrentUser();
  const [places, userSnap] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places'),
    getDoc(doc(db, 'users', uid)).catch(() => null),
  ]);
  const target = places.find((p) => p.numericId === connectionId);
  if (!target) throw new Error('Place connection not found.');
  const userDocForHome = userSnap?.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const hadHomePlace = userHasHomePlaceSet(places, userDocForHome);

  const path = `users/${uid}/places/${target.id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'places', target.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  const remainingPlaces = places.filter((p) => p.numericId !== connectionId);
  const hasHomePlace = userHasHomePlaceSet(remainingPlaces, userDocForHome);
  void recordHomePlaceTransitionMetricFs(uid, hadHomePlace, hasHomePlace);

  await syncSharedProfileFs(uid);
  await recordActivityEventFs(uid, 'PLACE_REMOVED', 'Removed place connection', 'place');
}

function defaultCommunityLabel(connectionType: CommunityConnectionType | string): string {
  switch (connectionType) {
    case 'resident':
      return 'Resident';
    case 'member':
      return 'Member';
    case 'origin':
      return 'Community of Origin';
    case 'ancestral':
    case 'ancestral_connection':
      return 'Ancestral Connection';
    case 'family':
    case 'family_connection':
      return 'Family Connection';
    case 'marriage':
    case 'marriage_connection':
      return 'Marriage Connection';
    case 'professional':
      return 'Professional Association';
    default:
      return 'Community Connection';
  }
}

export async function getUserCommunitiesFs(uid: string): Promise<CommunityWithConnection[]> {
  const docs = await listOwnerSubcollection<CommunityDoc>(uid, 'communities');
  const sorted = [...docs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
  return sorted.map((c) => ({
    id: c.numericId,
    connectionId: c.numericId,
    name: c.name,
    communityType: c.communityType,
    description: c.description || null,
    associatedPlaceId: null,
    associatedPlaceName: c.associatedPlaceName || null,
    associatedPlaceCountry: c.associatedPlaceCountry || null,
    connectionType: c.connectionType,
    humanLabel: c.humanLabel || null,
    notes: c.notes || null,
    visibility: 'private',
  }));
}

export async function addCommunityConnectionFs(
  uid: string,
  data: {
    name: string;
    communityType?: CommunityType | string;
    description?: string | null;
    connectionType: CommunityConnectionType | string;
    humanLabel?: string | null;
    notes?: string | null;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanName = clamp(data.name, 140);
  if (!cleanName) throw new Error('Community name is required.');

  const existingCommunities = await listOwnerSubcollection<CommunityDoc>(uid, 'communities');
  const duplicate = existingCommunities.find(
    (c) =>
      c.name.trim().toLowerCase() === cleanName.toLowerCase() &&
      c.connectionType === data.connectionType,
  );
  if (duplicate) return;

  const communityId = generateSafeId('com');
  const humanLabel = clamp(data.humanLabel, 120) || defaultCommunityLabel(data.connectionType);
  const path = `users/${uid}/communities/${communityId}`;

  const payload = {
    id: communityId,
    numericId: toNumericId(communityId),
    ownerUid: uid,
    name: cleanName,
    communityType: (data.communityType || 'hometown') as CommunityType,
    description: clamp(data.description, 600),
    associatedPlaceName: '',
    associatedPlaceCountry: '',
    connectionType: (data.connectionType || 'member') as CommunityConnectionType,
    humanLabel,
    notes: clamp(data.notes, 600),
    visibility: 'private' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'communities', communityId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await recordActivityEventFs(uid, 'COMMUNITY_ADDED', `Connected to community: ${cleanName} (${humanLabel})`, 'community');
}

const SUPPORTED_COMMUNITY_TYPES = new Set<string>([
  'hometown',
  'village',
  'town',
  'local',
  'diaspora',
  'cultural_association',
  'other',
]);

const SUPPORTED_COMMUNITY_CONNECTIONS = new Set<string>([
  'resident',
  'member',
  'origin',
  'ancestral',
  'ancestral_connection',
  'family',
  'family_connection',
  'marriage',
  'marriage_connection',
  'professional',
  'other',
]);

export async function updateCommunityConnectionFs(
  uid: string,
  connectionId: number,
  data: {
    name: string;
    communityType?: CommunityType | string;
    description?: string | null;
    connectionType: CommunityConnectionType | string;
    humanLabel?: string | null;
    notes?: string | null;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const docs = await listOwnerSubcollection<CommunityDoc>(uid, 'communities');
  const existing = docs.find((c) => c.numericId === connectionId);
  if (!existing) throw new Error('Community connection not found.');

  const cleanName = clamp(data.name, 140);
  if (!cleanName) throw new Error('Community name is required.');

  const nextCommunityType =
    data.communityType && SUPPORTED_COMMUNITY_TYPES.has(data.communityType)
      ? (data.communityType as CommunityType)
      : existing.communityType;

  const nextConnectionType =
    data.connectionType && SUPPORTED_COMMUNITY_CONNECTIONS.has(data.connectionType)
      ? (data.connectionType as CommunityConnectionType)
      : existing.connectionType;

  const duplicate = docs.find(
    (c) =>
      c.numericId !== connectionId &&
      c.name.trim().toLowerCase() === cleanName.toLowerCase() &&
      c.connectionType === nextConnectionType,
  );
  if (duplicate) {
    throw new Error('You already have a connection with this community name and role.');
  }

  const humanLabel = clamp(data.humanLabel, 120) || defaultCommunityLabel(nextConnectionType);
  const path = `users/${uid}/communities/${existing.id}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'communities', existing.id), {
      name: cleanName,
      communityType: nextCommunityType,
      description: clamp(data.description, 600),
      connectionType: nextConnectionType,
      humanLabel,
      notes: clamp(data.notes, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await recordActivityEventFs(
    uid,
    'COMMUNITY_UPDATED',
    `Updated community connection: ${cleanName} (${humanLabel})`,
    'community',
  );
}

export async function removeCommunityConnectionFs(uid: string, connectionId: number): Promise<void> {
  requireVerifiedCurrentUser();
  const docs = await listOwnerSubcollection<CommunityDoc>(uid, 'communities');
  const target = docs.find((c) => c.numericId === connectionId);
  if (!target) throw new Error('Community connection not found.');

  const path = `users/${uid}/communities/${target.id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'communities', target.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await recordActivityEventFs(uid, 'COMMUNITY_REMOVED', 'Removed community connection', 'community');
}

export async function getUserFamilyFs(uid: string): Promise<FamilyMemberWithPerson[]> {
  const memberDocs = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const sorted = [...memberDocs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

  const seenLinkedUids = new Set<string>();
  const seenNameKeys = new Set<string>();
  const dedupedDocs: FamilyMemberDoc[] = [];

  for (const m of sorted) {
    if (m.linkedUid) {
      if (seenLinkedUids.has(m.linkedUid)) continue;
      seenLinkedUids.add(m.linkedUid);
    }
    const anchorKey = m.anchorPersonNumericId || 0;
    const coAnchorKey = m.coAnchorPersonNumericId || 0;
    const relKey = m.anchorRelationshipType || m.relationshipType;
    const nameKey = `${m.firstName.trim().toLowerCase()}_${m.lastName.trim().toLowerCase()}_${anchorKey}_${coAnchorKey}_${relKey}`;
    if (seenNameKeys.has(nameKey)) continue;
    seenNameKeys.add(nameKey);
    dedupedDocs.push(m);
  }

  const byNumericId = new Map<number, FamilyMemberDoc>();
  for (const docItem of dedupedDocs) {
    byNumericId.set(docItem.numericId, docItem);
  }

  interface ResolvedChain {
    steps: RelationshipType[];
    anchorPersonNumericId: number;
    anchorRelationshipType: RelationshipType;
    anchorName: string | null;
  }

  const chainMap = new Map<number, ResolvedChain>();
  const resolveChain = (member: FamilyMemberDoc, visiting: Set<number>): ResolvedChain => {
    const cached = chainMap.get(member.numericId);
    if (cached) return cached;

    const rawAnchorId =
      typeof member.anchorPersonNumericId === 'number' && member.anchorPersonNumericId > 0
        ? member.anchorPersonNumericId
        : 0;
    const anchorDoc = rawAnchorId ? byNumericId.get(rawAnchorId) : undefined;

    if (!anchorDoc || rawAnchorId === member.numericId || visiting.has(member.numericId)) {
      const res: ResolvedChain = {
        steps: [member.relationshipType],
        anchorPersonNumericId: 0,
        anchorRelationshipType: member.relationshipType,
        anchorName: null,
      };
      chainMap.set(member.numericId, res);
      return res;
    }

    visiting.add(member.numericId);
    const parentChain = resolveChain(anchorDoc, visiting);
    visiting.delete(member.numericId);

    const anchorRel = member.anchorRelationshipType || member.relationshipType;
    const anchorName = `${anchorDoc.firstName} ${anchorDoc.lastName}`.trim();

    const res: ResolvedChain = {
      steps: [...parentChain.steps, anchorRel],
      anchorPersonNumericId: anchorDoc.numericId,
      anchorRelationshipType: anchorRel,
      anchorName: anchorName || null,
    };
    chainMap.set(member.numericId, res);
    return res;
  };

  for (const m of dedupedDocs) {
    resolveChain(m, new Set<number>());
  }

  const results: FamilyMemberWithPerson[] = [];

  for (const m of dedupedDocs) {
    const chain = chainMap.get(m.numericId)!;
    let sharedProfile: SharedProfileDoc | null = null;
    if (m.linkedUid && m.linkedUid !== uid) {
      const spPath = `sharedProfiles/${m.linkedUid}`;
      try {
        const spSnap = await getDoc(doc(db, 'sharedProfiles', m.linkedUid));
        if (spSnap.exists()) {
          const spData = spSnap.data() as SharedProfileDoc;
          if (spData.visibility === 'shared' || spData.visibility === 'public') {
            sharedProfile = spData;
          }
        }
      } catch (error) {
        // Non-shared profiles with 'private' docs deny cross-user read cleanly
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (!msg.includes('permission') && !msg.includes('insufficient')) {
          handleFirestoreError(error, OperationType.GET, spPath);
        }
      }
    }

    const isLinkedAccount = Boolean(m.linkedUid);
    const canViewSharedDetails = isLinkedAccount ? Boolean(sharedProfile) : !m.isLiving;
    const effectiveGender = isLinkedAccount
      ? (sharedProfile?.gender && sharedProfile.gender !== 'unspecified'
          ? sharedProfile.gender
          : null)
      : m.gender && m.gender !== 'unspecified'
      ? m.gender
      : null;

    const effectiveAnchorRel = chain.anchorRelationshipType;
    const rawCoAnchorId =
      effectiveAnchorRel === 'child' &&
      typeof m.coAnchorPersonNumericId === 'number' &&
      m.coAnchorPersonNumericId > 0 &&
      m.coAnchorPersonNumericId !== m.numericId &&
      m.coAnchorPersonNumericId !== chain.anchorPersonNumericId
        ? m.coAnchorPersonNumericId
        : 0;
    const coAnchorDoc = rawCoAnchorId ? byNumericId.get(rawCoAnchorId) : undefined;
    const coAnchorName = coAnchorDoc
      ? `${coAnchorDoc.firstName} ${coAnchorDoc.lastName}`.trim() || null
      : null;

    let kinship = resolveKinshipForChain(chain.steps, effectiveGender);
    if (kinship.isExtended && coAnchorDoc) {
      const coChain = chainMap.get(coAnchorDoc.numericId);
      if (coChain) {
        const coKinship = resolveKinshipForChain([...coChain.steps, effectiveAnchorRel], effectiveGender);
        if (!coKinship.isExtended) {
          kinship = coKinship;
        }
      }
    }

    const spFv = sharedProfile
      ? normalizeFieldVisibility(sharedProfile.fieldVisibility, sharedProfile.visibility)
      : null;

    const canSeePhoto = Boolean(sharedProfile && spFv && spFv.photo !== 'private');
    const canSeeOrigin = isLinkedAccount
      ? Boolean(sharedProfile && spFv && spFv.originSummary !== 'private')
      : !m.isLiving;
    const canSeeCity = Boolean(sharedProfile && spFv && spFv.currentCity !== 'private');

    const canSeeSharedTraits = Boolean(sharedProfile && spFv && spFv.traits !== 'private');
    const canSeeSharedHighlights = Boolean(
      sharedProfile && spFv && spFv.lifeHighlights !== 'private',
    );
    let sharedTraits: UserTraitSelection[] = [];
    let sharedHighlights: LifeHighlightItem[] = [];
    if (m.linkedUid && m.linkedUid !== uid && sharedProfile && (canSeeSharedTraits || canSeeSharedHighlights)) {
      const [traitDocs, highlightDocs] = await Promise.all([
        canSeeSharedTraits
          ? getDocs(
              query(
                collection(db, 'sharedProfiles', m.linkedUid, 'traits'),
                where('visibility', 'in', ['kin', 'community']),
              ),
            )
              .then((snap) => snap.docs.map((d) => d.data() as SharedProfileTraitDoc))
              .catch(() => [] as SharedProfileTraitDoc[])
          : Promise.resolve([] as SharedProfileTraitDoc[]),
        canSeeSharedHighlights
          ? getDocs(
              query(
                collection(db, 'sharedProfiles', m.linkedUid, 'lifeHighlights'),
                where('visibility', 'in', ['kin', 'community']),
              ),
            )
              .then((snap) => snap.docs.map((d) => d.data() as SharedProfileHighlightDoc))
              .catch(() => [] as SharedProfileHighlightDoc[])
          : Promise.resolve([] as SharedProfileHighlightDoc[]),
      ]);
      sharedTraits = canSeeSharedTraits
        ? traitDocs.length > 0
          ? normalizeUserTraitsList(traitDocs).sort((a, b) => a.name.localeCompare(b.name))
          : normalizeUserTraitsList(sharedProfile.traits)
        : [];
      sharedHighlights = canSeeSharedHighlights
        ? highlightDocs.length > 0
          ? normalizeLifeHighlightsList(highlightDocs)
          : normalizeLifeHighlightsList(sharedProfile.lifeHighlights)
        : [];
    }

    results.push({
      relationshipId: m.numericId,
      personId: m.numericId,
      firstName: sharedProfile?.firstName || m.firstName,
      lastName: sharedProfile?.lastName || m.lastName,
      otherNames: canViewSharedDetails ? sharedProfile?.otherNames || m.otherNames || null : null,
      relationshipType: kinship.canonicalRelationship,
      inverseRelationshipType: getInverseRelationship(kinship.canonicalRelationship),
      relationshipConfidence: safeConfidence(m.relationshipConfidence),
      anchorPersonNumericId: chain.anchorPersonNumericId,
      anchorRelationshipType: chain.anchorRelationshipType,
      anchorName: chain.anchorName,
      coAnchorPersonNumericId: coAnchorDoc ? coAnchorDoc.numericId : 0,
      coAnchorName,
      displayRelationshipLabel: kinship.displayLabel,
      generation: kinship.generation,
      isExtended: kinship.isExtended,
      notes: canViewSharedDetails ? m.notes || null : null,
      bio: sharedProfile && spFv && spFv.bio !== 'private' ? sharedProfile.bio || null : null,
      tagline: sharedProfile && spFv && spFv.tagline !== 'private' ? sharedProfile.tagline || null : null,
      occupation: sharedProfile && spFv && spFv.occupation !== 'private' ? sharedProfile.occupation || null : null,
      currentCity:
        canSeeCity && sharedProfile
          ? sharedProfile.currentCity || sharedProfile.currentResidenceSummary || null
          : null,
      languages:
        sharedProfile && spFv && spFv.languages !== 'private'
          ? normalizeLanguagesList(sharedProfile.languages)
          : [],
      traits: sharedTraits,
      lifeHighlights: sharedHighlights,
      fieldVisibility: spFv || undefined,
      gender: effectiveGender,
      isLiving: m.isLiving,
      birthDate: isLinkedAccount
        ? (sharedProfile && spFv && spFv.birthDate !== 'private'
            ? normalizeIsoDateYmd(sharedProfile.birthDate) || null
            : null)
        : !m.isLiving
          ? m.birthDate || null
          : null,
      anniversaryDate:
        isLinkedAccount && sharedProfile && spFv && spFv.anniversaryDate !== 'private'
          ? normalizeIsoDateYmd(sharedProfile.anniversaryDate) || null
          : null,
      deathDate: !m.isLiving ? m.deathDate || null : null,
      placesCount: sharedProfile
        ? sharedProfile.sharedPlacesCount
        : !isLinkedAccount && !m.isLiving && (m.originPlaceName || m.originPlaceCountry)
        ? 1
        : 0,
      userId: m.linkedUid ? toNumericId(m.linkedUid) : null,
      hasAccount: isLinkedAccount,
      userEmail: null,
      userDisplayName: sharedProfile?.displayName || null,
      avatarUrl: canSeePhoto ? sharedProfile?.avatarUrl || null : null,
      avatarStyle:
        canSeePhoto && sharedProfile?.avatarStyle
          ? normalizeAvatarStyle(sharedProfile.avatarStyle)
          : null,
      visibility: sharedProfile?.visibility || m.visibility,
      memberDocId: m.id,
      linkedUid: m.linkedUid || null,
      pendingInviteId: m.pendingInviteId || null,
      placeOfOrigin: canSeeOrigin
        ? sharedProfile?.placeOfOriginName
          ? { name: sharedProfile.placeOfOriginName, country: sharedProfile.placeOfOriginCountry }
          : (m.originPlaceName || m.originPlaceCountry)
          ? { name: m.originPlaceName, country: m.originPlaceCountry }
          : null
        : null,
      originSummary: canSeeOrigin ? sharedProfile?.originSummary || null : null,
      currentResidenceSummary: canSeeCity ? sharedProfile?.currentResidenceSummary || null : null,
    });
  }

  if (dedupedDocs.some((m) => Boolean(m.linkedUid) && safeConfidence(m.relationshipConfidence) === 'confirmed')) {
    void offerPendingSuggestionsForJoinedRelativeFs(uid);
  }

  return results;
}

export async function getUserFamilyTreeFs(uid: string): Promise<FamilyTreeGraph> {
  const overview = await getUserOverviewFs(uid);
  const places = await getUserPlacesFs(uid);
  const selfOriginPlace = places.find((p) => p.connectionType === 'origin' || p.connectionType === 'birthplace');
  const selfOrigin = selfOriginPlace
    ? `${selfOriginPlace.name}, ${selfOriginPlace.country}`
    : overview.profile.originSummary || null;

  const selfNode: FamilyTreeNode = {
    personId: overview.person.id,
    firstName: overview.person.firstName,
    lastName: overview.person.lastName,
    otherNames: overview.person.otherNames,
    gender: overview.person.gender,
    relationshipType: 'self',
    anchorPersonNumericId: 0,
    anchorRelationshipType: null,
    anchorName: null,
    generation: 0,
    generationLabel: 'You',
    isExtended: false,
    isSelf: true,
    isLiving: overview.person.isLiving,
    hasAccount: true,
    userId: overview.user.id,
    userEmail: overview.user.email,
    userDisplayName: overview.user.displayName,
    avatarUrl: overview.profile.avatarUrl,
    avatarStyle: overview.profile.avatarStyle || DEFAULT_AVATAR_STYLE,
    notes: null,
    bio: overview.profile.bio || null,
    tagline: overview.profile.tagline || null,
    occupation: overview.profile.occupation || null,
    currentCity: overview.profile.currentCity || overview.profile.currentResidenceSummary || null,
    languages: overview.profile.languages || [],
    traits: overview.profile.traits || [],
    lifeHighlights: overview.profile.lifeHighlights || [],
    fieldVisibility: overview.profile.fieldVisibility,
    placeOfOrigin: selfOrigin,
    placesCount: places.length,
    visibility: overview.profile.visibility,
  };

  const familyMembers = await getUserFamilyFs(uid);
  const nodes: FamilyTreeNode[] = [selfNode];
  const generations: Record<number, FamilyTreeNode[]> = {
    0: [selfNode],
  };

  const placeMap = new Map<string, { name: string; country: string }>();
  if (selfOriginPlace) {
    placeMap.set(`${selfOriginPlace.name}-${selfOriginPlace.country}`, {
      name: selfOriginPlace.name,
      country: selfOriginPlace.country,
    });
  }

  let membersWithAccounts = 1;
  let hasExtendedMembers = false;
  for (const member of familyMembers) {
    const isExtended = Boolean(member.isExtended);
    const generation = typeof member.generation === 'number' ? member.generation : 0;
    const generationLabel = isExtended
      ? 'Extended Family'
      : generation === 0
      ? member.relationshipType === 'spouse'
        ? 'Spouses & Partners'
        : member.relationshipType === 'sibling'
        ? 'Siblings'
        : 'Your Generation'
      : getGenerationTitle(generation);

    if (isExtended) hasExtendedMembers = true;

    const placeStr = member.placeOfOrigin
      ? [member.placeOfOrigin.name, member.placeOfOrigin.country].filter(Boolean).join(', ')
      : member.originSummary || null;

    if (member.placeOfOrigin && member.placeOfOrigin.name) {
      placeMap.set(`${member.placeOfOrigin.name}-${member.placeOfOrigin.country}`, member.placeOfOrigin);
    }
    if (member.hasAccount) membersWithAccounts++;

    const node: FamilyTreeNode = {
      personId: member.personId,
      relationshipId: member.relationshipId,
      firstName: member.firstName,
      lastName: member.lastName,
      otherNames: member.otherNames,
      gender: member.gender,
      relationshipType: member.relationshipType,
      relationshipConfidence: safeConfidence(member.relationshipConfidence),
      anchorPersonNumericId: member.anchorPersonNumericId || 0,
      anchorRelationshipType: member.anchorRelationshipType || member.relationshipType,
      anchorName: member.anchorName || null,
      coAnchorPersonNumericId: member.coAnchorPersonNumericId || 0,
      coAnchorName: member.coAnchorName || null,
      displayRelationshipLabel: member.displayRelationshipLabel || null,
      generation,
      generationLabel,
      isExtended,
      isSelf: false,
      isLiving: member.isLiving,
      birthDate: member.birthDate || null,
      deathDate: member.deathDate || null,
      hasAccount: Boolean(member.hasAccount),
      userId: member.userId,
      userEmail: member.userEmail,
      userDisplayName: member.userDisplayName,
      avatarUrl: member.avatarUrl || null,
      avatarStyle: member.avatarStyle || null,
      notes: member.notes,
      bio: member.bio || null,
      tagline: member.tagline || null,
      occupation: member.occupation || null,
      currentCity: member.currentCity || null,
      languages: member.languages || [],
      traits: member.traits || [],
      lifeHighlights: member.lifeHighlights || [],
      fieldVisibility: member.fieldVisibility,
      memberDocId: member.memberDocId,
      linkedUid: member.linkedUid || null,
      pendingInviteId: member.pendingInviteId || null,
      placeOfOrigin: placeStr,
      placesCount: member.placesCount,
      visibility: member.visibility,
    };

    nodes.push(node);
    if (!isExtended) {
      if (!generations[generation]) generations[generation] = [];
      generations[generation].push(node);
    }
  }

  const numericGenerationsCount = Object.entries(generations).filter(([, list]) => list.length > 0).length;
  const generationsCount = numericGenerationsCount + (hasExtendedMembers ? 1 : 0);
  return {
    self: selfNode,
    nodes,
    generations,
    summary: {
      totalMembers: nodes.length,
      generationsCount,
      membersWithAccounts,
      placesCount: placeMap.size,
      placesList: Array.from(placeMap.values()),
    },
  };
}

function resolveStepsForAnchor(
  members: FamilyMemberDoc[],
  anchorPersonNumericId: number,
  anchorRel: RelationshipType,
): RelationshipType[] {
  const byId = new Map<number, FamilyMemberDoc>();
  for (const m of members) byId.set(m.numericId, m);

  const reverseSteps: RelationshipType[] = [anchorRel];
  let currentId = anchorPersonNumericId;
  const visited = new Set<number>();

  while (currentId > 0) {
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const anchor = byId.get(currentId);
    if (!anchor) break;
    const nextAnchorId =
      typeof anchor.anchorPersonNumericId === 'number' && anchor.anchorPersonNumericId > 0
        ? anchor.anchorPersonNumericId
        : 0;
    const rel = nextAnchorId > 0
      ? (anchor.anchorRelationshipType || anchor.relationshipType)
      : anchor.relationshipType;
    reverseSteps.push(rel);
    currentId = nextAnchorId;
  }

  return reverseSteps.reverse();
}

export async function addFamilyMemberFs(
  uid: string,
  data: {
    firstName: string;
    lastName: string;
    otherNames?: string | null;
    gender?: string | null;
    isLiving?: boolean;
    birthDate?: string | null;
    deathDate?: string | null;
    relationshipType: RelationshipType;
    relationshipConfidence?: RelationshipConfidence;
    anchorPersonNumericId?: number | null;
    anchorRelationshipType?: RelationshipType | null;
    coAnchorPersonNumericId?: number | null;
    notes?: string | null;
    visibility?: VisibilitySetting;
    originPlace?: { name?: string | null; country?: string | null };
  },
): Promise<{ alreadyConnected?: boolean }> {
  requireVerifiedCurrentUser();
  const firstName = clamp(data.firstName, 80);
  const lastName = clamp(data.lastName, 80);
  if (!firstName || !lastName) {
    throw new Error('First name and last name are required.');
  }
  const anchorRel = safeRelationship(data.anchorRelationshipType || data.relationshipType);
  const isLiving = data.isLiving !== undefined ? Boolean(data.isLiving) : true;
  const existing = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');

  const anchorId =
    typeof data.anchorPersonNumericId === 'number' && data.anchorPersonNumericId > 0
      ? data.anchorPersonNumericId
      : 0;
  if (anchorId > 0 && !existing.some((m) => m.numericId === anchorId)) {
    throw new Error('Selected anchor family member was not found.');
  }

  const coAnchorId =
    anchorRel === 'child' &&
    typeof data.coAnchorPersonNumericId === 'number' &&
    data.coAnchorPersonNumericId > 0 &&
    data.coAnchorPersonNumericId !== anchorId
      ? data.coAnchorPersonNumericId
      : 0;
  if (coAnchorId > 0 && !existing.some((m) => m.numericId === coAnchorId)) {
    throw new Error('Selected second parent was not found.');
  }

  const validation = validateFamilyRecordConstraints(
    {
      firstName,
      lastName,
      anchorPersonNumericId: anchorId,
      coAnchorPersonNumericId: coAnchorId,
      relationshipType: anchorRel,
      isLiving,
      birthDate: isLiving ? null : data.birthDate || null,
      deathDate: isLiving ? null : data.deathDate || null,
    },
    existing.map((m) => ({
      personId: m.numericId,
      firstName: m.firstName,
      lastName: m.lastName,
      relationshipType: m.relationshipType,
      anchorPersonNumericId: m.anchorPersonNumericId || 0,
      anchorRelationshipType: m.anchorRelationshipType || m.relationshipType,
      coAnchorPersonNumericId: m.coAnchorPersonNumericId || 0,
      isLiving: m.isLiving,
      birthDate: m.birthDate || null,
      deathDate: m.deathDate || null,
    })),
  );
  if (validation.errors.length > 0) {
    throw new Error(validation.errors[0]);
  }

  const canonicalRel = anchorId > 0
    ? resolveKinshipForChain(resolveStepsForAnchor(existing, anchorId, anchorRel), data.gender).canonicalRelationship
    : anchorRel;

  const duplicate = existing.find((m) => {
    if (
      m.firstName.trim().toLowerCase() !== firstName.toLowerCase() ||
      m.lastName.trim().toLowerCase() !== lastName.toLowerCase() ||
      (m.anchorRelationshipType || m.relationshipType) !== anchorRel
    ) {
      return false;
    }
    const existingAnchor = m.anchorPersonNumericId || 0;
    const existingCoAnchor = m.coAnchorPersonNumericId || 0;
    return (
      (existingAnchor === anchorId && existingCoAnchor === coAnchorId) ||
      (coAnchorId > 0 && existingAnchor === coAnchorId && existingCoAnchor === anchorId)
    );
  });
  if (duplicate) return { alreadyConnected: true };

  const memberId = generateSafeId('mem');
  const path = `users/${uid}/familyMembers/${memberId}`;
  const allowDetails = !isLiving;
  const confidence = safeConfidence(data.relationshipConfidence);

  const payload = {
    id: memberId,
    numericId: toNumericId(memberId),
    ownerUid: uid,
    linkedUid: '',
    pendingInviteId: '',
    firstName,
    lastName,
    otherNames: allowDetails ? clamp(data.otherNames, 120) : '',
    gender: safeGender(data.gender),
    isLiving,
    birthDate: allowDetails ? clamp(data.birthDate, 32) : '',
    deathDate: allowDetails ? clamp(data.deathDate, 32) : '',
    relationshipType: canonicalRel,
    inverseRelationshipType: getInverseRelationship(canonicalRel),
    relationshipConfidence: confidence,
    anchorPersonNumericId: anchorId,
    anchorRelationshipType: anchorRel,
    coAnchorPersonNumericId: coAnchorId,
    notes: allowDetails ? clamp(data.notes, 600) : '',
    visibility: safeVisibility(data.visibility),
    originPlaceName: allowDetails ? clamp(data.originPlace?.name, 120) : '',
    originPlaceCountry: allowDetails ? clamp(data.originPlace?.country, 100) : '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'familyMembers', memberId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void recordActiveFamilyThisWeekFs(uid);
  await recordActivityEventFs(
    uid,
    'FAMILY_MEMBER_ADDED',
    `Added ${isLiving ? '' : 'late '}family connection: ${firstName} ${lastName} (${anchorRel}, ${confidence})`,
    'person',
  );
  await syncAllOwnerSharedBranchesFs(uid).catch(() => {});
  return {};
}

export async function updateFamilyRelationshipFs(
  uid: string,
  relationshipIdOrPersonId: number,
  data: {
    firstName?: string;
    lastName?: string;
    otherNames?: string | null;
    gender?: string | null;
    isLiving?: boolean;
    birthDate?: string | null;
    deathDate?: string | null;
    relationshipType?: RelationshipType;
    relationshipConfidence?: RelationshipConfidence;
    anchorPersonNumericId?: number | null;
    anchorRelationshipType?: RelationshipType | null;
    coAnchorPersonNumericId?: number | null;
    notes?: string | null;
    originPlace?: { name?: string | null; country?: string | null } | null;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const existing = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const target = existing.find((m) => m.numericId === relationshipIdOrPersonId);
  if (!target) throw new Error('Relationship not found.');

  if (target.linkedUid) {
    if (
      data.firstName !== undefined ||
      data.lastName !== undefined ||
      data.otherNames !== undefined ||
      data.gender !== undefined ||
      data.isLiving !== undefined ||
      data.birthDate !== undefined ||
      data.deathDate !== undefined ||
      data.originPlace !== undefined
    ) {
      throw new Error('Only an unclaimed family profile you created can have those details edited here.');
    }
  }

  const nextIsLiving = data.isLiving !== undefined ? Boolean(data.isLiving) : target.isLiving;
  if (data.notes?.trim() && nextIsLiving && !target.linkedUid) {
    throw new Error('Relationship notes can be added after this living relative claims their family record, or when marked as deceased.');
  }

  const byId = new Map<number, FamilyMemberDoc>();
  for (const m of existing) byId.set(m.numericId, m);

  const ensureNoBranchCycle = (startId: number) => {
    const queue: number[] = [startId];
    const seen = new Set<number>();
    while (queue.length > 0) {
      const cursor = queue.shift()!;
      if (cursor <= 0) continue;
      if (cursor === target.numericId) {
        throw new Error('Cannot connect a relative under their own branch (circular connection).');
      }
      if (seen.has(cursor)) continue;
      seen.add(cursor);
      const ancestor = byId.get(cursor);
      if (ancestor?.anchorPersonNumericId && ancestor.anchorPersonNumericId > 0) {
        queue.push(ancestor.anchorPersonNumericId);
      }
      if (ancestor?.coAnchorPersonNumericId && ancestor.coAnchorPersonNumericId > 0) {
        queue.push(ancestor.coAnchorPersonNumericId);
      }
    }
  };

  const nextAnchorId =
    data.anchorPersonNumericId !== undefined
      ? data.anchorPersonNumericId && data.anchorPersonNumericId > 0
        ? data.anchorPersonNumericId
        : 0
      : target.anchorPersonNumericId || 0;

  if (nextAnchorId === target.numericId) {
    throw new Error('A family member cannot be connected to themselves.');
  }
  if (nextAnchorId > 0) {
    if (!byId.has(nextAnchorId)) {
      throw new Error('Selected anchor family member was not found.');
    }
    ensureNoBranchCycle(nextAnchorId);
  }

  const nextAnchorRel = data.anchorRelationshipType
    ? safeRelationship(data.anchorRelationshipType)
    : data.relationshipType
    ? safeRelationship(data.relationshipType)
    : target.anchorRelationshipType || target.relationshipType;

  let nextCoAnchorId =
    data.coAnchorPersonNumericId !== undefined
      ? data.coAnchorPersonNumericId && data.coAnchorPersonNumericId > 0
        ? data.coAnchorPersonNumericId
        : 0
      : target.coAnchorPersonNumericId || 0;

  if (nextAnchorRel !== 'child' || nextCoAnchorId === nextAnchorId || nextCoAnchorId === target.numericId) {
    nextCoAnchorId = 0;
  }
  if (nextCoAnchorId > 0) {
    if (!byId.has(nextCoAnchorId)) {
      throw new Error('Selected second parent was not found.');
    }
    ensureNoBranchCycle(nextCoAnchorId);
  }

  const nextFirstNameForValidation = !target.linkedUid && data.firstName !== undefined ? clamp(data.firstName, 80) : target.firstName;
  const nextLastNameForValidation = !target.linkedUid && data.lastName !== undefined ? clamp(data.lastName, 80) : target.lastName;
  const nextBirthDateForValidation =
    !target.linkedUid && !nextIsLiving
      ? data.birthDate !== undefined
        ? clamp(data.birthDate, 32)
        : target.birthDate || ''
      : '';
  const nextDeathDateForValidation =
    !target.linkedUid && !nextIsLiving
      ? data.deathDate !== undefined
        ? clamp(data.deathDate, 32)
        : target.deathDate || ''
      : '';

  const validation = validateFamilyRecordConstraints(
    {
      editingPersonId: target.numericId,
      firstName: nextFirstNameForValidation || target.firstName,
      lastName: nextLastNameForValidation || target.lastName,
      anchorPersonNumericId: nextAnchorId,
      coAnchorPersonNumericId: nextCoAnchorId,
      relationshipType: nextAnchorRel,
      isLiving: nextIsLiving,
      birthDate: nextBirthDateForValidation || null,
      deathDate: nextDeathDateForValidation || null,
    },
    existing.map((m) => ({
      personId: m.numericId,
      firstName: m.firstName,
      lastName: m.lastName,
      relationshipType: m.relationshipType,
      anchorPersonNumericId: m.anchorPersonNumericId || 0,
      anchorRelationshipType: m.anchorRelationshipType || m.relationshipType,
      coAnchorPersonNumericId: m.coAnchorPersonNumericId || 0,
      isLiving: m.isLiving,
      birthDate: m.birthDate || null,
      deathDate: m.deathDate || null,
    })),
  );
  if (validation.errors.length > 0) {
    throw new Error(validation.errors[0]);
  }

  const nextRel = nextAnchorId > 0
    ? resolveKinshipForChain(resolveStepsForAnchor(existing, nextAnchorId, nextAnchorRel), data.gender || target.gender).canonicalRelationship
    : nextAnchorRel;

  const path = `users/${uid}/familyMembers/${target.id}`;
  const nextConfidence =
    data.relationshipConfidence !== undefined
      ? safeConfidence(data.relationshipConfidence)
      : safeConfidence(target.relationshipConfidence);

  const updatePayload: Record<string, unknown> = {
    relationshipType: nextRel,
    inverseRelationshipType: getInverseRelationship(nextRel),
    relationshipConfidence: nextConfidence,
    anchorPersonNumericId: nextAnchorId,
    anchorRelationshipType: nextAnchorRel,
    coAnchorPersonNumericId: nextCoAnchorId,
    notes:
      target.linkedUid
        ? data.notes !== undefined
          ? clamp(data.notes, 600)
          : target.notes
        : nextIsLiving
        ? ''
        : data.notes !== undefined
        ? clamp(data.notes, 600)
        : target.notes,
    updatedAt: serverTimestamp(),
  };

  if (!target.linkedUid) {
    const nextFirstName = data.firstName !== undefined ? clamp(data.firstName, 80) : target.firstName;
    const nextLastName = data.lastName !== undefined ? clamp(data.lastName, 80) : target.lastName;
    if (!nextFirstName || !nextLastName) {
      throw new Error('First name and last name are required.');
    }
    updatePayload.firstName = nextFirstName;
    updatePayload.lastName = nextLastName;
    updatePayload.gender = data.gender !== undefined ? safeGender(data.gender) : target.gender;
    updatePayload.isLiving = nextIsLiving;

    if (nextIsLiving) {
      updatePayload.otherNames = '';
      updatePayload.birthDate = '';
      updatePayload.deathDate = '';
      updatePayload.originPlaceName = '';
      updatePayload.originPlaceCountry = '';
    } else {
      updatePayload.otherNames =
        data.otherNames !== undefined ? clamp(data.otherNames, 120) : target.otherNames;
      updatePayload.birthDate =
        data.birthDate !== undefined ? clamp(data.birthDate, 32) : target.birthDate || '';
      updatePayload.deathDate =
        data.deathDate !== undefined ? clamp(data.deathDate, 32) : target.deathDate || '';
      updatePayload.originPlaceName =
        data.originPlace !== undefined
          ? clamp(data.originPlace?.name, 120)
          : target.originPlaceName;
      updatePayload.originPlaceCountry =
        data.originPlace !== undefined
          ? clamp(data.originPlace?.country, 100)
          : target.originPlaceCountry;
    }
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'familyMembers', target.id), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  void recordActiveFamilyThisWeekFs(uid);
  await recordActivityEventFs(uid, 'RELATIONSHIP_UPDATED', `Updated relationship #${target.numericId}`, 'relationship');
  await syncAllOwnerSharedBranchesFs(uid).catch(() => {});
}

export async function removeRelationshipFs(uid: string, relationshipIdOrPersonId: number): Promise<void> {
  requireVerifiedCurrentUser();
  const existing = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const target = existing.find((m) => m.numericId === relationshipIdOrPersonId);
  if (!target) throw new Error('Relationship not found.');

  let pendingInv: FamilyInvitationDoc | null = null;
  if (target.pendingInviteId) {
    try {
      const invSnap = await getDoc(doc(db, 'familyInvitations', target.pendingInviteId));
      if (invSnap.exists()) {
        const candidate = invSnap.data() as FamilyInvitationDoc;
        if (candidate.inviterUid === uid && candidate.status === 'pending') {
          pendingInv = { ...candidate, id: candidate.id || invSnap.id };
        }
      }
    } catch {
      // If invitation is no longer accessible or already cleaned up, still delete the relationship record
    }
  }

  const path = `users/${uid}/familyMembers/${target.id}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', uid, 'familyMembers', target.id));

  if (pendingInv) {
    batch.update(doc(db, 'familyInvitations', pendingInv.id), {
      ...buildInvitationLegacyUpdateCleanup(pendingInv, pendingInv.id, 'revoke'),
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    const logId = generateSafeId('blog');
    batch.set(
      doc(db, 'branchAuditLogs', logId),
      buildBranchAuditPayload({
        logId,
        ownerUid: uid,
        actorUid: uid,
        actorName: pendingInv.inviterName || 'Branch Owner',
        action: 'INVITE_REVOKED',
        branchId: pendingInv.branchId || 'all',
        branchLabel: pendingInv.branchLabel || 'Whole Family Tree',
        invitationId: pendingInv.id,
        targetName: pendingInv.inviteeEmail || pendingInv.personName || 'Invited relative',
        previousPermission: safePermissionLevel(pendingInv.permissionLevel),
        newPermission: '',
        summary: `Revoked pending invitation for "${pendingInv.branchLabel || 'Whole Family Tree'}" after removing ${pendingInv.personName || 'relative'}.`,
      }),
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, pendingInv ? OperationType.UPDATE : OperationType.DELETE, pendingInv ? `familyInvitations/${pendingInv.id}` : path);
  }

  await recordActivityEventFs(uid, 'RELATIONSHIP_REMOVED', 'Removed family connection', 'relationship');
  await syncAllOwnerSharedBranchesFs(uid).catch(() => {});
}

function sanitizeRuleId(value: string | null | undefined, max: number): string {
  const cleaned = clamp(value, max).replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned;
}

const ALLOWED_FAMILY_INVITATION_KEYS = new Set([
  'id',
  'numericId',
  'inviterUid',
  'inviterName',
  'inviterFirstName',
  'inviterLastName',
  'inviterGender',
  'memberId',
  'memberNumericId',
  'personName',
  'inviteeEmail',
  'shareMode',
  'branchId',
  'branchScope',
  'branchRootPersonId',
  'branchLabel',
  'permissionLevel',
  'inviteCodeHash',
  'relationshipType',
  'gender',
  'inviterFamilyCount',
  'status',
  'acceptedByUid',
  'declinedByUid',
  'expiresAt',
  'acceptedAt',
  'declinedAt',
  'createdAt',
  'updatedAt',
]);

function isFirestoreTimestampLike(val: unknown): boolean {
  return Boolean(
    val &&
      (val instanceof Timestamp ||
        (typeof val === 'object' &&
          typeof (val as { toDate?: unknown }).toDate === 'function' &&
          typeof (val as { seconds?: unknown }).seconds === 'number')),
  );
}

function buildInvitationLegacyUpdateCleanup(
  inv: Partial<FamilyInvitationDoc>,
  inviteId: string,
  mode: 'revoke' | 'accept' | 'decline',
  fallbackInviteCodeHash?: string,
): Record<string, unknown> {
  const raw = inv as Record<string, unknown>;
  const patch: Record<string, unknown> = {};

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_FAMILY_INVITATION_KEYS.has(key)) {
      patch[key] = deleteField();
    }
  }

  if (raw.id !== inviteId) {
    patch.id = inviteId;
  }
  if (!('numericId' in raw) || typeof raw.numericId !== 'number' || !Number.isSafeInteger(raw.numericId) || raw.numericId < 1) {
    patch.numericId = toNumericId(inviteId);
  }
  if (!('memberId' in raw) || typeof raw.memberId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(raw.memberId)) {
    patch.memberId = 'branch_invite';
  }
  if (!('memberNumericId' in raw) || typeof raw.memberNumericId !== 'number' || !Number.isSafeInteger(raw.memberNumericId) || raw.memberNumericId < 0) {
    patch.memberNumericId = 0;
  }
  if (!('inviterName' in raw) || typeof raw.inviterName !== 'string' || raw.inviterName.length < 1 || raw.inviterName.length > 120) {
    patch.inviterName = clamp(typeof raw.inviterName === 'string' ? raw.inviterName : '', 120) || 'GeoSmart Member';
  }
  if (!('personName' in raw) || typeof raw.personName !== 'string' || raw.personName.length < 1 || raw.personName.length > 160) {
    patch.personName = clamp(typeof raw.personName === 'string' ? raw.personName : '', 160) || 'Relative';
  }
  if (!('inviterFirstName' in raw) || typeof raw.inviterFirstName !== 'string' || raw.inviterFirstName.length < 1 || raw.inviterFirstName.length > 80) {
    const firstWord = typeof inv.inviterName === 'string' ? inv.inviterName.trim().split(/\s+/)[0] : '';
    patch.inviterFirstName = clamp(typeof raw.inviterFirstName === 'string' && raw.inviterFirstName.trim() ? raw.inviterFirstName : firstWord, 80) || 'GeoSmart';
  }
  if (!('inviterLastName' in raw) || typeof raw.inviterLastName !== 'string' || raw.inviterLastName.length > 80) {
    patch.inviterLastName = clamp(typeof raw.inviterLastName === 'string' ? raw.inviterLastName : '', 80);
  }
  if (!('inviterGender' in raw) || typeof raw.inviterGender !== 'string' || !SUPPORTED_GENDERS.has(raw.inviterGender)) {
    patch.inviterGender = 'unspecified';
  }
  if (!('inviterFamilyCount' in raw) || typeof raw.inviterFamilyCount !== 'number' || !Number.isSafeInteger(raw.inviterFamilyCount) || raw.inviterFamilyCount < 0 || raw.inviterFamilyCount > 5000) {
    const n = typeof raw.inviterFamilyCount === 'number' && Number.isFinite(raw.inviterFamilyCount) ? Math.trunc(raw.inviterFamilyCount) : 0;
    patch.inviterFamilyCount = Math.max(0, Math.min(5000, n));
  }

  const rawEmailStr = typeof raw.inviteeEmail === 'string' ? raw.inviteeEmail : '';
  const trimmedEmail = rawEmailStr.trim();
  const hasValidRawEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmailStr) && rawEmailStr.length >= 3 && rawEmailStr.length <= 254;
  const hasValidTrimmedEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) && trimmedEmail.length >= 3 && trimmedEmail.length <= 254;

  if (!('inviteeEmail' in raw) || typeof raw.inviteeEmail !== 'string' || (rawEmailStr !== '' && !hasValidRawEmail)) {
    patch.inviteeEmail = hasValidTrimmedEmail ? trimmedEmail.toLowerCase() : '';
  }

  const resultingEmail = typeof patch.inviteeEmail === 'string' ? patch.inviteeEmail : rawEmailStr;
  const resultingEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resultingEmail) && resultingEmail.length >= 3 && resultingEmail.length <= 254;

  if ('shareMode' in raw) {
    if (raw.shareMode !== 'email' && raw.shareMode !== 'link') {
      patch.shareMode = resultingEmailValid ? 'email' : 'link';
    } else if (raw.shareMode === 'email' && !resultingEmailValid) {
      patch.shareMode = 'link';
    }
  } else if (!resultingEmailValid) {
    patch.shareMode = 'link';
  }

  if (!('inviteCodeHash' in raw) || typeof raw.inviteCodeHash !== 'string' || !/^[a-f0-9]{64}$/.test(raw.inviteCodeHash)) {
    if (/^inv_[a-f0-9]{64}$/.test(inviteId)) {
      patch.inviteCodeHash = inviteId.slice(4);
    } else if (fallbackInviteCodeHash && /^[a-f0-9]{64}$/.test(fallbackInviteCodeHash)) {
      patch.inviteCodeHash = fallbackInviteCodeHash;
    }
  }

  if ('branchId' in raw && (typeof raw.branchId !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(raw.branchId))) {
    patch.branchId = sanitizeRuleId(typeof raw.branchId === 'string' ? raw.branchId : '', 48) || 'all';
  }
  if ('branchScope' in raw && (typeof raw.branchScope !== 'string' || !SUPPORTED_BRANCH_SCOPES.has(raw.branchScope as BranchScope))) {
    patch.branchScope = 'all';
  }
  if ('branchRootPersonId' in raw && (typeof raw.branchRootPersonId !== 'number' || !Number.isSafeInteger(raw.branchRootPersonId) || raw.branchRootPersonId < 0)) {
    patch.branchRootPersonId = 0;
  }
  if ('branchLabel' in raw && (typeof raw.branchLabel !== 'string' || raw.branchLabel.length > 120)) {
    patch.branchLabel = clamp(typeof raw.branchLabel === 'string' ? raw.branchLabel : '', 120);
  }
  if ('permissionLevel' in raw && (typeof raw.permissionLevel !== 'string' || !SUPPORTED_PERMISSION_LEVELS.has(raw.permissionLevel as BranchPermissionLevel))) {
    patch.permissionLevel = 'view';
  }
  if (!('relationshipType' in raw) || typeof raw.relationshipType !== 'string' || !SUPPORTED_RELATIONSHIPS.has(raw.relationshipType as RelationshipType)) {
    patch.relationshipType = 'relative';
  }
  if (!('gender' in raw) || typeof raw.gender !== 'string' || !SUPPORTED_GENDERS.has(raw.gender)) {
    patch.gender = 'unspecified';
  }
  if (!('expiresAt' in raw) || !isFirestoreTimestampLike(raw.expiresAt)) {
    patch.expiresAt = Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  }
  if (!('createdAt' in raw) || !isFirestoreTimestampLike(raw.createdAt)) {
    patch.createdAt = serverTimestamp();
  }

  if (mode !== 'accept' && raw.acceptedByUid !== '') {
    patch.acceptedByUid = '';
  }
  if (mode !== 'accept' && 'acceptedAt' in raw) {
    patch.acceptedAt = deleteField();
  }
  if (mode !== 'decline' && 'declinedAt' in raw) {
    patch.declinedAt = deleteField();
  }
  if (mode !== 'decline' && 'declinedByUid' in raw && raw.declinedByUid !== '') {
    patch.declinedByUid = '';
  }

  return patch;
}

function buildBranchAuditPayload(params: {
  logId: string;
  ownerUid: string;
  actorUid: string;
  actorName: string;
  action: BranchAuditAction;
  branchId: string;
  branchLabel: string;
  invitationId?: string;
  permissionId?: string;
  targetUid?: string;
  targetName?: string;
  previousPermission?: '' | BranchPermissionLevel;
  newPermission?: '' | BranchPermissionLevel;
  summary: string;
}) {
  return {
    id: params.logId,
    numericId: toNumericId(params.logId),
    ownerUid: params.ownerUid,
    actorUid: params.actorUid,
    actorName: clamp(params.actorName, 120) || 'GeoSmart Member',
    action: params.action,
    branchId: sanitizeRuleId(params.branchId, 48) || 'all',
    branchLabel: clamp(params.branchLabel, 120) || 'Whole Family Tree',
    invitationId: sanitizeRuleId(params.invitationId, 128),
    permissionId: sanitizeRuleId(params.permissionId, 128),
    targetUid: sanitizeRuleId(params.targetUid, 128),
    targetName: clamp(params.targetName, 120),
    previousPermission: params.previousPermission || '',
    newPermission: params.newPermission || '',
    summary: clamp(params.summary, 280) || 'Branch sharing updated',
    createdAt: serverTimestamp(),
  };
}

async function syncOwnerSharedBranchFs(
  ownerUid: string,
  ownerName: string,
  branchId: string,
  branchScope: BranchScope,
  branchRootPersonId: number,
  branchLabel: string,
): Promise<void> {
  const safeBranchId = clamp(branchId, 48).replace(/[^a-zA-Z0-9_-]/g, '_') || 'all';
  const branchKey = `${ownerUid}__${safeBranchId}`;
  const branchRef = doc(db, 'sharedBranches', branchKey);

  let existingBranchSnap;
  try {
    existingBranchSnap = await getDoc(branchRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sharedBranches/${branchKey}`);
  }

  const allMembers = await getUserFamilyFs(ownerUid);
  const rawDocs = await listOwnerSubcollection<FamilyMemberDoc>(ownerUid, 'familyMembers');
  const docIdByNumeric = new Map<number, string>();
  for (const d of rawDocs) docIdByNumeric.set(d.numericId, d.id);

  const branchMembers = filterMembersForBranch(allMembers, branchScope, branchRootPersonId);
  const existingSnapshotMap = new Map<string, SharedBranchMemberDoc>();
  if (existingBranchSnap.exists()) {
    try {
      const existingMemberSnap = await getDocs(collection(db, 'sharedBranches', branchKey, 'members'));
      for (const d of existingMemberSnap.docs) {
        existingSnapshotMap.set(d.id, d.data() as SharedBranchMemberDoc);
      }
    } catch {
      // Ignore transient subcollection read error
    }
  }

  const batch = writeBatch(db);
  if (!existingBranchSnap.exists()) {
    batch.set(branchRef, {
      id: branchKey,
      numericId: toNumericId(branchKey),
      ownerUid,
      ownerName: clamp(ownerName, 120) || 'Branch Owner',
      branchId: safeBranchId,
      branchScope,
      branchRootPersonId: Math.max(0, branchRootPersonId || 0),
      branchLabel: clamp(branchLabel, 120) || 'Whole Family Tree',
      viewerUids: [],
      contributorUids: [],
      editorUids: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(branchRef, {
      ownerName: clamp(ownerName, 120) || 'Branch Owner',
      branchLabel: clamp(branchLabel, 120) || 'Whole Family Tree',
      updatedAt: serverTimestamp(),
    });
  }

  const desiredSourceIds = new Set<string>();
  for (const m of branchMembers) {
    const memberDocId = `src_${m.personId}`;
    desiredSourceIds.add(memberDocId);
    const existingMember = existingSnapshotMap.get(memberDocId);
    const rawDoc = rawDocs.find((d) => d.numericId === m.personId);
    const isClaimedShared = Boolean(m.hasAccount) && m.visibility !== 'private';
    const allowRicherDetails = !m.isLiving || isClaimedShared;
    const maskedLastName = m.isLiving && !m.hasAccount
      ? (m.lastName ? `${m.lastName.trim().charAt(0)}.` : '')
      : m.lastName;

    const payload: Record<string, unknown> = {
      id: memberDocId,
      numericId: m.personId,
      branchKey,
      ownerUid,
      sourceMemberId: docIdByNumeric.get(m.personId) || '',
      sourceMemberNumericId: m.personId,
      linkedUid: rawDoc?.linkedUid || '',
      firstName: clamp(m.firstName, 80) || 'Relative',
      lastName: clamp(maskedLastName, 80),
      gender: safeGender(m.gender),
      isLiving: Boolean(m.isLiving),
      relationshipType: safeRelationship(m.relationshipType),
      relationshipConfidence: safeConfidence(m.relationshipConfidence),
      anchorPersonNumericId: Math.max(0, m.anchorPersonNumericId || 0),
      anchorRelationshipType: safeRelationship(m.anchorRelationshipType || m.relationshipType),
      coAnchorPersonNumericId: Math.max(0, m.coAnchorPersonNumericId || 0),
      originPlaceName: allowRicherDetails ? clamp(m.placeOfOrigin?.name, 120) : '',
      originPlaceCountry: allowRicherDetails ? clamp(m.placeOfOrigin?.country, 100) : '',
      notes: allowRicherDetails ? clamp(m.notes, 600) : '',
      createdByUid: existingMember?.createdByUid || ownerUid,
      createdByName: existingMember?.createdByName || clamp(ownerName, 120) || 'Branch Owner',
      updatedByUid: ownerUid,
      updatedByName: clamp(ownerName, 120) || 'Branch Owner',
      createdAt: existingMember ? existingMember.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (allowRicherDetails && m.birthDate) payload.birthDate = clamp(m.birthDate, 32);
    if (!m.isLiving && m.deathDate) payload.deathDate = clamp(m.deathDate, 32);

    batch.set(doc(db, 'sharedBranches', branchKey, 'members', memberDocId), payload);
  }

  // Remove stale owner-synced src_* entries that no longer belong to the branch (preserving contributor-added bm_* entries)
  for (const [docId] of existingSnapshotMap.entries()) {
    if (docId.startsWith('src_') && !desiredSourceIds.has(docId)) {
      batch.delete(doc(db, 'sharedBranches', branchKey, 'members', docId));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sharedBranches/${branchKey}`);
  }
}

async function syncAllOwnerSharedBranchesFs(ownerUid: string): Promise<void> {
  const userSnap = await getDoc(doc(db, 'users', ownerUid));
  if (!userSnap.exists()) return;
  const userDoc = userSnap.data() as UserAccountDoc;
  const ownerName = clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`, 120) || 'Branch Owner';
  const branchSnap = await getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', ownerUid)));
  for (const d of branchSnap.docs) {
    const b = d.data() as SharedBranchDoc;
    await syncOwnerSharedBranchFs(
      ownerUid,
      ownerName,
      b.branchId,
      safeBranchScope(b.branchScope),
      b.branchRootPersonId || 0,
      b.branchLabel,
    );
  }
}

export async function createFamilyInvitationFs(
  uid: string,
  data: {
    personId?: number;
    inviteeEmail?: string;
    relationshipType?: string;
    shareMode?: InvitationShareMode;
    branchId?: string;
    branchScope?: BranchScope;
    branchRootPersonId?: number;
    branchLabel?: string;
    permissionLevel?: BranchPermissionLevel;
  },
): Promise<{
  inviteCode: string;
  inviteId: string;
  inviteUrl: string;
  shareMode: InvitationShareMode;
  branchId: string;
  branchLabel: string;
  permissionLevel: BranchPermissionLevel;
  inviterName: string;
  personName: string;
}> {
  const user = requireVerifiedCurrentUser();
  const rawEmail = (data.inviteeEmail || '').trim().toLowerCase();
  const shareMode: InvitationShareMode = data.shareMode
    ? data.shareMode
    : rawEmail
    ? 'email'
    : 'link';

  if (shareMode === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      throw new Error('Enter a valid email address for the invited relative.');
    }
    if (user.email && rawEmail === user.email.trim().toLowerCase()) {
      throw new Error('You cannot invite your own email address.');
    }
  } else if (rawEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254)) {
    throw new Error('Enter a valid email address or leave email blank to use a share link.');
  }

  const members = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const personId = typeof data.personId === 'number' && data.personId > 0 ? data.personId : 0;
  let member: FamilyMemberDoc | undefined;
  if (personId > 0) {
    member = members.find((m) => m.numericId === personId);
    if (!member || member.linkedUid) {
      throw new Error('Only an unclaimed living family record in your tree can be linked by invitation.');
    }
    if (!member.isLiving) {
      throw new Error('Deceased family members cannot be invited to claim an account.');
    }
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  if (!userSnap.exists()) throw new Error('User account record not found.');
  const userDoc = userSnap.data() as UserAccountDoc;
  const inviterName = clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`, 120) || 'GeoSmart Member';

  const branchScope = safeBranchScope(data.branchScope);
  const branchRootPersonId = branchScope === 'person' ? Math.max(0, data.branchRootPersonId || personId || 0) : 0;
  const branchId = clamp(
    data.branchId || (branchScope === 'person' && branchRootPersonId > 0 ? `person_${branchRootPersonId}` : branchScope),
    48,
  ).replace(/[^a-zA-Z0-9_-]/g, '_') || 'all';
  const branchLabel = clamp(data.branchLabel, 120) || 'Whole Family Tree';
  const permissionLevel = safePermissionLevel(data.permissionLevel);

  // Sync the owner's branch snapshot before issuing the invitation
  await syncOwnerSharedBranchFs(uid, inviterName, branchId, branchScope, branchRootPersonId, branchLabel);

  const inviteCode = generateInviteCode();
  const inviteCodeHash = await sha256Hex(inviteCode);
  const inviteId = `inv_${inviteCodeHash}`;
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  const personName = member
    ? clamp(`${member.firstName} ${member.lastName}`, 160)
    : branchLabel;
  const logId = generateSafeId('blog');

  let supersededPendingInv: FamilyInvitationDoc | null = null;
  if (member?.pendingInviteId) {
    try {
      const prevInvSnap = await getDoc(doc(db, 'familyInvitations', member.pendingInviteId));
      if (prevInvSnap.exists()) {
        const prevInv = prevInvSnap.data() as FamilyInvitationDoc;
        if (prevInv.inviterUid === uid && prevInv.status === 'pending') {
          supersededPendingInv = { ...prevInv, id: prevInv.id || prevInvSnap.id };
        }
      }
    } catch {
      // Ignore if previous invitation doc no longer exists
    }
  }

  const batch = writeBatch(db);
  if (supersededPendingInv) {
    batch.update(doc(db, 'familyInvitations', supersededPendingInv.id), {
      ...buildInvitationLegacyUpdateCleanup(supersededPendingInv, supersededPendingInv.id, 'revoke'),
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
    const revokeLogId = generateSafeId('blog');
    batch.set(
      doc(db, 'branchAuditLogs', revokeLogId),
      buildBranchAuditPayload({
        logId: revokeLogId,
        ownerUid: uid,
        actorUid: uid,
        actorName: inviterName,
        action: 'INVITE_REVOKED',
        branchId: supersededPendingInv.branchId || 'all',
        branchLabel: supersededPendingInv.branchLabel || 'Whole Family Tree',
        invitationId: supersededPendingInv.id,
        targetName: supersededPendingInv.inviteeEmail || supersededPendingInv.personName || 'Invited relative',
        previousPermission: safePermissionLevel(supersededPendingInv.permissionLevel),
        newPermission: '',
        summary: `Superseded previous pending invitation for ${supersededPendingInv.personName} with a newer invitation.`,
      }),
    );
  }
  if (member) {
    batch.update(doc(db, 'users', uid, 'familyMembers', member.id), {
      pendingInviteId: inviteId,
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'familyInvitations', inviteId), {
    id: inviteId,
    numericId: toNumericId(inviteId),
    inviterUid: uid,
    inviterName,
    inviterFirstName: clamp(userDoc.firstName, 80) || 'GeoSmart',
    inviterLastName: clamp(userDoc.lastName, 80),
    inviterGender: safeGender(userDoc.gender),
    memberId: member ? member.id : 'branch_invite',
    memberNumericId: member ? member.numericId : 0,
    personName,
    inviteeEmail: shareMode === 'email' ? clamp(rawEmail, 254) : '',
    shareMode,
    branchId,
    branchScope,
    branchRootPersonId,
    branchLabel,
    permissionLevel,
    inviteCodeHash,
    relationshipType: member ? member.relationshipType : safeRelationship(data.relationshipType || 'relative'),
    gender: member ? safeGender(member.gender) : 'unspecified',
    inviterFamilyCount: members.length,
    status: 'pending',
    acceptedByUid: '',
    declinedByUid: '',
    expiresAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: uid,
      actorUid: uid,
      actorName: inviterName,
      action: 'INVITE_CREATED',
      branchId,
      branchLabel,
      invitationId: inviteId,
      targetName: member ? personName : rawEmail || 'Share link invitation',
      previousPermission: '',
      newPermission: permissionLevel,
      summary: `Created ${shareMode === 'link' ? 'share-link' : 'email'} invitation for "${branchLabel}" with ${permissionLevel} permission${member ? ` (${personName})` : ''}.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `familyInvitations/${inviteId}`);
  }

  void recordInvitationSentMetricFs(uid);

  await recordActivityEventFs(
    uid,
    'FAMILY_INVITATION_CREATED',
    `Created invitation for "${branchLabel}" (${permissionLevel} access)`,
    'branch',
  );

  return {
    inviteCode,
    inviteId,
    inviteUrl: buildInvitationLink(inviteCode),
    shareMode,
    branchId,
    branchLabel,
    permissionLevel,
    inviterName,
    personName,
  };
}

export async function recordBranchShareChannelFs(
  uid: string,
  params: {
    channel: 'link' | 'sms' | 'whatsapp';
    invitationId: string;
    branchId: string;
    branchLabel: string;
    permissionLevel: BranchPermissionLevel;
    targetName?: string;
  },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (user.uid !== uid) return;
  const userSnap = await getDoc(doc(db, 'users', uid));
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const actorName = clamp(userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`, 120) || 'Branch Owner';

  const action: BranchAuditAction =
    params.channel === 'whatsapp'
      ? 'INVITE_SHARED_WHATSAPP'
      : params.channel === 'sms'
      ? 'INVITE_SHARED_SMS'
      : 'INVITE_SHARED_LINK';
  const channelLabel =
    params.channel === 'whatsapp' ? 'WhatsApp' : params.channel === 'sms' ? 'SMS' : 'link';

  const logId = generateSafeId('blog');
  try {
    await setDoc(
      doc(db, 'branchAuditLogs', logId),
      buildBranchAuditPayload({
        logId,
        ownerUid: uid,
        actorUid: uid,
        actorName,
        action,
        branchId: params.branchId,
        branchLabel: params.branchLabel,
        invitationId: params.invitationId,
        targetName: params.targetName || 'Relative',
        previousPermission: '',
        newPermission: params.permissionLevel,
        summary: `Shared invitation via ${channelLabel} for "${params.branchLabel}" (${params.permissionLevel} access).`,
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `branchAuditLogs/${logId}`);
  }
}

export async function getSentFamilyInvitationsFs(uid: string): Promise<FamilyInvitationRecord[]> {
  const path = 'familyInvitations';
  let docs: FamilyInvitationDoc[] = [];
  try {
    const q = query(collection(db, path), where('inviterUid', '==', uid));
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => ({ ...(d.data() as FamilyInvitationDoc), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  return [...docs]
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
    .map((inv) => ({
      id: typeof inv.numericId === 'number' && inv.numericId >= 1 ? inv.numericId : toNumericId(inv.id),
      inviteId: inv.id,
      inviterUserId: toNumericId(inv.inviterUid),
      inviterName: inv.inviterName,
      personId: inv.memberNumericId,
      personName: inv.personName,
      inviteeEmail: inv.inviteeEmail || null,
      inviteCode: null,
      shareMode: inv.shareMode || (inv.inviteeEmail ? 'email' : 'link'),
      branchId: inv.branchId || 'all',
      branchScope: safeBranchScope(inv.branchScope),
      branchRootPersonId: inv.branchRootPersonId || 0,
      branchLabel: inv.branchLabel || 'Whole Family Tree',
      permissionLevel: safePermissionLevel(inv.permissionLevel),
      relationshipType: inv.relationshipType,
      gender: inv.gender === 'unspecified' ? null : inv.gender,
      status: inv.status,
      acceptedByUid: inv.acceptedByUid || '',
      expiresAt: tsToIso(inv.expiresAt),
      createdAt: tsToIso(inv.createdAt),
      acceptedAt: inv.acceptedAt ? tsToIso(inv.acceptedAt) : null,
      declinedAt: inv.declinedAt ? tsToIso(inv.declinedAt) : null,
    }));
}

async function listReceivedPendingInvitations(email: string, uid: string): Promise<FamilyInvitationDoc[]> {
  const emailLower = email.trim().toLowerCase();
  const path = 'familyInvitations';
  let docs: FamilyInvitationDoc[] = [];
  try {
    const q = query(collection(db, path), where('inviteeEmail', '==', emailLower));
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => ({ ...(d.data() as FamilyInvitationDoc), id: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const now = Date.now();
  return docs.filter(
    (inv) =>
      inv.inviterUid !== uid &&
      inv.status === 'pending' &&
      tsToMs(inv.expiresAt) > now,
  );
}

export async function getKinshipDiscoverySuggestionsFs(
  uid: string,
): Promise<{ suggestions: KinshipDiscoveryMatch[]; emailVerified: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.email) {
    return { suggestions: [], emailVerified: false };
  }
  if (!fbUser.emailVerified) {
    return { suggestions: [], emailVerified: false };
  }

  const pending = await listReceivedPendingInvitations(fbUser.email, uid);
  return {
    emailVerified: true,
    suggestions: pending.map((inv) => ({
      invitationId: inv.numericId,
      inviteId: inv.id,
      personId: inv.memberNumericId,
      discoveredByUserId: toNumericId(inv.inviterUid),
      discoveredByName: inv.inviterName || 'A GeoSmart member',
      suggestedRelationship: inv.relationshipType,
      suggestedGender: inv.gender === 'unspecified' ? null : inv.gender,
      personName: inv.personName,
      matchReason: 'A family branch invitation was sent to your verified email address.',
      totalFamilyInNetwork: inv.inviterFamilyCount,
      shareMode: inv.shareMode || 'email',
      branchId: inv.branchId || 'all',
      branchScope: safeBranchScope(inv.branchScope),
      branchLabel: inv.branchLabel || 'Whole Family Tree',
      permissionLevel: safePermissionLevel(inv.permissionLevel),
      expiresAt: tsToIso(inv.expiresAt),
    })),
  };
}

async function resolveInvitationByCode(uid: string, inviteCode: string): Promise<FamilyInvitationDoc | null> {
  const cleanCode = inviteCode.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(cleanCode)) {
    throw new Error('Invalid invitation code format.');
  }

  const hash = await sha256Hex(cleanCode);
  const directInviteId = `inv_${hash}`;

  try {
    const snap = await getDoc(doc(db, 'familyInvitations', directInviteId));
    if (snap.exists()) {
      return { ...(snap.data() as FamilyInvitationDoc), id: snap.id };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (!msg.includes('permission') && !msg.includes('insufficient')) {
      handleFirestoreError(err, OperationType.GET, `familyInvitations/${directInviteId}`);
    }
  }

  const fbUser = auth.currentUser;
  if (fbUser?.email && fbUser.emailVerified) {
    const emailMatches = await listReceivedPendingInvitations(fbUser.email, uid);
    const legacyMatch = emailMatches.find((inv) => inv.inviteCodeHash === hash);
    if (legacyMatch) return legacyMatch;
  }

  return null;
}

export async function lookupInvitationByCodeFs(
  uid: string,
  inviteCode: string,
): Promise<KinshipDiscoveryMatch | null> {
  requireVerifiedCurrentUser();
  const inv = await resolveInvitationByCode(uid, inviteCode);
  if (!inv) {
    throw new Error('Invitation link or code was not found, or it is restricted to another email address.');
  }
  if (inv.inviterUid === uid) {
    throw new Error('You created this invitation. Share the link with a relative to let them accept or decline.');
  }
  if (inv.status === 'accepted') {
    throw new Error('This invitation has already been accepted.');
  }
  if (inv.status === 'declined') {
    throw new Error('This invitation was declined.');
  }
  if (inv.status === 'revoked') {
    throw new Error('This invitation has been revoked by the branch owner.');
  }
  if (inv.status === 'expired' || tsToMs(inv.expiresAt) <= Date.now()) {
    throw new Error('This invitation has expired.');
  }

  return {
    invitationId: inv.numericId,
    inviteId: inv.id,
    inviteCode: inviteCode.trim(),
    personId: inv.memberNumericId,
    discoveredByUserId: toNumericId(inv.inviterUid),
    discoveredByName: inv.inviterName || 'A GeoSmart member',
    suggestedRelationship: inv.relationshipType,
    suggestedGender: inv.gender === 'unspecified' ? null : inv.gender,
    personName: inv.personName,
    matchReason: `${inv.inviterName || 'A relative'} invited you to join "${inv.branchLabel || 'Whole Family Tree'}".`,
    totalFamilyInNetwork: inv.inviterFamilyCount,
    shareMode: inv.shareMode || (inv.inviteeEmail ? 'email' : 'link'),
    branchId: inv.branchId || 'all',
    branchScope: safeBranchScope(inv.branchScope),
    branchLabel: inv.branchLabel || 'Whole Family Tree',
    permissionLevel: safePermissionLevel(inv.permissionLevel),
    expiresAt: tsToIso(inv.expiresAt),
  };
}

async function acceptInvitationDoc(uid: string, inviteDoc: FamilyInvitationDoc): Promise<void> {
  if (inviteDoc.inviterUid === uid) {
    throw new Error('You cannot accept your own invitation.');
  }
  if (inviteDoc.status !== 'pending' || tsToMs(inviteDoc.expiresAt) <= Date.now()) {
    throw new Error('This invitation is no longer pending or has expired.');
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const granteeName = clamp(
    userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || auth.currentUser?.displayName || 'Relative',
    120,
  ) || 'Relative';

  const existingFamily = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const alreadyLinked = existingFamily.find((m) => m.linkedUid === inviteDoc.inviterUid);

  const reciprocalType = getInverseRelationship(inviteDoc.relationshipType);
  const newMemberId = generateSafeId('mem');

  const branchId = inviteDoc.branchId || 'all';
  const branchScope = safeBranchScope(inviteDoc.branchScope);
  const branchRootPersonId = inviteDoc.branchRootPersonId || 0;
  const branchLabel = inviteDoc.branchLabel || 'Whole Family Tree';
  const permissionLevel = safePermissionLevel(inviteDoc.permissionLevel);
  const permId = `${inviteDoc.inviterUid}__${branchId}__${uid}`;
  const branchKey = `${inviteDoc.inviterUid}__${branchId}`;

  let existingPermSnap = null;
  if (inviteDoc.branchId) {
    existingPermSnap = await getDoc(doc(db, 'branchPermissions', permId)).catch(() => null);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'familyInvitations', inviteDoc.id), {
    ...buildInvitationLegacyUpdateCleanup(inviteDoc, inviteDoc.id, 'accept'),
    status: 'accepted',
    acceptedByUid: uid,
    acceptedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (inviteDoc.memberId && inviteDoc.memberId !== 'branch_invite') {
    batch.update(doc(db, 'users', inviteDoc.inviterUid, 'familyMembers', inviteDoc.memberId), {
      linkedUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  if (!alreadyLinked) {
    batch.set(doc(db, 'users', uid, 'familyMembers', newMemberId), {
      id: newMemberId,
      numericId: toNumericId(newMemberId),
      ownerUid: uid,
      linkedUid: inviteDoc.inviterUid,
      pendingInviteId: '',
      firstName: clamp(inviteDoc.inviterFirstName || 'Family', 80) || 'Family',
      lastName: clamp(inviteDoc.inviterLastName || 'Member', 80) || 'Member',
      otherNames: '',
      gender: safeGender(inviteDoc.inviterGender),
      isLiving: true,
      relationshipType: reciprocalType,
      inverseRelationshipType: inviteDoc.relationshipType,
      relationshipConfidence: 'confirmed',
      notes: '',
      visibility: 'private',
      originPlaceName: '',
      originPlaceCountry: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (inviteDoc.branchId) {
    if (existingPermSnap && existingPermSnap.exists()) {
      batch.update(doc(db, 'branchPermissions', permId), {
        ownerName: clamp(inviteDoc.inviterName, 120) || 'Branch Owner',
        granteeName,
        branchLabel,
        permissionLevel,
        status: 'active',
        invitationId: inviteDoc.id,
        revokedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'branchPermissions', permId), {
        id: permId,
        numericId: toNumericId(permId),
        ownerUid: inviteDoc.inviterUid,
        ownerName: clamp(inviteDoc.inviterName, 120) || 'Branch Owner',
        granteeUid: uid,
        granteeName,
        branchId,
        branchScope,
        branchRootPersonId,
        branchLabel,
        permissionLevel,
        status: 'active',
        invitationId: inviteDoc.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'sharedBranches', branchKey), {
      viewerUids: arrayUnion(uid),
      contributorUids:
        permissionLevel === 'add' || permissionLevel === 'edit'
          ? arrayUnion(uid)
          : arrayRemove(uid),
      editorUids:
        permissionLevel === 'edit'
          ? arrayUnion(uid)
          : arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });

    const logId = generateSafeId('blog');
    batch.set(
      doc(db, 'branchAuditLogs', logId),
      buildBranchAuditPayload({
        logId,
        ownerUid: inviteDoc.inviterUid,
        actorUid: uid,
        actorName: granteeName,
        action: 'INVITE_ACCEPTED',
        branchId,
        branchLabel,
        invitationId: inviteDoc.id,
        permissionId: permId,
        targetUid: uid,
        targetName: granteeName,
        previousPermission: '',
        newPermission: permissionLevel,
        summary: `${granteeName} accepted invitation to "${branchLabel}" with ${permissionLevel} access.`,
      }),
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `familyInvitations/${inviteDoc.id}`);
  }

  void recordInvitationAcceptedMetricFs(uid);

  await recordActivityEventFs(
    uid,
    'FAMILY_INVITATION_ACCEPTED',
    `Accepted invitation from ${inviteDoc.inviterName} for "${branchLabel}" (${permissionLevel})`,
    'branch',
  );
}

export async function claimDiscoveredPersonFs(uid: string, invitationNumericId: number): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (!user.email) throw new Error('A verified email is required to accept this invitation.');

  const pending = await listReceivedPendingInvitations(user.email, uid);
  const match = pending.find((inv) => inv.numericId === invitationNumericId);
  if (!match) {
    throw new Error('This invitation is no longer available or has expired.');
  }

  await acceptInvitationDoc(uid, match);
}

export async function acceptFamilyInvitationByCodeFs(uid: string, inviteCode: string): Promise<void> {
  requireVerifiedCurrentUser();
  const match = await resolveInvitationByCode(uid, inviteCode);
  if (!match || match.status !== 'pending' || tsToMs(match.expiresAt) <= Date.now()) {
    throw new Error('This invitation link or code is invalid, already used, or expired.');
  }
  await acceptInvitationDoc(uid, match);
}

export async function declineFamilyInvitationFs(
  uid: string,
  params: { inviteId?: string; invitationNumericId?: number; inviteCode?: string },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  let match: FamilyInvitationDoc | null = null;

  if (params.inviteCode) {
    match = await resolveInvitationByCode(uid, params.inviteCode);
  } else if (params.inviteId) {
    const snap = await getDoc(doc(db, 'familyInvitations', params.inviteId));
    if (snap.exists()) match = { ...(snap.data() as FamilyInvitationDoc), id: snap.id };
  } else if (typeof params.invitationNumericId === 'number' && user.email) {
    const pending = await listReceivedPendingInvitations(user.email, uid);
    match = pending.find((inv) => inv.numericId === params.invitationNumericId) || null;
  }

  if (!match || match.status !== 'pending' || tsToMs(match.expiresAt) <= Date.now()) {
    throw new Error('This invitation is no longer pending or has expired.');
  }
  if (match.inviterUid === uid) {
    throw new Error('You cannot decline your own invitation.');
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const recipientName = clamp(
    userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Invited Relative',
    120,
  ) || 'Invited Relative';

  const branchId = match.branchId || 'all';
  const branchLabel = match.branchLabel || 'Whole Family Tree';
  const permissionLevel = safePermissionLevel(match.permissionLevel);
  const logId = generateSafeId('blog');

  const batch = writeBatch(db);
  batch.update(doc(db, 'familyInvitations', match.id), {
    ...buildInvitationLegacyUpdateCleanup(match, match.id, 'decline'),
    status: 'declined',
    declinedByUid: uid,
    declinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: match.inviterUid,
      actorUid: uid,
      actorName: recipientName,
      action: 'INVITE_DECLINED',
      branchId,
      branchLabel,
      invitationId: match.id,
      targetUid: uid,
      targetName: recipientName,
      previousPermission: '',
      newPermission: permissionLevel,
      summary: `${recipientName} declined the invitation to "${branchLabel}" (${permissionLevel}).`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `familyInvitations/${match.id}`);
  }
}

export async function revokeFamilyInvitationFs(uid: string, inviteId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const invRef = doc(db, 'familyInvitations', inviteId);
  const snap = await getDoc(invRef);
  if (!snap.exists()) throw new Error('Invitation not found.');
  const inv = snap.data() as FamilyInvitationDoc;
  if (inv.inviterUid !== uid) throw new Error('Only the branch owner can revoke this invitation.');
  if (inv.status !== 'pending') throw new Error('Only pending invitations can be revoked.');

  let clearMemberPendingInvite = false;
  if (inv.memberId && inv.memberId !== 'branch_invite') {
    try {
      const memSnap = await getDoc(doc(db, 'users', uid, 'familyMembers', inv.memberId));
      if (memSnap.exists() && (memSnap.data() as FamilyMemberDoc).pendingInviteId === inviteId) {
        clearMemberPendingInvite = true;
      }
    } catch {
      // Ignore if member doc was already removed
    }
  }

  const raw = inv as unknown as Record<string, unknown>;
  const logId = generateSafeId('blog');
  const resolvedInvId = inviteId;
  const fallbackHash = /^inv_[a-f0-9]{64}$/.test(resolvedInvId)
    ? resolvedInvId.slice(4)
    : await sha256Hex(resolvedInvId);
  const updatePayload = {
    ...buildInvitationLegacyUpdateCleanup(inv, resolvedInvId, 'revoke', fallbackHash),
    numericId:
      typeof raw.numericId === 'number' && Number.isFinite(raw.numericId) && Math.trunc(raw.numericId) >= 1
        ? Math.trunc(raw.numericId)
        : toNumericId(resolvedInvId),
    memberNumericId:
      typeof raw.memberNumericId === 'number' && Number.isFinite(raw.memberNumericId) && Math.trunc(raw.memberNumericId) >= 0
        ? Math.trunc(raw.memberNumericId)
        : 0,
    inviterFamilyCount:
      typeof raw.inviterFamilyCount === 'number' && Number.isFinite(raw.inviterFamilyCount)
        ? Math.max(0, Math.min(5000, Math.trunc(raw.inviterFamilyCount)))
        : 0,
    ...('branchRootPersonId' in raw
      ? {
          branchRootPersonId:
            typeof raw.branchRootPersonId === 'number' && Number.isFinite(raw.branchRootPersonId) && Math.trunc(raw.branchRootPersonId) >= 0
              ? Math.trunc(raw.branchRootPersonId)
              : 0,
        }
      : {}),
    status: 'revoked',
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(invRef, updatePayload);
  } catch (error) {
    const isPermDenied =
      (error as { code?: string })?.code === 'permission-denied' ||
      (error instanceof Error && /insufficient permissions/i.test(error.message));
    if (isPermDenied) {
      try {
        await deleteDoc(invRef);
      } catch (deleteErr) {
        handleFirestoreError(deleteErr, OperationType.UPDATE, `familyInvitations/${inviteId}`);
      }
    } else {
      handleFirestoreError(error, OperationType.UPDATE, `familyInvitations/${inviteId}`);
    }
  }

  try {
    await setDoc(
      doc(db, 'branchAuditLogs', logId),
      buildBranchAuditPayload({
        logId,
        ownerUid: uid,
        actorUid: uid,
        actorName: inv.inviterName || 'Branch Owner',
        action: 'INVITE_REVOKED',
        branchId: inv.branchId || 'all',
        branchLabel: inv.branchLabel || 'Whole Family Tree',
        invitationId: resolvedInvId,
        targetName: inv.inviteeEmail || inv.personName || 'Invited relative',
        previousPermission: safePermissionLevel(inv.permissionLevel),
        newPermission: '',
        summary: `Revoked pending invitation for "${inv.branchLabel || 'Whole Family Tree'}" (${inv.personName || 'relative'}).`,
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `branchAuditLogs/${logId}`);
  }

  if (clearMemberPendingInvite) {
    try {
      await updateDoc(doc(db, 'users', uid, 'familyMembers', inv.memberId), {
        pendingInviteId: '',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking cleanup after invitation revocation
    }
  }

  await recordActivityEventFs(uid, 'FAMILY_INVITATION_REVOKED', `Revoked invitation for ${inv.personName || 'relative'}`, 'branch');
}

export async function getOwnerBranchPermissionsFs(uid: string): Promise<BranchPermissionRecord[]> {
  requireVerifiedCurrentUser();
  const path = 'branchPermissions';
  let docs: BranchPermissionDoc[] = [];
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => d.data() as BranchPermissionDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  return [...docs]
    .sort((a, b) => tsToMs(b.updatedAt) - tsToMs(a.updatedAt))
    .map((p) => ({
      id: p.id,
      numericId: p.numericId,
      ownerUid: p.ownerUid,
      ownerName: p.ownerName,
      granteeUid: p.granteeUid,
      granteeName: p.granteeName,
      branchId: p.branchId,
      branchScope: safeBranchScope(p.branchScope),
      branchRootPersonId: p.branchRootPersonId || 0,
      branchLabel: p.branchLabel,
      permissionLevel: safePermissionLevel(p.permissionLevel),
      status: p.status,
      invitationId: p.invitationId,
      createdAt: tsToIso(p.createdAt),
      updatedAt: tsToIso(p.updatedAt),
      revokedAt: p.revokedAt ? tsToIso(p.revokedAt) : null,
    }));
}

async function computeBranchAccessLists(
  ownerUid: string,
  branchId: string,
  override?: { granteeUid: string; status: 'active' | 'revoked'; permissionLevel: BranchPermissionLevel },
): Promise<{ viewerUids: string[]; contributorUids: string[]; editorUids: string[] }> {
  const q = query(collection(db, 'branchPermissions'), where('ownerUid', '==', ownerUid));
  const snap = await getDocs(q);
  const perms = snap.docs
    .map((d) => d.data() as BranchPermissionDoc)
    .filter((p) => p.branchId === branchId);

  const byGrantee = new Map<string, { status: 'active' | 'revoked'; permissionLevel: BranchPermissionLevel }>();
  for (const p of perms) {
    byGrantee.set(p.granteeUid, {
      status: p.status,
      permissionLevel: safePermissionLevel(p.permissionLevel),
    });
  }
  if (override) {
    byGrantee.set(override.granteeUid, {
      status: override.status,
      permissionLevel: override.permissionLevel,
    });
  }

  const viewerUids: string[] = [];
  const contributorUids: string[] = [];
  const editorUids: string[] = [];

  for (const [granteeUid, entry] of byGrantee.entries()) {
    if (entry.status !== 'active') continue;
    viewerUids.push(granteeUid);
    if (entry.permissionLevel === 'add' || entry.permissionLevel === 'edit') {
      contributorUids.push(granteeUid);
    }
    if (entry.permissionLevel === 'edit') {
      editorUids.push(granteeUid);
    }
  }
  return { viewerUids, contributorUids, editorUids };
}

export async function updateBranchPermissionLevelFs(
  uid: string,
  permissionId: string,
  nextLevel: BranchPermissionLevel,
): Promise<void> {
  requireVerifiedCurrentUser();
  const permRef = doc(db, 'branchPermissions', permissionId);
  const snap = await getDoc(permRef);
  if (!snap.exists()) throw new Error('Permission record not found.');
  const perm = snap.data() as BranchPermissionDoc;
  if (perm.ownerUid !== uid) throw new Error('Only the branch owner can change permissions.');

  const prevLevel = safePermissionLevel(perm.permissionLevel);
  if (perm.status === 'active' && prevLevel === nextLevel) return;

  const branchKey = `${perm.ownerUid}__${perm.branchId}`;
  const lists = await computeBranchAccessLists(uid, perm.branchId, {
    granteeUid: perm.granteeUid,
    status: 'active',
    permissionLevel: nextLevel,
  });

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.update(permRef, {
    permissionLevel: nextLevel,
    status: 'active',
    revokedAt: deleteField(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'sharedBranches', branchKey), {
    viewerUids: lists.viewerUids,
    contributorUids: lists.contributorUids,
    editorUids: lists.editorUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: uid,
      actorUid: uid,
      actorName: perm.ownerName || 'Branch Owner',
      action: 'PERMISSION_CHANGED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      invitationId: perm.invitationId,
      permissionId: perm.id,
      targetUid: perm.granteeUid,
      targetName: perm.granteeName,
      previousPermission: perm.status === 'active' ? prevLevel : '',
      newPermission: nextLevel,
      summary:
        perm.status === 'revoked'
          ? `Restored ${perm.granteeName}'s access to "${perm.branchLabel}" as ${nextLevel}.`
          : `Changed ${perm.granteeName}'s permission on "${perm.branchLabel}" from ${prevLevel} to ${nextLevel}.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `branchPermissions/${permissionId}`);
  }

  await recordActivityEventFs(
    uid,
    'BRANCH_PERMISSION_UPDATED',
    `Updated ${perm.granteeName}'s access on "${perm.branchLabel}" to ${nextLevel}`,
    'branch',
  );
}

export async function revokeBranchPermissionFs(uid: string, permissionId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const permRef = doc(db, 'branchPermissions', permissionId);
  const snap = await getDoc(permRef);
  if (!snap.exists()) throw new Error('Permission record not found.');
  const perm = snap.data() as BranchPermissionDoc;
  if (perm.ownerUid !== uid) throw new Error('Only the branch owner can revoke permissions.');
  if (perm.status === 'revoked') return;

  const prevLevel = safePermissionLevel(perm.permissionLevel);
  const branchKey = `${perm.ownerUid}__${perm.branchId}`;
  const lists = await computeBranchAccessLists(uid, perm.branchId, {
    granteeUid: perm.granteeUid,
    status: 'revoked',
    permissionLevel: prevLevel,
  });

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.update(permRef, {
    status: 'revoked',
    revokedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'sharedBranches', branchKey), {
    viewerUids: lists.viewerUids,
    contributorUids: lists.contributorUids,
    editorUids: lists.editorUids,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: uid,
      actorUid: uid,
      actorName: perm.ownerName || 'Branch Owner',
      action: 'PERMISSION_REVOKED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      invitationId: perm.invitationId,
      permissionId: perm.id,
      targetUid: perm.granteeUid,
      targetName: perm.granteeName,
      previousPermission: prevLevel,
      newPermission: '',
      summary: `Revoked ${perm.granteeName}'s ${prevLevel} access on "${perm.branchLabel}".`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `branchPermissions/${permissionId}`);
  }

  await recordActivityEventFs(
    uid,
    'BRANCH_PERMISSION_REVOKED',
    `Revoked ${perm.granteeName}'s access on "${perm.branchLabel}"`,
    'branch',
  );
}

export async function getBranchAuditLogsFs(uid: string): Promise<BranchAuditLogEntry[]> {
  requireVerifiedCurrentUser();
  const path = 'branchAuditLogs';
  let docs: BranchAuditLogDoc[] = [];
  try {
    const q = query(collection(db, path), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => d.data() as BranchAuditLogDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  return [...docs]
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
    .map((entry) => ({
      id: entry.id,
      numericId: entry.numericId,
      ownerUid: entry.ownerUid,
      actorUid: entry.actorUid,
      actorName: entry.actorName,
      action: entry.action,
      branchId: entry.branchId,
      branchLabel: entry.branchLabel,
      invitationId: entry.invitationId,
      permissionId: entry.permissionId,
      targetUid: entry.targetUid,
      targetName: entry.targetName,
      previousPermission: entry.previousPermission || '',
      newPermission: entry.newPermission || '',
      summary: entry.summary,
      createdAt: tsToIso(entry.createdAt),
    }));
}

export async function getBranchesSharedWithMeFs(uid: string): Promise<SharedBranchSummary[]> {
  requireVerifiedCurrentUser();
  let permDocs: BranchPermissionDoc[] = [];
  try {
    const q = query(collection(db, 'branchPermissions'), where('granteeUid', '==', uid));
    const snap = await getDocs(q);
    permDocs = snap.docs
      .map((d) => d.data() as BranchPermissionDoc)
      .filter((p) => p.status === 'active');
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'branchPermissions');
  }

  const summaries: SharedBranchSummary[] = [];
  for (const perm of permDocs) {
    const branchKey = `${perm.ownerUid}__${perm.branchId}`;
    try {
      const [branchSnap, membersSnap] = await Promise.all([
        getDoc(doc(db, 'sharedBranches', branchKey)),
        getDocs(collection(db, 'sharedBranches', branchKey, 'members')),
      ]);
      if (!branchSnap.exists()) continue;
      const b = branchSnap.data() as SharedBranchDoc;
      if (!(b.viewerUids || []).includes(uid)) continue;

      const members: SharedBranchMemberRecord[] = membersSnap.docs
        .map((d) => d.data() as SharedBranchMemberDoc)
        .sort((a, bMem) => a.firstName.localeCompare(bMem.firstName))
        .map((m) => ({
          id: m.id,
          numericId: m.numericId,
          branchKey: m.branchKey,
          ownerUid: m.ownerUid,
          sourceMemberId: m.sourceMemberId,
          sourceMemberNumericId: m.sourceMemberNumericId,
          linkedUid: m.linkedUid,
          firstName: m.firstName,
          lastName: m.lastName,
          gender: m.gender,
          isLiving: m.isLiving,
          birthDate: m.birthDate || null,
          deathDate: m.deathDate || null,
          relationshipType: m.relationshipType,
          relationshipConfidence: safeConfidence(m.relationshipConfidence),
          anchorPersonNumericId: m.anchorPersonNumericId || 0,
          anchorRelationshipType: m.anchorRelationshipType,
          coAnchorPersonNumericId: m.coAnchorPersonNumericId || 0,
          originPlaceName: m.originPlaceName || '',
          originPlaceCountry: m.originPlaceCountry || '',
          notes: m.notes || '',
          createdByUid: m.createdByUid,
          createdByName: m.createdByName,
          updatedByUid: m.updatedByUid,
          updatedByName: m.updatedByName,
          createdAt: tsToIso(m.createdAt),
          updatedAt: tsToIso(m.updatedAt),
        }));

      summaries.push({
        branchKey,
        ownerUid: perm.ownerUid,
        ownerName: b.ownerName || perm.ownerName,
        branchId: perm.branchId,
        branchScope: safeBranchScope(b.branchScope || perm.branchScope),
        branchRootPersonId: b.branchRootPersonId || perm.branchRootPersonId || 0,
        branchLabel: b.branchLabel || perm.branchLabel,
        myPermission: safePermissionLevel(perm.permissionLevel),
        permissionId: perm.id,
        members,
        updatedAt: tsToIso(b.updatedAt),
      });
    } catch {
      // Skip if access was just revoked mid-fetch
    }
  }

  return summaries.sort((a, b) => a.ownerName.localeCompare(b.ownerName));
}

export async function addMemberToSharedBranchFs(
  uid: string,
  params: {
    branchKey: string;
    permissionId: string;
    firstName: string;
    lastName?: string;
    gender?: string;
    isLiving?: boolean;
    birthDate?: string | null;
    deathDate?: string | null;
    relationshipType: RelationshipType;
    relationshipConfidence?: RelationshipConfidence;
    originPlaceName?: string;
    originPlaceCountry?: string;
    notes?: string;
  },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const firstName = clamp(params.firstName, 80);
  if (!firstName) throw new Error('First name is required.');

  const permSnap = await getDoc(doc(db, 'branchPermissions', params.permissionId));
  if (!permSnap.exists()) throw new Error('Branch permission record not found.');
  const perm = permSnap.data() as BranchPermissionDoc;
  if (perm.granteeUid !== uid || perm.status !== 'active') {
    throw new Error('Your permission on this branch is not active.');
  }
  if (perm.permissionLevel !== 'add' && perm.permissionLevel !== 'edit') {
    throw new Error('You currently have View-only access on this branch.');
  }

  const userSnap = await getDoc(doc(db, 'users', uid));
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const actorName = clamp(
    userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Relative',
    120,
  ) || 'Relative';

  const isLiving = params.isLiving !== false;
  const rawLastName = clamp(params.lastName, 80);
  const safeLast = isLiving ? (rawLastName ? `${rawLastName.charAt(0)}.` : '') : rawLastName;
  const memberId = generateSafeId('bm');
  const logId = generateSafeId('blog');
  const relType = safeRelationship(params.relationshipType);
  const confidence = safeConfidence(params.relationshipConfidence);

  const memberPayload: Record<string, unknown> = {
    id: memberId,
    numericId: toNumericId(memberId),
    branchKey: params.branchKey,
    ownerUid: perm.ownerUid,
    sourceMemberId: '',
    sourceMemberNumericId: 0,
    linkedUid: '',
    firstName,
    lastName: safeLast,
    gender: safeGender(params.gender),
    isLiving,
    relationshipType: relType,
    relationshipConfidence: confidence,
    anchorPersonNumericId: 0,
    anchorRelationshipType: relType,
    coAnchorPersonNumericId: 0,
    originPlaceName: !isLiving ? clamp(params.originPlaceName, 120) : '',
    originPlaceCountry: !isLiving ? clamp(params.originPlaceCountry, 100) : '',
    notes: !isLiving ? clamp(params.notes, 600) : '',
    createdByUid: uid,
    createdByName: actorName,
    updatedByUid: uid,
    updatedByName: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (!isLiving && params.birthDate) memberPayload.birthDate = clamp(params.birthDate, 32);
  if (!isLiving && params.deathDate) memberPayload.deathDate = clamp(params.deathDate, 32);

  const batch = writeBatch(db);
  batch.set(doc(db, 'sharedBranches', params.branchKey, 'members', memberId), memberPayload);
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: perm.ownerUid,
      actorUid: uid,
      actorName,
      action: 'BRANCH_MEMBER_ADDED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      permissionId: perm.id,
      targetUid: uid,
      targetName: `${firstName} ${safeLast}`.trim(),
      previousPermission: perm.permissionLevel,
      newPermission: perm.permissionLevel,
      summary: `${actorName} added ${firstName} ${safeLast}`.trim() + ` (${relType}) to "${perm.branchLabel}".`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sharedBranches/${params.branchKey}/members/${memberId}`);
  }
}

export async function updateMemberInSharedBranchFs(
  uid: string,
  params: {
    branchKey: string;
    permissionId: string;
    memberId: string;
    firstName?: string;
    lastName?: string;
    gender?: string;
    relationshipType?: RelationshipType;
    relationshipConfidence?: RelationshipConfidence;
    originPlaceName?: string;
    originPlaceCountry?: string;
    notes?: string;
  },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const [permSnap, memberSnap, userSnap] = await Promise.all([
    getDoc(doc(db, 'branchPermissions', params.permissionId)),
    getDoc(doc(db, 'sharedBranches', params.branchKey, 'members', params.memberId)),
    getDoc(doc(db, 'users', uid)),
  ]);
  if (!permSnap.exists()) throw new Error('Branch permission record not found.');
  const perm = permSnap.data() as BranchPermissionDoc;
  if (perm.granteeUid !== uid || perm.status !== 'active' || perm.permissionLevel !== 'edit') {
    throw new Error('Edit permission is required to modify members in this branch.');
  }
  if (!memberSnap.exists()) throw new Error('Branch member not found.');
  const existing = memberSnap.data() as SharedBranchMemberDoc;
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const actorName = clamp(
    userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Relative',
    120,
  ) || 'Relative';

  const isClaimedAccount = Boolean(existing.linkedUid);
  const relType = params.relationshipType ? safeRelationship(params.relationshipType) : existing.relationshipType;
  const confidence = params.relationshipConfidence
    ? safeConfidence(params.relationshipConfidence)
    : safeConfidence(existing.relationshipConfidence);

  const updateFields: Record<string, unknown> = {
    relationshipType: relType,
    relationshipConfidence: confidence,
    updatedByUid: uid,
    updatedByName: actorName,
    updatedAt: serverTimestamp(),
  };

  if (!isClaimedAccount) {
    if (params.firstName !== undefined) {
      const fn = clamp(params.firstName, 80);
      if (!fn) throw new Error('First name is required.');
      updateFields.firstName = fn;
    }
    if (params.lastName !== undefined) {
      const ln = clamp(params.lastName, 80);
      updateFields.lastName = existing.isLiving ? (ln ? `${ln.charAt(0)}.` : '') : ln;
    }
    if (params.gender !== undefined) updateFields.gender = safeGender(params.gender);
    if (!existing.isLiving) {
      if (params.originPlaceName !== undefined) updateFields.originPlaceName = clamp(params.originPlaceName, 120);
      if (params.originPlaceCountry !== undefined) updateFields.originPlaceCountry = clamp(params.originPlaceCountry, 100);
      if (params.notes !== undefined) updateFields.notes = clamp(params.notes, 600);
    }
  } else if (params.notes !== undefined) {
    updateFields.notes = clamp(params.notes, 600);
  }

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.update(doc(db, 'sharedBranches', params.branchKey, 'members', params.memberId), updateFields);
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: perm.ownerUid,
      actorUid: uid,
      actorName,
      action: 'BRANCH_MEMBER_EDITED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      permissionId: perm.id,
      targetUid: uid,
      targetName: `${(updateFields.firstName as string) || existing.firstName} ${(updateFields.lastName as string) ?? existing.lastName}`.trim(),
      previousPermission: perm.permissionLevel,
      newPermission: perm.permissionLevel,
      summary: `${actorName} updated ${existing.firstName} in "${perm.branchLabel}".`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedBranches/${params.branchKey}/members/${params.memberId}`);
  }
}

export async function getFamilyInvitationNotificationStateFs(
  uid: string,
): Promise<{ pendingCount: number; groupsPendingCount: number; hasUnreadActivity: boolean; alertsEnabled: boolean }> {
  const fbUser = auth.currentUser;
  const userPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
  if (!userSnap.exists()) {
    return { pendingCount: 0, groupsPendingCount: 0, hasUnreadActivity: false, alertsEnabled: true };
  }
  const userDoc = userSnap.data() as UserAccountDoc;
  const readMs = tsToMs(userDoc.activityReadAt);
  const now = Date.now();

  let sentInvites: FamilyInvitationDoc[] = [];
  try {
    const q = query(collection(db, 'familyInvitations'), where('inviterUid', '==', uid));
    const snap = await getDocs(q);
    sentInvites = snap.docs.map((d) => d.data() as FamilyInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyInvitations');
  }

  let receivedPending: FamilyInvitationDoc[] = [];
  if (fbUser && fbUser.emailVerified && fbUser.email) {
    receivedPending = await listReceivedPendingInvitations(fbUser.email, uid);
  }

  let incomingGroupInvites: FamilyGroupInvitationDoc[] = [];
  try {
    const gq = query(collection(db, 'familyGroupInvitations'), where('inviteeUid', '==', uid));
    const gSnap = await getDocs(gq);
    incomingGroupInvites = gSnap.docs.map((d) => d.data() as FamilyGroupInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroupInvitations');
  }

  const pendingGroupInvites = incomingGroupInvites.filter(
    (inv) => inv.status === 'pending' && tsToMs(inv.expiresAt) > now,
  );
  const groupsPendingCount = pendingGroupInvites.length;
  const hasUnreadGroupInvites = pendingGroupInvites.some(
    (inv) => tsToMs(inv.invitedAt || inv.createdAt) > readMs,
  );

  const sentPendingCount = sentInvites.filter(
    (inv) => inv.status === 'pending' && tsToMs(inv.expiresAt) > now,
  ).length;
  const pendingCount = sentPendingCount + receivedPending.length;

  const hasUnreadClaimed = sentInvites.some(
    (inv) =>
      (inv.status === 'accepted' && inv.acceptedAt && tsToMs(inv.acceptedAt) > readMs) ||
      (inv.status === 'declined' && inv.declinedAt && tsToMs(inv.declinedAt) > readMs),
  );
  const hasUnreadReceived = receivedPending.some((inv) => tsToMs(inv.createdAt) > readMs);

  return {
    pendingCount,
    groupsPendingCount,
    hasUnreadActivity: hasUnreadClaimed || hasUnreadReceived || hasUnreadGroupInvites,
    alertsEnabled: Boolean(userDoc.alertsEnabled),
  };
}

export async function markFamilyInvitationActivityReadFs(uid: string): Promise<void> {
  if (!auth.currentUser?.emailVerified) return;
  await updateUserAccountFieldsFs(uid, {
    activityReadAt: serverTimestamp(),
  });
}

export async function setFamilyInvitationAlertsEnabledFs(uid: string, enabled: boolean): Promise<void> {
  requireVerifiedCurrentUser();
  await updateUserAccountFieldsFs(uid, {
    alertsEnabled: Boolean(enabled),
  });
}

export async function getUserFamilyGroupsFs(uid: string): Promise<FamilyGroup[]> {
  requireVerifiedCurrentUser();
  let groupDocs: FamilyGroupDoc[] = [];
  try {
    const q = query(collection(db, 'familyGroups'), where('memberUids', 'array-contains', uid));
    const snap = await getDocs(q);
    groupDocs = snap.docs.map((d) => d.data() as FamilyGroupDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroups');
  }

  let sentInvites: FamilyGroupInvitationDoc[] = [];
  try {
    const invQ = query(collection(db, 'familyGroupInvitations'), where('inviterUid', '==', uid));
    const invSnap = await getDocs(invQ);
    sentInvites = invSnap.docs.map((d) => d.data() as FamilyGroupInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroupInvitations');
  }

  const now = Date.now();
  const sortedGroups = [...groupDocs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

  return Promise.all(
    sortedGroups.map(async (group) => {
      const isOwner = group.organizerUid === uid;
      let memberDocs: FamilyGroupMemberDoc[] = [];
      try {
        const memSnap = await getDocs(collection(db, 'familyGroups', group.id, 'members'));
        memberDocs = memSnap.docs.map((d) => d.data() as FamilyGroupMemberDoc);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `familyGroups/${group.id}/members`);
      }

      const acceptedMembers: FamilyGroupMember[] = [...memberDocs]
        .sort((a, b) => {
          if (a.isOrganizer !== b.isOrganizer) return a.isOrganizer ? -1 : 1;
          return tsToMs(a.joinedAt) - tsToMs(b.joinedAt);
        })
        .map((m) => ({
          userId: m.numericId,
          userUid: m.uid,
          name: m.name || (m.isOrganizer ? 'Group organiser' : 'Family member'),
          personId: m.isOrganizer ? null : m.personNumericId || null,
          relationshipType: m.isOrganizer ? 'self' : m.relationshipType || 'relative',
          joinedAt: tsToIso(m.joinedAt),
          status: 'accepted',
          isOrganizer: Boolean(m.isOrganizer),
          isCurrentUser: m.uid === uid,
        }));

      const acceptedUids = new Set(acceptedMembers.map((m) => m.userUid));
      const pendingInvites: FamilyGroupMember[] = isOwner
        ? sentInvites
            .filter(
              (inv) =>
                inv.groupId === group.id &&
                inv.status === 'pending' &&
                tsToMs(inv.expiresAt) > now &&
                !acceptedUids.has(inv.inviteeUid),
            )
            .sort((a, b) => tsToMs(b.invitedAt || b.createdAt) - tsToMs(a.invitedAt || a.createdAt))
            .map((inv) => ({
              userId: toNumericId(inv.inviteeUid),
              userUid: inv.inviteeUid,
              name: inv.inviteeName || 'Family member',
              personId: inv.personNumericId,
              relationshipType: inv.relationshipType,
              joinedAt: tsToIso(inv.invitedAt || inv.createdAt),
              status: 'pending',
              isOrganizer: false,
              isCurrentUser: false,
            }))
        : [];

      return {
        id: group.numericId,
        groupId: group.id,
        name: group.name,
        description: group.description || null,
        createdAt: tsToIso(group.createdAt),
        isOwner,
        members: [...acceptedMembers, ...pendingInvites],
      };
    }),
  );
}

export async function createUserFamilyGroupFs(
  uid: string,
  input: { name: string; description?: string | null; personIds: number[]; inviteConfirmed: boolean },
): Promise<{ id: number; groupId: string }> {
  requireVerifiedCurrentUser();
  if (input.inviteConfirmed !== true) {
    throw new Error('Confirm that the selected account holders should be invited to this group.');
  }
  const name = clamp(input.name, 100);
  if (!name) throw new Error('Enter a group name up to 100 characters.');
  const rawDescription = (input.description || '').trim();
  if (rawDescription.length > 1000) {
    throw new Error('Group description must be 1,000 characters or fewer.');
  }
  const description = clamp(rawDescription, 1000);

  const uniquePersonIds = Array.from(new Set(input.personIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniquePersonIds.length === 0) {
    throw new Error('Choose at least one family member to invite.');
  }
  if (uniquePersonIds.length > 49) {
    throw new Error('A family group can include up to 50 members.');
  }

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  if (!userSnap.exists()) throw new Error('Account profile not found.');
  const userDoc = userSnap.data() as UserAccountDoc;
  const organizerName =
    clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`.trim(), 120) || 'Group organiser';

  const memberDocs = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const memberByPersonId = new Map(memberDocs.map((m) => [m.numericId, m]));
  const selectedDocs: FamilyMemberDoc[] = [];
  const seenLinkedUids = new Set<string>();

  for (const personId of uniquePersonIds) {
    const member = memberByPersonId.get(personId);
    if (!member) {
      throw new Error('Groups can invite only people already connected to your family.');
    }
    if (!member.linkedUid || member.linkedUid === uid) {
      throw new Error(
        'Every group participant needs a GeoSmart account. Invite relatives to GeoSmart first, then add them to a group.',
      );
    }
    if (!seenLinkedUids.has(member.linkedUid)) {
      seenLinkedUids.add(member.linkedUid);
      selectedDocs.push(member);
    }
  }

  const groupId = generateSafeId('grp');
  const groupNumericId = toNumericId(groupId);
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  const batch = writeBatch(db);

  batch.set(doc(db, 'familyGroups', groupId), {
    id: groupId,
    numericId: groupNumericId,
    name,
    description,
    organizerUid: uid,
    organizerName,
    memberUids: [uid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'familyGroups', groupId, 'members', uid), {
    uid,
    numericId: userDoc.numericId,
    groupId,
    name: organizerName,
    personNumericId: 0,
    relationshipType: 'self',
    isOrganizer: true,
    joinedAt: serverTimestamp(),
  });

  for (const member of selectedDocs) {
    const inviteId = `${groupId}__${member.linkedUid}`;
    const inviteeName =
      clamp(`${member.firstName} ${member.lastName}`.trim(), 120) || 'Family member';
    batch.set(doc(db, 'familyGroupInvitations', inviteId), {
      id: inviteId,
      numericId: toNumericId(inviteId),
      groupId,
      groupName: name,
      groupDescription: description,
      inviterUid: uid,
      inviterName: organizerName,
      inviteeUid: member.linkedUid,
      inviteeName,
      personNumericId: member.numericId,
      relationshipType: member.relationshipType,
      status: 'pending',
      expiresAt,
      invitedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `familyGroups/${groupId}`);
  }

  void recordActiveFamilyThisWeekFs(uid);
  await recordActivityEventFs(uid, 'FAMILY_GROUP_CREATED', `Created family group: ${name}`, 'family_group');
  return { id: groupNumericId, groupId };
}

export async function updateUserFamilyGroupFs(
  uid: string,
  groupId: string,
  input: { name: string; description?: string | null },
): Promise<{ success: boolean; name: string }> {
  requireVerifiedCurrentUser();
  const name = clamp(input.name, 100);
  if (!name) throw new Error('Enter a group name up to 100 characters.');
  const rawDescription = (input.description || '').trim();
  if (rawDescription.length > 1000) {
    throw new Error('Group description must be 1,000 characters or fewer.');
  }
  const description = clamp(rawDescription, 1000);

  const path = `familyGroups/${groupId}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'familyGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) throw new Error('Family group not found.');
  const group = snap.data() as FamilyGroupDoc;
  if (group.organizerUid !== uid) {
    throw new Error('Only the group organiser can rename this group.');
  }

  try {
    await updateDoc(doc(db, 'familyGroups', groupId), {
      name,
      description,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await recordActivityEventFs(uid, 'FAMILY_GROUP_UPDATED', `Updated family group: ${name}`, 'family_group');
  return { success: true, name };
}

export async function deleteUserFamilyGroupFs(uid: string, groupId: string): Promise<{ success: boolean }> {
  requireVerifiedCurrentUser();
  const path = `familyGroups/${groupId}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'familyGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) throw new Error('Group not found.');
  const group = snap.data() as FamilyGroupDoc;
  if (group.organizerUid !== uid) {
    throw new Error('Group not found or permission denied.');
  }

  const refsToDelete: Array<ReturnType<typeof doc>> = [];

  try {
    const postsSnap = await getDocs(collection(db, 'familyGroups', groupId, 'posts'));
    for (const postDoc of postsSnap.docs) {
      const commentsSnap = await getDocs(
        collection(db, 'familyGroups', groupId, 'posts', postDoc.id, 'comments'),
      );
      for (const commentDoc of commentsSnap.docs) {
        refsToDelete.push(commentDoc.ref);
      }
      refsToDelete.push(postDoc.ref);
    }

    const membersSnap = await getDocs(collection(db, 'familyGroups', groupId, 'members'));
    for (const memDoc of membersSnap.docs) {
      refsToDelete.push(memDoc.ref);
    }

    const invSnap = await getDocs(
      query(collection(db, 'familyGroupInvitations'), where('inviterUid', '==', uid)),
    );
    for (const invDoc of invSnap.docs) {
      const data = invDoc.data() as FamilyGroupInvitationDoc;
      if (data.groupId === groupId) refsToDelete.push(invDoc.ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  for (let i = 0; i < refsToDelete.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refsToDelete.slice(i, i + 400)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  try {
    await deleteDoc(doc(db, 'familyGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await recordActivityEventFs(uid, 'FAMILY_GROUP_DELETED', `Deleted family group: ${group.name}`, 'family_group');
  return { success: true };
}

export async function inviteToFamilyGroupFs(
  uid: string,
  groupId: string,
  personId: number,
): Promise<{ success: boolean }> {
  requireVerifiedCurrentUser();
  const groupPath = `familyGroups/${groupId}`;
  let groupSnap;
  try {
    groupSnap = await getDoc(doc(db, 'familyGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, groupPath);
  }
  if (!groupSnap.exists()) throw new Error('Family group not found.');
  const group = groupSnap.data() as FamilyGroupDoc;
  if (group.organizerUid !== uid) {
    throw new Error('Only the group organiser can invite members.');
  }
  if (group.memberUids.length >= 50) {
    throw new Error('This group has reached the maximum of 50 members.');
  }

  const memberDocs = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const person = memberDocs.find((m) => m.numericId === personId);
  if (!person || !person.linkedUid || person.linkedUid === uid) {
    throw new Error('Choose a connected relative with a GeoSmart account.');
  }
  if (group.memberUids.includes(person.linkedUid)) {
    throw new Error('This person is already a member of the group.');
  }

  let sentInvites: FamilyGroupInvitationDoc[] = [];
  try {
    const invSnap = await getDocs(
      query(collection(db, 'familyGroupInvitations'), where('inviterUid', '==', uid)),
    );
    sentInvites = invSnap.docs.map((d) => d.data() as FamilyGroupInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroupInvitations');
  }

  const inviteId = `${groupId}__${person.linkedUid}`;
  const existingInvite = sentInvites.find((inv) => inv.id === inviteId);
  if (existingInvite?.status === 'accepted') {
    throw new Error('This person is already a member of the group.');
  }
  if (existingInvite?.status === 'pending' && tsToMs(existingInvite.expiresAt) > Date.now()) {
    throw new Error('An invitation is already pending for this person.');
  }

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const inviterName =
    clamp(userDoc?.displayName || group.organizerName || 'Group organiser', 120) || 'Group organiser';
  const inviteeName = clamp(`${person.firstName} ${person.lastName}`.trim(), 120) || 'Family member';
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));

  try {
    if (existingInvite) {
      await updateDoc(doc(db, 'familyGroupInvitations', inviteId), {
        groupName: clamp(group.name, 100),
        groupDescription: clamp(group.description, 1000),
        inviterName,
        inviteeName,
        personNumericId: person.numericId,
        relationshipType: person.relationshipType,
        status: 'pending',
        expiresAt,
        invitedAt: serverTimestamp(),
        acceptedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'familyGroupInvitations', inviteId), {
        id: inviteId,
        numericId: toNumericId(inviteId),
        groupId,
        groupName: clamp(group.name, 100),
        groupDescription: clamp(group.description, 1000),
        inviterUid: uid,
        inviterName,
        inviteeUid: person.linkedUid,
        inviteeName,
        personNumericId: person.numericId,
        relationshipType: person.relationshipType,
        status: 'pending',
        expiresAt,
        invitedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `familyGroupInvitations/${inviteId}`);
  }

  await recordActivityEventFs(uid, 'FAMILY_GROUP_INVITATION_SENT', `Invited a relative to ${group.name}`, 'family_group');
  return { success: true };
}

export async function getIncomingFamilyGroupInvitationsFs(
  uid: string,
): Promise<FamilyGroupInvitationSummary[]> {
  requireVerifiedCurrentUser();
  let docs: FamilyGroupInvitationDoc[] = [];
  try {
    const q = query(collection(db, 'familyGroupInvitations'), where('inviteeUid', '==', uid));
    const snap = await getDocs(q);
    docs = snap.docs.map((d) => d.data() as FamilyGroupInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroupInvitations');
  }

  const now = Date.now();
  return docs
    .filter((inv) => inv.status === 'pending' && tsToMs(inv.expiresAt) > now)
    .sort((a, b) => tsToMs(b.invitedAt || b.createdAt) - tsToMs(a.invitedAt || a.createdAt))
    .map((inv) => ({
      id: inv.numericId,
      invitationId: inv.id,
      groupId: inv.groupId,
      groupNumericId: toNumericId(inv.groupId),
      groupName: inv.groupName,
      groupDescription: inv.groupDescription || null,
      inviterUserId: toNumericId(inv.inviterUid),
      inviterName: inv.inviterName || 'A family member',
      createdAt: tsToIso(inv.invitedAt || inv.createdAt),
      expiresAt: tsToIso(inv.expiresAt),
    }));
}

export async function respondToFamilyGroupInvitationFs(
  uid: string,
  invitationId: string,
  accept: boolean,
): Promise<{ success: boolean; accepted: boolean }> {
  requireVerifiedCurrentUser();
  const invPath = `familyGroupInvitations/${invitationId}`;
  let invSnap;
  try {
    invSnap = await getDoc(doc(db, 'familyGroupInvitations', invitationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, invPath);
  }
  if (!invSnap.exists()) throw new Error('Invitation is no longer available.');
  const inv = invSnap.data() as FamilyGroupInvitationDoc;
  if (inv.inviteeUid !== uid || inv.status !== 'pending' || tsToMs(inv.expiresAt) <= Date.now()) {
    throw new Error('Invitation is no longer available.');
  }

  if (!accept) {
    try {
      await updateDoc(doc(db, 'familyGroupInvitations', invitationId), {
        status: 'declined',
        acceptedAt: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, invPath);
    }
    await recordActivityEventFs(uid, 'FAMILY_GROUP_INVITATION_DECLINED', 'Declined a family group invitation', 'family_group');
    return { success: true, accepted: false };
  }

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const memberName =
    clamp(
      userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`.trim() || inv.inviteeName,
      120,
    ) || 'Family member';

  const batch = writeBatch(db);
  batch.update(doc(db, 'familyGroupInvitations', invitationId), {
    status: 'accepted',
    acceptedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'familyGroups', inv.groupId), {
    memberUids: arrayUnion(uid),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'familyGroups', inv.groupId, 'members', uid), {
    uid,
    numericId: userDoc?.numericId || toNumericId(uid),
    groupId: inv.groupId,
    name: memberName,
    personNumericId: inv.personNumericId,
    relationshipType: inv.relationshipType,
    isOrganizer: false,
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, invPath);
  }

  await recordActivityEventFs(uid, 'FAMILY_GROUP_INVITATION_ACCEPTED', 'Joined a family group', 'family_group');
  return { success: true, accepted: true };
}

export async function removeFamilyGroupMemberFs(
  actorUid: string,
  groupId: string,
  targetUid: string,
): Promise<{ success: boolean; groupName: string }> {
  requireVerifiedCurrentUser();
  const groupPath = `familyGroups/${groupId}`;
  let groupSnap;
  try {
    groupSnap = await getDoc(doc(db, 'familyGroups', groupId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, groupPath);
  }
  if (!groupSnap.exists()) throw new Error('Family group not found.');
  const group = groupSnap.data() as FamilyGroupDoc;

  if (targetUid === group.organizerUid) {
    throw new Error('The organiser cannot leave this group. Delete the group if you no longer want to run it.');
  }
  const isOrganizer = actorUid === group.organizerUid;
  if (!isOrganizer && actorUid !== targetUid) {
    throw new Error('Only the organiser can remove another member.');
  }

  const inviteId = `${groupId}__${targetUid}`;
  const invRef = doc(db, 'familyGroupInvitations', inviteId);
  let invSnap;
  try {
    invSnap = await getDoc(invRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `familyGroupInvitations/${inviteId}`);
  }
  if (!invSnap.exists()) {
    throw new Error('This person is not an active group member or invitee.');
  }
  const inv = invSnap.data() as FamilyGroupInvitationDoc;
  if (inv.status !== 'pending' && inv.status !== 'accepted') {
    throw new Error('This person is not an active group member or invitee.');
  }

  const batch = writeBatch(db);
  batch.update(invRef, {
    status: 'revoked',
    acceptedAt: deleteField(),
    updatedAt: serverTimestamp(),
  });

  if (group.memberUids.includes(targetUid) || inv.status === 'accepted') {
    batch.update(doc(db, 'familyGroups', groupId), {
      memberUids: arrayRemove(targetUid),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'familyGroups', groupId, 'members', targetUid));
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, groupPath);
  }

  await recordActivityEventFs(
    actorUid,
    isOrganizer ? 'FAMILY_GROUP_MEMBER_REMOVED' : 'FAMILY_GROUP_MEMBER_LEFT',
    isOrganizer ? 'Removed a member from a family group' : 'Left a family group',
    'family_group',
  );
  return { success: true, groupName: group.name };
}

export async function getFamilyGroupPostsFs(uid: string, groupId: string): Promise<FamilyGroupPost[]> {
  requireVerifiedCurrentUser();
  if (!uid) throw new Error('Sign in required.');
  const postsPath = `familyGroups/${groupId}/posts`;
  let postDocs: FamilyGroupPostDoc[] = [];
  try {
    const snap = await getDocs(collection(db, 'familyGroups', groupId, 'posts'));
    postDocs = snap.docs.map((d) => d.data() as FamilyGroupPostDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, postsPath);
  }

  const sortedPosts = [...postDocs].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

  return Promise.all(
    sortedPosts.map(async (post) => {
      let commentDocs: FamilyGroupCommentDoc[] = [];
      const commentsPath = `familyGroups/${groupId}/posts/${post.id}/comments`;
      try {
        const cSnap = await getDocs(
          collection(db, 'familyGroups', groupId, 'posts', post.id, 'comments'),
        );
        commentDocs = cSnap.docs.map((d) => d.data() as FamilyGroupCommentDoc);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, commentsPath);
      }

      const comments: FamilyGroupComment[] = [...commentDocs]
        .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt))
        .map((c) => ({
          id: c.numericId,
          commentId: c.id,
          body: c.body,
          authorUserId: toNumericId(c.authorUid),
          authorName: c.authorName || 'Group member',
          createdAt: tsToIso(c.createdAt),
        }));

      return {
        id: post.numericId,
        postId: post.id,
        body: post.body,
        authorUserId: toNumericId(post.authorUid),
        authorName: post.authorName || 'Group member',
        createdAt: tsToIso(post.createdAt),
        comments,
      };
    }),
  );
}

export async function createFamilyGroupPostFs(
  uid: string,
  groupId: string,
  body: string,
): Promise<{ id: number; postId: string }> {
  requireVerifiedCurrentUser();
  const content = body.trim();
  if (!content || content.length > 5000) {
    throw new Error('Write a post up to 5,000 characters.');
  }

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const authorName =
    clamp(userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`.trim(), 120) ||
    'Group member';

  const postId = generateSafeId('pst');
  const numericId = toNumericId(postId);
  const path = `familyGroups/${groupId}/posts/${postId}`;

  try {
    await setDoc(doc(db, 'familyGroups', groupId, 'posts', postId), {
      id: postId,
      numericId,
      groupId,
      authorUid: uid,
      authorName,
      body: content,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void recordActiveFamilyThisWeekFs(uid);
  await recordActivityEventFs(uid, 'FAMILY_GROUP_POST_CREATED', 'Posted in a family group', 'family_group_post');
  return { id: numericId, postId };
}

export async function createFamilyGroupCommentFs(
  uid: string,
  groupId: string,
  postId: string,
  body: string,
): Promise<{ id: number; commentId: string }> {
  requireVerifiedCurrentUser();
  const content = body.trim();
  if (!content || content.length > 2000) {
    throw new Error('Write a reply up to 2,000 characters.');
  }

  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const authorName =
    clamp(userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}`.trim(), 120) ||
    'Group member';

  const commentId = generateSafeId('cmt');
  const numericId = toNumericId(commentId);
  const path = `familyGroups/${groupId}/posts/${postId}/comments/${commentId}`;

  try {
    await setDoc(doc(db, 'familyGroups', groupId, 'posts', postId, 'comments', commentId), {
      id: commentId,
      numericId,
      groupId,
      postId,
      authorUid: uid,
      authorName,
      body: content,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await recordActivityEventFs(uid, 'FAMILY_GROUP_COMMENT_CREATED', 'Replied to a family group post', 'family_group_post');
  return { id: numericId, commentId };
}

async function getStoryOwnerDisplayNameFs(uid: string): Promise<string> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      const u = snap.data() as UserAccountDoc;
      const name = clamp(
        u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'GeoSmart member',
        120,
      );
      if (name) return name;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  return 'GeoSmart member';
}

async function getConnectedFamilyUidsFs(uid: string): Promise<string[]> {
  const members = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
  const unique = new Set<string>([uid]);
  for (const m of members) {
    const linked = (m.linkedUid || '').trim();
    if (linked && /^[a-zA-Z0-9_-]{1,128}$/.test(linked)) {
      unique.add(linked);
    }
    if (unique.size >= 50) break;
  }
  return Array.from(unique);
}

function deriveItemKind(
  itemKind: StoryItemKind | undefined,
  mediaType: StoryMediaType,
): StoryItemKind {
  if (
    itemKind === 'story' ||
    itemKind === 'photo' ||
    itemKind === 'voice_note' ||
    itemKind === 'video'
  ) {
    return itemKind;
  }
  if (mediaType === 'photo') return 'photo';
  if (mediaType === 'text') return 'story';
  if (mediaType === 'audio') return 'voice_note';
  return 'video';
}

function formatConsentMethodLabel(method: ElderConsentMethod): string {
  switch (method) {
    case 'verbal_phone_video':
      return 'Verbal consent (phone or video)';
    case 'written_note':
      return 'Written permission note';
    default:
      return 'Verbal consent (in person)';
  }
}

function formatElderConsentSummary(
  elderName: string,
  method: ElderConsentMethod,
  consentedAtIso: string,
): string {
  const shortDate = consentedAtIso.slice(0, 10);
  return clamp(`${formatConsentMethodLabel(method)} from ${elderName} on ${shortDate}`, 280);
}

function mapConsentRecordDoc(d: ConsentRecordDoc): ConsentRecord {
  return {
    id: d.id,
    numericId: d.numericId,
    ownerUid: d.ownerUid,
    subjectName: d.subjectName,
    personNumericId: typeof d.personNumericId === 'number' ? d.personNumericId : 0,
    scope: 'elder_story_dictation',
    purpose: d.purpose,
    method: d.method,
    storyId: d.storyId,
    status: d.status === 'revoked' ? 'revoked' : 'active',
    note: d.note || '',
    consentedAtIso: d.consentedAtIso || '',
    revokedAtIso: d.revokedAtIso || '',
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export async function listConsentRecordsFs(uid: string): Promise<ConsentRecord[]> {
  const docs = await listOwnerSubcollection<ConsentRecordDoc>(uid, 'consentRecords');
  return docs
    .map(mapConsentRecordDoc)
    .sort((a, b) => Date.parse(b.consentedAtIso || b.createdAt) - Date.parse(a.consentedAtIso || a.createdAt));
}

export async function listSkippedPromptIdsFs(uid: string): Promise<string[]> {
  const docs = await listOwnerSubcollection<PromptSkipDoc>(uid, 'promptSkips');
  return docs.map((d) => d.id).filter(Boolean);
}

export async function skipFamilyPromptFs(uid: string, promptId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(promptId, 80);
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    throw new Error('Invalid prompt id.');
  }
  const ref = doc(db, 'users', uid, 'promptSkips', cleanId);
  try {
    await setDoc(ref, {
      id: cleanId,
      ownerUid: uid,
      skippedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/promptSkips/${cleanId}`);
  }
}

export async function unskipFamilyPromptFs(uid: string, promptId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(promptId, 80);
  if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    throw new Error('Invalid prompt id.');
  }
  const ref = doc(db, 'users', uid, 'promptSkips', cleanId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/promptSkips/${cleanId}`);
  }
}

export async function revokeConsentRecordFs(uid: string, consentId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanConsentId = clamp(consentId, 128);
  if (!isValidSafeDocId(cleanConsentId)) {
    throw new Error('Invalid consent record id.');
  }
  const consentRef = doc(db, 'users', uid, 'consentRecords', cleanConsentId);
  let consentDoc: ConsentRecordDoc | null = null;
  try {
    const snap = await getDoc(consentRef);
    if (!snap.exists()) {
      throw new Error('Consent record not found.');
    }
    consentDoc = snap.data() as ConsentRecordDoc;
  } catch (error) {
    if (error instanceof Error && error.message === 'Consent record not found.') throw error;
    handleFirestoreError(error, OperationType.GET, `users/${uid}/consentRecords/${cleanConsentId}`);
  }
  if (!consentDoc || consentDoc.status === 'revoked') {
    return;
  }

  const storyRef = doc(db, 'users', uid, 'stories', consentDoc.storyId);
  const sharedRef = doc(db, 'sharedFamilyStories', consentDoc.storyId);
  const [storySnap, sharedSnap] = await Promise.all([
    getDoc(storyRef).catch(() => null),
    getDoc(sharedRef).catch(() => null),
  ]);

  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(consentRef, {
    status: 'revoked',
    revokedAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });

  let downgradedStory = false;
  if (storySnap && storySnap.exists()) {
    const sData = storySnap.data() as StoryDoc;
    if (sData.visibility === 'family') {
      batch.update(storyRef, { visibility: 'private' });
      downgradedStory = true;
    }
  }
  if (sharedSnap && sharedSnap.exists()) {
    batch.delete(sharedRef);
    downgradedStory = true;
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/consentRecords/${cleanConsentId}`);
  }

  await recordActivityEventFs(
    uid,
    'ELDER_CONSENT_REVOKED',
    downgradedStory
      ? `Revoked elder dictation permission from ${consentDoc.subjectName} and returned the story to private`
      : `Revoked elder dictation permission recorded for ${consentDoc.subjectName}`,
    'consent_record',
    {
      scope: 'elder_dictation',
      previous: 'active',
      selected: 'revoked',
    },
  );
}

export async function createFamilyStoryFs(
  uid: string,
  input: {
    title: string;
    description?: string | null;
    storagePath?: string | null;
    contentType: string;
    mediaType: StoryMediaType;
    itemKind?: StoryItemKind;
    fileSize: number;
    personNumericId?: number;
    personName?: string | null;
    language?: string | null;
    visibility?: 'private' | 'family';
    promptId?: string | null;
    promptQuestion?: string | null;
    narratorMode?: StoryNarratorMode;
    narratorName?: string | null;
    dictatedByPersonNumericId?: number;
    elderConsentMethod?: ElderConsentMethod;
    elderConsentNote?: string | null;
  },
): Promise<{ id: number; storyId: string; consentId?: string }> {
  requireVerifiedCurrentUser();
  const storyId = generateSafeId('sty');
  const numericId = toNumericId(storyId);
  const ownerName = await getStoryOwnerDisplayNameFs(uid);
  const cleanTitle = clamp(input.title, 120);
  const cleanDescription = clamp(input.description, 5000);
  const cleanMediaType: StoryMediaType = input.mediaType;
  const cleanItemKind = deriveItemKind(input.itemKind, cleanMediaType);
  const cleanVisibility: 'private' | 'family' = input.visibility === 'family' ? 'family' : 'private';
  const cleanContentType =
    cleanMediaType === 'text'
      ? 'text/plain'
      : clamp(input.contentType, 80) ||
        (cleanMediaType === 'photo'
          ? 'image/jpeg'
          : cleanMediaType === 'audio'
            ? 'audio/mp4'
            : 'video/mp4');
  const cleanStoragePath = cleanMediaType === 'text' ? '' : (input.storagePath || '').trim();
  const cleanFileSize =
    cleanMediaType === 'text'
      ? 0
      : Math.max(1, Math.min(52428800, Math.floor(input.fileSize)));
  const cleanPersonNumericId =
    typeof input.personNumericId === 'number' && Number.isFinite(input.personNumericId) && input.personNumericId >= 0
      ? Math.floor(input.personNumericId)
      : 0;
  const cleanPersonName = clamp(input.personName, 120) || (cleanPersonNumericId === 0 ? 'You' : '');
  const cleanLanguage = clamp(input.language, 60);
  const cleanPromptId = clamp(input.promptId, 80);
  const cleanPromptQuestion = clamp(input.promptQuestion, 200);
  const cleanNarratorMode: StoryNarratorMode =
    input.narratorMode === 'elder_dictation' ? 'elder_dictation' : 'self';
  const cleanNarratorName =
    cleanNarratorMode === 'elder_dictation'
      ? clamp(input.narratorName, 120)
      : '';
  const cleanDictatedByPersonNumericId =
    cleanNarratorMode === 'elder_dictation' &&
    typeof input.dictatedByPersonNumericId === 'number' &&
    Number.isFinite(input.dictatedByPersonNumericId) &&
    input.dictatedByPersonNumericId >= 0
      ? Math.floor(input.dictatedByPersonNumericId)
      : 0;

  if (cleanNarratorMode === 'elder_dictation' && !cleanNarratorName) {
    throw new Error('Enter the name of the elder who dictated this answer.');
  }

  let consentId = '';
  let elderConsentSummary = '';
  const consentMethod: ElderConsentMethod =
    input.elderConsentMethod === 'verbal_phone_video' || input.elderConsentMethod === 'written_note'
      ? input.elderConsentMethod
      : 'verbal_in_person';
  const consentedAtIso = new Date().toISOString();

  const batch = writeBatch(db);

  if (cleanNarratorMode === 'elder_dictation') {
    consentId = generateSafeId('con');
    const consentNumericId = toNumericId(consentId);
    elderConsentSummary = formatElderConsentSummary(cleanNarratorName, consentMethod, consentedAtIso);
    const consentPayload: ConsentRecordDoc = {
      id: consentId,
      numericId: consentNumericId,
      ownerUid: uid,
      subjectName: cleanNarratorName,
      personNumericId: cleanDictatedByPersonNumericId,
      scope: 'elder_story_dictation',
      purpose: clamp(
        cleanPromptQuestion
          ? `Dictated answer to prompt "${cleanPromptQuestion}" recorded as "${cleanTitle}"`
          : `Dictated family story recorded as "${cleanTitle}"`,
        280,
      ),
      method: consentMethod,
      storyId,
      status: 'active',
      note: clamp(input.elderConsentNote, 300),
      consentedAtIso,
      revokedAtIso: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'users', uid, 'consentRecords', consentId), consentPayload);
  }

  const storyPayload = {
    id: storyId,
    numericId,
    ownerUid: uid,
    ownerName,
    title: cleanTitle,
    description: cleanDescription,
    itemKind: cleanItemKind,
    mediaType: cleanMediaType,
    contentType: cleanContentType,
    fileSize: cleanFileSize,
    storagePath: cleanStoragePath,
    personNumericId: cleanPersonNumericId,
    personName: cleanPersonName,
    language: cleanLanguage,
    visibility: cleanVisibility,
    promptId: cleanPromptId,
    promptQuestion: cleanPromptQuestion,
    narratorMode: cleanNarratorMode,
    narratorName: cleanNarratorName,
    dictatedByPersonNumericId: cleanDictatedByPersonNumericId,
    elderConsentId: consentId,
    elderConsentSummary,
    createdAt: serverTimestamp(),
  };

  batch.set(doc(db, 'users', uid, 'stories', storyId), storyPayload);

  if (cleanVisibility === 'family') {
    const allowedUids = await getConnectedFamilyUidsFs(uid);
    batch.set(doc(db, 'sharedFamilyStories', storyId), {
      ...storyPayload,
      visibility: 'family',
      allowedUids,
      updatedAt: serverTimestamp(),
    });
  }

  const path = `users/${uid}/stories/${storyId}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void recordActiveFamilyThisWeekFs(uid);

  const kindLabel =
    cleanItemKind === 'voice_note'
      ? 'voice note'
      : cleanItemKind === 'photo'
        ? 'photo'
        : cleanItemKind === 'story'
          ? 'story'
          : 'video story';

  await recordActivityEventFs(
    uid,
    'FAMILY_STORY_CREATED',
    cleanVisibility === 'family'
      ? `Added and shared ${kindLabel} "${clamp(cleanTitle, 60)}"${cleanPersonName ? ` (${cleanPersonName})` : ''}`
      : `Saved a private ${kindLabel}`,
    'family_story',
    {
      scope: 'family_story',
      previous: 'private',
      selected: cleanVisibility === 'family' ? 'shared' : 'private',
    },
  );

  if (cleanNarratorMode === 'elder_dictation') {
    await recordActivityEventFs(
      uid,
      'ELDER_CONSENT_RECORDED',
      `Recorded ${formatConsentMethodLabel(consentMethod).toLowerCase()} from ${cleanNarratorName} for "${clamp(cleanTitle, 60)}"`,
      'consent_record',
      {
        scope: 'elder_dictation',
        previous: 'none',
        selected: 'active',
      },
    );
  }

  return { id: numericId, storyId, ...(consentId ? { consentId } : {}) };
}

export async function getFamilyStoriesFs(uid: string): Promise<FamilyStorySummary[]> {
  const [ownerDocs, sharedDocs, consentRecords] = await Promise.all([
    listOwnerSubcollection<StoryDoc>(uid, 'stories'),
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'sharedFamilyStories'), where('allowedUids', 'array-contains', uid)),
        );
        return snap.docs.map((d) => d.data() as SharedFamilyStoryDoc);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'sharedFamilyStories');
      }
    })(),
    listConsentRecordsFs(uid).catch(() => [] as ConsentRecord[]),
  ]);

  const consentById = new Map(consentRecords.map((c) => [c.id, c]));

  // Keep audience synced if owner's direct family connections changed since sharing.
  const ownerSharedMap = new Map(sharedDocs.filter((d) => d.ownerUid === uid).map((d) => [d.id, d]));
  const storiesNeedingAudienceSync = ownerDocs.filter(
    (s) => s.visibility === 'family' && (s.mediaType === 'text' || Boolean(s.storagePath)),
  );
  if (storiesNeedingAudienceSync.length > 0) {
    const currentAllowed = await getConnectedFamilyUidsFs(uid);
    const currentAllowedKey = [...currentAllowed].sort().join(',');
    for (const story of storiesNeedingAudienceSync) {
      const mirror = ownerSharedMap.get(story.id);
      if (mirror && [...(mirror.allowedUids || [])].sort().join(',') !== currentAllowedKey) {
        await updateDoc(doc(db, 'sharedFamilyStories', story.id), {
          allowedUids: currentAllowed,
          ownerName: story.ownerName,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  }

  const merged = new Map<string, StoryDoc | SharedFamilyStoryDoc>();
  for (const s of sharedDocs) {
    merged.set(s.id, s);
  }
  for (const s of ownerDocs) {
    merged.set(s.id, s);
  }

  return Array.from(merged.values())
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
    .map((s) => {
      const consent = s.elderConsentId ? consentById.get(s.elderConsentId) : undefined;
      return {
        id: s.numericId,
        storyId: s.id,
        ownerUserId: toNumericId(s.ownerUid),
        ownerUid: s.ownerUid,
        ownerName: s.ownerName,
        title: s.title,
        description: s.description || null,
        itemKind: deriveItemKind(s.itemKind, s.mediaType),
        mediaType: s.mediaType,
        contentType: s.contentType,
        fileSize: s.fileSize,
        storagePath: s.storagePath,
        personNumericId: typeof s.personNumericId === 'number' ? s.personNumericId : 0,
        personName: s.personName || 'You',
        language: s.language || null,
        visibility: s.visibility,
        promptId: s.promptId || null,
        promptQuestion: s.promptQuestion || null,
        narratorMode: s.narratorMode === 'elder_dictation' ? 'elder_dictation' : 'self',
        narratorName: s.narratorName || null,
        dictatedByPersonNumericId:
          typeof s.dictatedByPersonNumericId === 'number' ? s.dictatedByPersonNumericId : 0,
        elderConsentId: s.elderConsentId || null,
        elderConsentSummary: s.elderConsentSummary || null,
        elderConsentRevoked: consent ? consent.status === 'revoked' : false,
        createdAt: tsToIso(s.createdAt),
        isOwner: s.ownerUid === uid,
      };
    });
}

export async function updateFamilyStorySharingFs(
  uid: string,
  storyNumericId: number,
  visibility: 'private' | 'family',
): Promise<{ success: boolean; visibility: 'private' | 'family' }> {
  requireVerifiedCurrentUser();
  const docs = await listOwnerSubcollection<StoryDoc>(uid, 'stories');
  const target = docs.find((s) => s.numericId === storyNumericId);
  if (!target) throw new Error('Story not found or permission denied.');
  if (visibility === 'family' && target.mediaType !== 'text' && !target.storagePath) {
    throw new Error('This legacy story has no stored media file to share. Please re-upload it.');
  }

  if (visibility === 'family' && target.narratorMode === 'elder_dictation' && target.elderConsentId) {
    const consentSnap = await getDoc(doc(db, 'users', uid, 'consentRecords', target.elderConsentId));
    if (!consentSnap.exists() || (consentSnap.data() as ConsentRecordDoc).status !== 'active') {
      throw new Error('Elder dictation consent for this story was revoked, so it must stay private.');
    }
  }

  const sharedRef = doc(db, 'sharedFamilyStories', target.id);
  let sharedExists = false;
  try {
    const sharedSnap = await getDoc(sharedRef);
    sharedExists = sharedSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sharedFamilyStories/${target.id}`);
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid, 'stories', target.id), { visibility });

  if (visibility === 'family') {
    const allowedUids = await getConnectedFamilyUidsFs(uid);
    const ownerName = target.ownerName || (await getStoryOwnerDisplayNameFs(uid));
    if (sharedExists) {
      batch.update(sharedRef, {
        allowedUids,
        ownerName,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(sharedRef, {
        id: target.id,
        numericId: target.numericId,
        ownerUid: uid,
        ownerName,
        title: clamp(target.title, 120),
        description: clamp(target.description, 5000),
        itemKind: deriveItemKind(target.itemKind, target.mediaType),
        mediaType: target.mediaType,
        contentType:
          target.mediaType === 'text'
            ? 'text/plain'
            : clamp(target.contentType, 80) || 'application/octet-stream',
        fileSize:
          target.mediaType === 'text'
            ? 0
            : Math.max(1, Math.min(52428800, Math.floor(target.fileSize || 1))),
        storagePath: target.mediaType === 'text' ? '' : target.storagePath!,
        personNumericId: typeof target.personNumericId === 'number' ? target.personNumericId : 0,
        personName: clamp(target.personName, 120) || 'You',
        language: clamp(target.language, 60),
        promptId: clamp(target.promptId, 80),
        promptQuestion: clamp(target.promptQuestion, 200),
        narratorMode: target.narratorMode === 'elder_dictation' ? 'elder_dictation' : 'self',
        narratorName: clamp(target.narratorName, 120),
        dictatedByPersonNumericId:
          typeof target.dictatedByPersonNumericId === 'number' ? target.dictatedByPersonNumericId : 0,
        elderConsentId: clamp(target.elderConsentId, 128),
        elderConsentSummary: clamp(target.elderConsentSummary, 280),
        visibility: 'family',
        allowedUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (sharedExists) {
    batch.delete(sharedRef);
  }

  const path = `users/${uid}/stories/${target.id}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  if (target.visibility !== visibility) {
    const kind = deriveItemKind(target.itemKind, target.mediaType);
    const kindText =
      kind === 'voice_note' ? 'voice note' : kind === 'photo' ? 'photo' : kind === 'video' ? 'video' : 'story';
    const targetPerson = target.personName ? ` (${target.personName})` : '';
    await recordActivityEventFs(
      uid,
      'FAMILY_STORY_SHARING_UPDATED',
      visibility === 'family'
        ? `Shared ${kindText} "${clamp(target.title, 60)}"${targetPerson} with connected family`
        : `Made ${kindText} "${clamp(target.title, 60)}"${targetPerson} private`,
      'family_story',
      {
        scope: 'family_story',
        previous: target.visibility === 'family' ? 'shared' : 'private',
        selected: visibility === 'family' ? 'shared' : 'private',
      },
    );
  }
  return { success: true, visibility };
}

export async function deleteFamilyStoryFs(
  uid: string,
  storyNumericId: number,
): Promise<{ storyId: string; storagePath: string | null }> {
  requireVerifiedCurrentUser();
  const docs = await listOwnerSubcollection<StoryDoc>(uid, 'stories');
  const target = docs.find((s) => s.numericId === storyNumericId);
  if (!target) throw new Error('Story not found.');

  const sharedRef = doc(db, 'sharedFamilyStories', target.id);
  let sharedExists = false;
  try {
    const sharedSnap = await getDoc(sharedRef);
    sharedExists = sharedSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sharedFamilyStories/${target.id}`);
  }

  const batch = writeBatch(db);
  if (sharedExists) {
    batch.delete(sharedRef);
  }
  batch.delete(doc(db, 'users', uid, 'stories', target.id));

  const path = `users/${uid}/stories/${target.id}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await recordActivityEventFs(
    uid,
    'FAMILY_STORY_DELETED',
    `Deleted family story "${clamp(target.title, 80)}"`,
    'family_story',
  );

  return { storyId: target.id, storagePath: target.storagePath || null };
}

function formatVisibilityPlain(value: VisibilitySetting | string | undefined): string {
  switch (value) {
    case 'shared':
      return 'Shared with connected family';
    case 'public':
      return 'Public (connected family view)';
    default:
      return 'Private (only you)';
  }
}

export async function getSharingAuditTrailFs(uid: string): Promise<SharingAuditEntry[]> {
  const [branchLogs, activityEvents] = await Promise.all([
    getBranchAuditLogsFs(uid).catch(() => [] as BranchAuditLogEntry[]),
    listOwnerSubcollection<ActivityEventDoc>(uid, 'activityEvents').catch(() => [] as ActivityEventDoc[]),
  ]);

  const entries: Array<SharingAuditEntry & { sortMs: number }> = [];

  for (const log of branchLogs) {
    entries.push({
      id: `branch_${log.id}`,
      category: 'branches',
      actionLabel: formatAuditActionLabel(log.action),
      summary: log.summary,
      actorName: log.actorName || 'You',
      targetName: log.targetName || undefined,
      createdAt: log.createdAt,
      sortMs: Date.parse(log.createdAt) || 0,
    });
  }

  for (const ev of activityEvents) {
    if (ev.eventType === 'PROFILE_FIELD_VISIBILITY_UPDATED') {
      entries.push({
        id: `ev_${ev.id}`,
        category: 'profile_places',
        actionLabel: 'Profile field privacy changed',
        summary: ev.summary || 'Updated privacy for a profile field.',
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    } else if (ev.eventType === 'PROFILE_SHARING_PREFERENCE_UPDATED') {
      const prev = formatVisibilityPlain(ev.previousVisibility);
      const next = formatVisibilityPlain(ev.selectedVisibility);
      entries.push({
        id: `ev_${ev.id}`,
        category: 'profile_places',
        actionLabel: 'Profile sharing changed',
        summary: `Changed profile visibility from ${prev} to ${next}.`,
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    } else if (ev.eventType === 'PLACE_SHARING_PREFERENCE_UPDATED') {
      const prev = formatVisibilityPlain(ev.previousVisibility);
      const next = formatVisibilityPlain(ev.selectedVisibility);
      const hasSpecificPlace = ev.summary && ev.summary !== 'Place sharing preference changed';
      entries.push({
        id: `ev_${ev.id}`,
        category: 'profile_places',
        actionLabel: 'Place sharing changed',
        summary: hasSpecificPlace
          ? ev.summary
          : `Changed place sharing from ${prev} to ${next}.`,
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    } else if (ev.eventType === 'FAMILY_STORY_SHARING_UPDATED') {
      const isNowShared = ev.selectedVisibility === 'shared';
      entries.push({
        id: `ev_${ev.id}`,
        category: 'memories',
        actionLabel: isNowShared ? 'Memory shared with family' : 'Memory made private',
        summary: ev.summary || (isNowShared ? 'Shared a memory with connected family.' : 'Made a memory private.'),
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    } else if (ev.eventType === 'FAMILY_STORY_CREATED' && ev.selectedVisibility === 'shared') {
      entries.push({
        id: `ev_${ev.id}`,
        category: 'memories',
        actionLabel: 'Shared memory added',
        summary: ev.summary || 'Added a memory and shared it with connected family.',
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    } else if (ev.eventType === 'ELDER_CONSENT_RECORDED' || ev.eventType === 'ELDER_CONSENT_REVOKED') {
      entries.push({
        id: `ev_${ev.id}`,
        category: 'memories',
        actionLabel:
          ev.eventType === 'ELDER_CONSENT_REVOKED'
            ? 'Elder dictation permission revoked'
            : 'Elder dictation permission recorded',
        summary: ev.summary || 'Updated elder dictation consent.',
        actorName: 'You',
        createdAt: tsToIso(ev.createdAt),
        sortMs: tsToMs(ev.createdAt),
      });
    }
  }

  return entries
    .sort((a, b) => b.sortMs - a.sortMs)
    .map(({ sortMs: _ignored, ...rest }) => rest);
}

export async function exportUserDataFs(uid: string): Promise<Record<string, unknown>> {
  const [
    overview,
    places,
    communities,
    familyMembers,
    familyTree,
    sentInvitations,
    branchPermissions,
    branchesSharedWithMe,
    familyGroups,
    stories,
    activityEvents,
    sharingAuditTrail,
    traitSuggestions,
    blockedRelatives,
    incomingKinSuggestions,
    sentKinSuggestions,
    familyEvents,
    consentRecords,
    skippedPromptIds,
  ] = await Promise.all([
    getUserOverviewFs(uid),
    getUserPlacesFs(uid),
    getUserCommunitiesFs(uid),
    getUserFamilyFs(uid),
    getUserFamilyTreeFs(uid),
    getSentFamilyInvitationsFs(uid),
    getOwnerBranchPermissionsFs(uid).catch(() => [] as BranchPermissionRecord[]),
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
    getUserFamilyGroupsFs(uid).catch(() => [] as FamilyGroup[]),
    getFamilyStoriesFs(uid),
    listOwnerSubcollection<ActivityEventDoc>(uid, 'activityEvents'),
    getSharingAuditTrailFs(uid).catch(() => [] as SharingAuditEntry[]),
    listMyTraitSuggestionsFs(uid).catch(() => [] as TraitSuggestionRecord[]),
    listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
    listIncomingKinSuggestionsFs(uid).catch(() => [] as KinProfileSuggestionRecord[]),
    listSentKinSuggestionsFs(uid).catch(() => [] as KinProfileSuggestionRecord[]),
    listFamilyEventsFs(uid).catch(() => [] as FamilyEventRecord[]),
    listConsentRecordsFs(uid).catch(() => [] as ConsentRecord[]),
    listSkippedPromptIdsFs(uid).catch(() => [] as string[]),
  ]);

  const ownedStories = stories.filter((s) => s.isOwner);
  const sharedWithMeStories = stories.filter((s) => !s.isOwner);

  return {
    exportedAt: new Date().toISOString(),
    exportVersion: '2.0',
    platform: 'GeoSmart Individual Relationship Foundation',
    account: overview.user,
    person: overview.person,
    profile: overview.profile,
    places,
    communities,
    family: familyMembers,
    familyTree: {
      summary: familyTree.summary,
      self: familyTree.self,
      nodes: familyTree.nodes,
    },
    familyGroups,
    familyEvents,
    sharingAndPermissions: {
      profileVisibility: overview.profile.visibility,
      profileFieldVisibility: overview.profile.fieldVisibility,
      sharedPlaces: places.filter((p) => p.visibility !== 'private'),
      activeBranchPermissions: branchPermissions.filter((p) => p.status === 'active'),
      pastBranchPermissions: branchPermissions.filter((p) => p.status !== 'active'),
      branchesSharedWithMe,
      sentInvitations,
      sharedMemories: ownedStories.filter((s) => s.visibility === 'family'),
      blockedRelatives,
      consentRecords,
    },
    stories: ownedStories,
    sharedWithMeStories,
    skippedPromptIds,
    traitSuggestions,
    kinProfileSuggestions: {
      incoming: incomingKinSuggestions,
      sent: sentKinSuggestions,
    },
    sharingAuditTrail,
    activityLog: [...activityEvents]
      .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
      .map((ev) => ({
        id: ev.numericId,
        eventType: ev.eventType,
        summary: ev.summary,
        createdAt: tsToIso(ev.createdAt),
      })),
  };
}

export async function deleteUserAccountFs(uid: string): Promise<void> {
  requireVerifiedCurrentUser();

  // Clean up family groups organized by or involving this user before removing /users/{uid}
  try {
    const groupSnap = await getDocs(
      query(collection(db, 'familyGroups'), where('memberUids', 'array-contains', uid)),
    );
    for (const gDoc of groupSnap.docs) {
      const g = gDoc.data() as FamilyGroupDoc;
      if (g.organizerUid === uid) {
        await deleteUserFamilyGroupFs(uid, g.id);
      } else {
        await removeFamilyGroupMemberFs(uid, g.id, uid).catch(() => {});
      }
    }
    const leftoverGroupInvites = await getDocs(
      query(collection(db, 'familyGroupInvitations'), where('inviterUid', '==', uid)),
    );
    for (let i = 0; i < leftoverGroupInvites.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const invDoc of leftoverGroupInvites.docs.slice(i, i + 400)) {
        batch.delete(invDoc.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyGroups');
  }

  // Delete sharedFamilyStories owned by this user before removing /users/{uid}/stories/*
  try {
    const sharedSnap = await getDocs(
      query(collection(db, 'sharedFamilyStories'), where('allowedUids', 'array-contains', uid)),
    );
    const ownedSharedRefs = sharedSnap.docs
      .filter((d) => (d.data() as SharedFamilyStoryDoc).ownerUid === uid)
      .map((d) => d.ref);
    for (let i = 0; i < ownedSharedRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of ownedSharedRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sharedFamilyStories');
  }

  // Delete owned sharedBranches (+ members), branchPermissions, familyInvitations, traitSuggestions, and kinProfileSuggestions
  try {
    const [ownedBranches, ownedPerms, ownedInvites, ownedSuggestions, sentKinSugs, targetKinSugs] = await Promise.all([
      getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, 'branchPermissions'), where('ownerUid', '==', uid))),
      getDocs(query(collection(db, 'familyInvitations'), where('inviterUid', '==', uid))),
      getDocs(query(collection(db, 'traitSuggestions'), where('submittedByUid', '==', uid))),
      getDocs(query(collection(db, 'kinProfileSuggestions'), where('suggesterUid', '==', uid))),
      getDocs(query(collection(db, 'kinProfileSuggestions'), where('targetUid', '==', uid))),
    ]);
    for (const bDoc of ownedBranches.docs) {
      const membersSnap = await getDocs(collection(db, 'sharedBranches', bDoc.id, 'members'));
      if (membersSnap.docs.length > 0) {
        const bBatch = writeBatch(db);
        for (const mDoc of membersSnap.docs) bBatch.delete(mDoc.ref);
        await bBatch.commit();
      }
      await deleteDoc(bDoc.ref);
    }
    const seenKinIds = new Set<string>();
    const kinSuggestionRefs: Array<ReturnType<typeof doc>> = [];
    for (const d of [...sentKinSugs.docs, ...targetKinSugs.docs]) {
      if (!seenKinIds.has(d.id)) {
        seenKinIds.add(d.id);
        kinSuggestionRefs.push(d.ref);
      }
    }
    const permAndInviteRefs = [
      ...ownedPerms.docs.map((p) => p.ref),
      ...ownedInvites.docs.map((i) => i.ref),
      ...ownedSuggestions.docs.map((s) => s.ref),
      ...kinSuggestionRefs,
    ];
    for (let i = 0; i < permAndInviteRefs.length; i += 400) {
      const cleanupBatch = writeBatch(db);
      for (const ref of permAndInviteRefs.slice(i, i + 400)) {
        cleanupBatch.delete(ref);
      }
      await cleanupBatch.commit();
    }

    // Delete familyEvents owned/created by this user and remove any RSVPs by this user
    const eventsSnap = await getDocs(
      query(collection(db, 'familyEvents'), where('participantUids', 'array-contains', uid)),
    );
    for (const evDoc of eventsSnap.docs) {
      const ev = evDoc.data() as { creatorUid?: string; branchOwnerUid?: string };
      if (ev.creatorUid === uid || ev.branchOwnerUid === uid) {
        const rsvpSnap = await getDocs(collection(db, 'familyEvents', evDoc.id, 'rsvps'));
        if (rsvpSnap.docs.length > 0) {
          const rBatch = writeBatch(db);
          for (const rDoc of rsvpSnap.docs) rBatch.delete(rDoc.ref);
          await rBatch.commit();
        }
        await deleteDoc(evDoc.ref);
      } else {
        await deleteDoc(doc(db, 'familyEvents', evDoc.id, 'rsvps', uid)).catch(() => undefined);
      }
    }
  } catch {
    // Continue deletion of private account records
  }

  const subcollections = [
    'places',
    'communities',
    'familyMembers',
    'activityEvents',
    'stories',
    'blockedRelatives',
    'consentRecords',
    'promptSkips',
    'traits',
    'lifeHighlights',
  ] as const;
  const docRefs: Array<ReturnType<typeof doc>> = [];

  for (const sub of subcollections) {
    const subPath = `users/${uid}/${sub}`;
    try {
      const snap = await getDocs(query(collection(db, 'users', uid, sub), where('ownerUid', '==', uid)));
      for (const d of snap.docs) docRefs.push(d.ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, subPath);
    }
  }

  // Delete subcollections in batches before deleting /users/{uid} so Master Gate exists(/users/{uid}) stays true
  for (let i = 0; i < docRefs.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of docRefs.slice(i, i + 400)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/*`);
    }
  }

  await clearSharedProfileSubcollectionsFs(uid);

  const [placesBeforeDelete, userSnapBeforeDelete] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places').catch(() => [] as PlaceDoc[]),
    getDoc(doc(db, 'users', uid)).catch(() => null),
  ]);
  const hadHomePlaceBeforeDelete = userHasHomePlaceSet(
    placesBeforeDelete,
    userSnapBeforeDelete?.exists() ? (userSnapBeforeDelete.data() as UserAccountDoc) : null,
  );

  // Delete sharedProfile if it exists and finally delete /users/{uid}
  const finalBatch = writeBatch(db);
  try {
    const sp = await getDoc(doc(db, 'sharedProfiles', uid));
    if (sp.exists()) finalBatch.delete(doc(db, 'sharedProfiles', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `sharedProfiles/${uid}`);
  }
  finalBatch.delete(doc(db, 'users', uid));

  try {
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }

  void recordAccountDeletedMetricFs(uid, hadHomePlaceBeforeDelete);
}

export async function getAdminDashboardDataFs(searchQuery: string): Promise<{
  metrics: Record<string, number>;
  health: {
    database: 'healthy' | 'degraded' | 'error';
    dbLatencyMs: number;
    authService: 'healthy' | 'degraded';
    serverUptimeSeconds: number;
    recentErrorCount: number | null;
    timestamp: string;
  };
  activity: Array<{ id: number; eventType: string; eventDescription: string; createdAt: string }>;
  usersList: Array<{
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
    role: string;
    status: string;
    onboardingCompleted: boolean;
    createdAt: string;
  }>;
  logs: AdminAccessLogEntry[];
}> {
  const adminUser = requireVerifiedCurrentUser();
  const started = performance.now();

  let userDocs: UserAccountDoc[] = [];
  try {
    const snap = await getDocs(collection(db, 'users'));
    userDocs = snap.docs.map((d) => d.data() as UserAccountDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }

  if (isBootstrapAdminUser(adminUser)) {
    for (const u of userDocs) {
      if (
        u.uid !== adminUser.uid &&
        u.role === 'admin' &&
        u.email.trim().toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL
      ) {
        let hasExplicitAdminDoc = false;
        try {
          const adminSnap = await getDoc(doc(db, 'admins', u.uid));
          hasExplicitAdminDoc = adminSnap.exists();
        } catch {
          hasExplicitAdminDoc = false;
        }
        if (!hasExplicitAdminDoc) {
          try {
            await updateDoc(doc(db, 'users', u.uid), {
              role: 'user',
              updatedAt: serverTimestamp(),
            });
            u.role = 'user';
          } catch (error) {
            handleFirestoreError(error, OperationType.UPDATE, `users/${u.uid}`);
          }
        }
      }
    }
  }

  const bootstrapAdminUids = new Set(
    userDocs
      .filter((u) => u.email.trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL)
      .map((u) => u.uid),
  );
  const countedUsers = userDocs.filter(
    (u) => u.email.trim().toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL,
  );

  let invitationDocs: FamilyInvitationDoc[] = [];
  try {
    const invSnap = await getDocs(collection(db, 'familyInvitations'));
    invitationDocs = invSnap.docs.map((d) => d.data() as FamilyInvitationDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'familyInvitations');
  }

  const countedInvitations = invitationDocs.filter(
    (inv) => !bootstrapAdminUids.has(inv.inviterUid),
  );

  // Record audit log for metrics read
  const logId = generateSafeId('log');
  try {
    await setDoc(doc(db, 'adminLogs', logId), {
      id: logId,
      numericId: toNumericId(logId),
      adminUid: adminUser.uid,
      adminNumericId: toNumericId(adminUser.uid),
      adminEmail: clamp((adminUser.email || '').toLowerCase(), 254),
      action: 'VIEW_METRICS',
      targetUid: '',
      targetNumericId: 0,
      targetAccountCode: '',
      reason: 'Admin Console Dashboard Load',
      result: 'SUCCESS',
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adminLogs/${logId}`);
  }

  let logDocs: AdminLogDoc[] = [];
  try {
    const logsSnap = await getDocs(collection(db, 'adminLogs'));
    logDocs = logsSnap.docs.map((d) => d.data() as AdminLogDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminLogs');
  }

  let totalPlaces = 0;
  let totalCommunities = 0;
  let totalRelationships = 0;
  let activeTrees = 0;
  const countries = new Set<string>();
  const allEvents: Array<{ id: number; eventType: string; eventDescription: string; createdAt: string; ms: number }> = [];

  const weekInfo = getUtcIsoWeekInfo();
  let usersWithHomePlaceBaseline = 0;
  let returningUsersBaseline = 0;
  let currentWeekReturningBaseline = 0;
  const activeFamilyUidsThisWeek = new Set<string>();

  for (const inv of countedInvitations) {
    const createdMs = tsToMs(inv.createdAt);
    if (
      createdMs >= weekInfo.weekStartMs &&
      createdMs <= weekInfo.weekEndMs &&
      inv.inviterUid &&
      !bootstrapAdminUids.has(inv.inviterUid)
    ) {
      activeFamilyUidsThisWeek.add(inv.inviterUid);
    }
    if (inv.status === 'accepted') {
      const acceptedMs = tsToMs(inv.acceptedAt || inv.updatedAt);
      if (
        acceptedMs >= weekInfo.weekStartMs &&
        acceptedMs <= weekInfo.weekEndMs &&
        inv.acceptedByUid &&
        !bootstrapAdminUids.has(inv.acceptedByUid)
      ) {
        activeFamilyUidsThisWeek.add(inv.acceptedByUid);
      }
    }
  }

  for (let idx = 0; idx < countedUsers.length; idx++) {
    const u = countedUsers[idx];
    const createdMs = tsToMs(u.createdAt);
    const updatedMs = tsToMs(u.updatedAt);
    const createdDay = createdMs > 0 ? new Date(createdMs).toISOString().slice(0, 10) : '';
    const updatedDay = updatedMs > 0 ? new Date(updatedMs).toISOString().slice(0, 10) : '';
    const isReturning =
      Boolean(createdDay && updatedDay && createdDay !== updatedDay) &&
      updatedMs - createdMs >= 12 * 60 * 60 * 1000;
    if (isReturning) {
      returningUsersBaseline++;
      if (updatedMs >= weekInfo.weekStartMs && updatedMs <= weekInfo.weekEndMs && createdMs < weekInfo.weekStartMs) {
        currentWeekReturningBaseline++;
      }
    }

    if (idx < 50) {
      const [placesSnap, commsSnap, famSnap, evtSnap] = await Promise.all([
        getDocs(collection(db, 'users', u.uid, 'places')).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, `users/${u.uid}/places`),
        ),
        getDocs(collection(db, 'users', u.uid, 'communities')).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, `users/${u.uid}/communities`),
        ),
        getDocs(collection(db, 'users', u.uid, 'familyMembers')).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, `users/${u.uid}/familyMembers`),
        ),
        getDocs(collection(db, 'users', u.uid, 'activityEvents')).catch((e) =>
          handleFirestoreError(e, OperationType.LIST, `users/${u.uid}/activityEvents`),
        ),
      ]);

      const placeDocs = placesSnap.docs.map((p) => p.data() as PlaceDoc);
      if (userHasHomePlaceSet(placeDocs, u)) {
        usersWithHomePlaceBaseline++;
      }

      totalPlaces += placesSnap.size;
      for (const pd of placeDocs) {
        if (pd.country) countries.add(pd.country.trim().toLowerCase());
      }
      totalCommunities += commsSnap.size;
      totalRelationships += famSnap.size;
      if (famSnap.size > 0) {
        activeTrees++;
        const hasRecentFamilyWrite = famSnap.docs.some((f) => {
          const fm = f.data() as FamilyMemberDoc;
          const fmUpdated = tsToMs(fm.updatedAt || fm.createdAt);
          return fmUpdated >= weekInfo.weekStartMs && fmUpdated <= weekInfo.weekEndMs;
        });
        if (hasRecentFamilyWrite || (updatedMs >= weekInfo.weekStartMs && updatedMs <= weekInfo.weekEndMs)) {
          activeFamilyUidsThisWeek.add(u.uid);
        }
      }

      for (const ev of evtSnap.docs) {
        const ed = ev.data() as ActivityEventDoc;
        allEvents.push({
          id: ed.numericId,
          eventType: ed.eventType,
          eventDescription: ed.summary,
          createdAt: tsToIso(ed.createdAt),
          ms: tsToMs(ed.createdAt),
        });
      }
    } else {
      const [placesSnap, famSnap] = await Promise.all([
        getDocs(collection(db, 'users', u.uid, 'places')).catch(() => null),
        getDocs(collection(db, 'users', u.uid, 'familyMembers')).catch(() => null),
      ]);
      const placeDocs = placesSnap ? placesSnap.docs.map((p) => p.data() as PlaceDoc) : [];
      if (userHasHomePlaceSet(placeDocs, u)) {
        usersWithHomePlaceBaseline++;
      }
      if (famSnap && famSnap.size > 0 && updatedMs >= weekInfo.weekStartMs && updatedMs <= weekInfo.weekEndMs) {
        activeFamilyUidsThisWeek.add(u.uid);
      }
    }
  }

  if (isBootstrapAdminUser(adminUser)) {
    const currentWeekSent = countedInvitations.filter((i) => {
      const ms = tsToMs(i.createdAt);
      return ms >= weekInfo.weekStartMs && ms <= weekInfo.weekEndMs;
    }).length;
    const currentWeekAccepted = countedInvitations.filter((i) => {
      if (i.status !== 'accepted') return false;
      const ms = tsToMs(i.acceptedAt || i.updatedAt);
      return ms >= weekInfo.weekStartMs && ms <= weekInfo.weekEndMs;
    }).length;

    await reconcileInternalMetricsBaselineFs({
      totalUsersCount: countedUsers.length,
      usersWithHomePlaceCount: usersWithHomePlaceBaseline,
      returningUsersBaseline,
      invitationsSentBaseline: countedInvitations.length,
      invitationsAcceptedBaseline: countedInvitations.filter((i) => i.status === 'accepted').length,
      currentWeekActiveFamiliesBaseline: activeFamilyUidsThisWeek.size,
      currentWeekReturningUsersBaseline: currentWeekReturningBaseline,
      currentWeekInvitationsSentBaseline: currentWeekSent,
      currentWeekInvitationsAcceptedBaseline: currentWeekAccepted,
    });
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const now = Date.now();
  const qLower = searchQuery.trim().toLowerCase();
  const filteredUsers = countedUsers
    .filter(
      (u) =>
        !qLower ||
        u.email.toLowerCase().includes(qLower) ||
        u.displayName.toLowerCase().includes(qLower),
    )
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
    .map((u) => ({
      id: u.numericId,
      uid: u.uid,
      email: u.email,
      displayName: u.displayName || null,
      role: u.role,
      status: u.status,
      onboardingCompleted: u.onboardingCompleted,
      createdAt: tsToIso(u.createdAt),
    }));

  const sortedLogs: AdminAccessLogEntry[] = [...logDocs]
    .sort((a, b) => tsToMs(b.timestamp) - tsToMs(a.timestamp))
    .slice(0, 50)
    .map((l) => ({
      id: l.numericId,
      adminUserId: l.adminNumericId,
      adminEmail: l.adminEmail,
      action: l.action,
      targetUserId: l.targetNumericId || null,
      targetAccountCode: l.targetAccountCode || null,
      reason: l.reason,
      result: l.result,
      timestamp: tsToIso(l.timestamp),
    }));

  const avgTreeSize = activeTrees > 0 ? Math.round((totalRelationships / activeTrees) * 10) / 10 : 0;

  return {
    metrics: {
      registeredUsers: countedUsers.length,
      activeUsers: countedUsers.filter((u) => u.status === 'active').length,
      familiesCount: activeTrees,
      relationshipsCount: totalRelationships,
      activeFamilyTreesCount: activeTrees,
      averageFamilyTreeSize: avgTreeSize,
      activeInvitationsCount: countedInvitations.filter(
        (i) => i.status === 'pending' && tsToMs(i.expiresAt) > now,
      ).length,
      claimedInvitationsCount: countedInvitations.filter((i) => i.status === 'accepted').length,
      communitiesCount: totalCommunities,
      placesCount: totalPlaces,
      countriesRepresented: countries.size,
    },
    health: {
      database: 'healthy',
      dbLatencyMs: latencyMs,
      authService: 'healthy',
      serverUptimeSeconds: Math.floor(performance.now() / 1000),
      recentErrorCount: null,
      timestamp: new Date().toISOString(),
    },
    activity: allEvents
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 40)
      .map(({ id, eventType, eventDescription, createdAt }) => ({
        id,
        eventType,
        eventDescription,
        createdAt,
      })),
    usersList: filteredUsers,
    logs: sortedLogs,
  };
}

export async function adminUpdateUserStatusFs(
  targetUid: string,
  targetNumericId: number,
  status: 'active' | 'suspended',
  reason: string,
): Promise<void> {
  const adminUser = requireVerifiedCurrentUser();
  const userPath = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  const logId = generateSafeId('log');
  try {
    await setDoc(doc(db, 'adminLogs', logId), {
      id: logId,
      numericId: toNumericId(logId),
      adminUid: adminUser.uid,
      adminNumericId: toNumericId(adminUser.uid),
      adminEmail: clamp((adminUser.email || '').toLowerCase(), 254),
      action: status === 'suspended' ? 'SUSPEND_ACCOUNT' : 'REACTIVATE_ACCOUNT',
      targetUid: clamp(targetUid, 128),
      targetNumericId,
      targetAccountCode: `GS-${10000 + (targetNumericId % 90000)}`,
      reason: clamp(reason, 400) || 'Administrative status update',
      result: 'SUCCESS',
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adminLogs/${logId}`);
  }
}

// ---------------------------------------------------------
// Trait Catalog & Private Pending Catalog Suggestions
// ---------------------------------------------------------
interface TraitCatalogDoc {
  id: string;
  numericId: number;
  name: string;
  normalizedName: string;
  category: TraitCategory;
  aliases: string[];
  active: boolean;
  approvedFromSuggestionId: string;
  createdByUid: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface TraitSuggestionDoc {
  id: string;
  numericId: number;
  submittedByUid: string;
  term: string;
  normalizedTerm: string;
  category: TraitCategory;
  status: TraitSuggestionStatus;
  matchedTraitId: string;
  matchedTraitName: string;
  adminNote: string;
  reviewedByUid: string;
  reviewedAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

function mapTraitCatalogDocToEntry(d: TraitCatalogDoc): TraitCatalogEntry | null {
  if (!isAllowedTraitCategory(d.category)) return null;
  return {
    id: d.id,
    name: clamp(d.name, 80),
    category: d.category,
    aliases: Array.isArray(d.aliases)
      ? d.aliases
          .map((a) => (typeof a === 'string' ? a.trim().slice(0, 60) : ''))
          .filter(Boolean)
          .slice(0, 24)
      : [],
    source: 'catalog',
    active: d.active !== false,
  };
}

function mapTraitSuggestionDocToRecord(d: TraitSuggestionDoc): TraitSuggestionRecord {
  const safeStatus: TraitSuggestionStatus =
    d.status === 'approved' || d.status === 'merged' || d.status === 'rejected' ? d.status : 'pending';
  return {
    id: d.id,
    numericId: d.numericId,
    submittedByUid: d.submittedByUid,
    term: clamp(d.term, 80),
    normalizedTerm: clamp(d.normalizedTerm, 80),
    category: safeTraitCategory(d.category, 'skill'),
    status: safeStatus,
    matchedTraitId: clamp(d.matchedTraitId, 128),
    matchedTraitName: clamp(d.matchedTraitName, 80),
    adminNote: clamp(d.adminNote, 240),
    reviewedByUid: clamp(d.reviewedByUid, 128),
    reviewedAt: d.reviewedAt ? tsToIso(d.reviewedAt) : null,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

function cleanAliasesInput(rawAliases: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of rawAliases) {
    const trimmed = clamp(raw, 60);
    const norm = normalizeTraitTerm(trimmed);
    if (!trimmed || !norm || seen.has(norm)) continue;
    seen.add(norm);
    cleaned.push(trimmed);
    if (cleaned.length >= 24) break;
  }
  return cleaned;
}

export async function listTraitCatalogFs(): Promise<TraitCatalogEntry[]> {
  try {
    const snap = await getDocs(query(collection(db, 'traitCatalog'), where('active', '==', true)));
    const remoteEntries: TraitCatalogEntry[] = [];
    for (const d of snap.docs) {
      const mapped = mapTraitCatalogDocToEntry(d.data() as TraitCatalogDoc);
      if (mapped) remoteEntries.push(mapped);
    }
    return mergeTraitCatalog(remoteEntries);
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (
      msg.includes('offline') ||
      msg.includes('unavailable') ||
      msg.includes('network') ||
      msg.includes('failed to get')
    ) {
      return mergeTraitCatalog([]);
    }
    handleFirestoreError(error, OperationType.LIST, 'traitCatalog');
  }
}

export async function listMyTraitSuggestionsFs(uid: string): Promise<TraitSuggestionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'traitSuggestions'), where('submittedByUid', '==', uid)),
    );
    return snap.docs
      .map((d) => mapTraitSuggestionDocToRecord(d.data() as TraitSuggestionDoc))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, 'traitSuggestions');
  }
}

export async function submitOrMatchTraitFs(
  uid: string,
  rawTerm: string,
  preferredCategory: TraitCategory,
): Promise<
  | { outcome: 'matched'; match: TraitCatalogMatch }
  | { outcome: 'suggested'; suggestion: TraitSuggestionRecord; alreadyPending: boolean }
> {
  const user = requireVerifiedCurrentUser();
  if (user.uid !== uid) {
    throw new Error('You can only update your own profile traits.');
  }

  const term = clamp(rawTerm, 80);
  const normalizedTerm = normalizeTraitTerm(term).slice(0, 80);
  if (term.length < 2 || normalizedTerm.length < 2) {
    throw new Error('Please type at least 2 letters for a trait or interest.');
  }
  const category = safeTraitCategory(preferredCategory, 'skill');

  const catalog = await listTraitCatalogFs();
  const match = matchTraitInCatalog(term, catalog);
  if (match) {
    return { outcome: 'matched', match };
  }

  const existingSuggestions = await listMyTraitSuggestionsFs(uid);
  const existingPending = existingSuggestions.find(
    (s) => s.status === 'pending' && s.normalizedTerm === normalizedTerm,
  );
  if (existingPending) {
    return { outcome: 'suggested', suggestion: existingPending, alreadyPending: true };
  }

  const suggestionId = generateSafeId('sug');
  const numericId = toNumericId(suggestionId);
  const path = `traitSuggestions/${suggestionId}`;

  try {
    await setDoc(doc(db, 'traitSuggestions', suggestionId), {
      id: suggestionId,
      numericId,
      submittedByUid: uid,
      term,
      normalizedTerm,
      category,
      status: 'pending',
      matchedTraitId: '',
      matchedTraitName: '',
      adminNote: '',
      reviewedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    outcome: 'suggested',
    alreadyPending: false,
    suggestion: {
      id: suggestionId,
      numericId,
      submittedByUid: uid,
      term,
      normalizedTerm,
      category,
      status: 'pending',
      matchedTraitId: '',
      matchedTraitName: '',
      adminNote: '',
      reviewedByUid: '',
      reviewedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export async function deleteTraitSuggestionFs(uid: string, suggestionId: string): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (user.uid !== uid && !isBootstrapAdminUser(user)) {
    throw new Error('Only the submitting owner can remove this suggestion.');
  }
  const path = `traitSuggestions/${suggestionId}`;
  try {
    await deleteDoc(doc(db, 'traitSuggestions', suggestionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminListTraitSuggestionsFs(): Promise<{
  suggestions: TraitSuggestionRecord[];
  catalog: TraitCatalogEntry[];
}> {
  requireVerifiedCurrentUser();
  try {
    const [sugSnap, catSnap] = await Promise.all([
      getDocs(collection(db, 'traitSuggestions')),
      getDocs(collection(db, 'traitCatalog')),
    ]);
    const suggestions = sugSnap.docs
      .map((d) => mapTraitSuggestionDocToRecord(d.data() as TraitSuggestionDoc))
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    const remoteEntries: TraitCatalogEntry[] = [];
    for (const d of catSnap.docs) {
      const mapped = mapTraitCatalogDocToEntry(d.data() as TraitCatalogDoc);
      if (mapped) remoteEntries.push(mapped);
    }

    return {
      suggestions,
      catalog: mergeTraitCatalog(remoteEntries),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'traitSuggestions');
  }
}

export async function adminReviewTraitSuggestionFs(input: {
  suggestionId: string;
  decision: 'approve_new' | 'merge_existing' | 'reject';
  canonicalName?: string;
  category?: TraitCategory;
  aliases?: string[];
  targetTraitId?: string;
  adminNote?: string;
}): Promise<void> {
  const adminUser = requireVerifiedCurrentUser();
  const sugPath = `traitSuggestions/${input.suggestionId}`;
  let sugSnap;
  try {
    sugSnap = await getDoc(doc(db, 'traitSuggestions', input.suggestionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, sugPath);
  }
  if (!sugSnap.exists()) {
    throw new Error('Trait suggestion could not be found.');
  }
  const sug = mapTraitSuggestionDocToRecord(sugSnap.data() as TraitSuggestionDoc);
  const note = clamp(input.adminNote, 240);
  const batch = writeBatch(db);

  if (input.decision === 'approve_new') {
    const name = clamp(input.canonicalName || sug.term, 80);
    const normalizedName = normalizeTraitTerm(name).slice(0, 80);
    if (!name || !normalizedName) {
      throw new Error('Please provide a valid trait name.');
    }
    const category = safeTraitCategory(input.category || sug.category, sug.category);
    const slug =
      normalizedName
        .replace(/\s+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 40) || 'custom';
    const traitId = `${category}_${slug}_${toNumericId(input.suggestionId).toString(36)}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 64);

    const candidateAliases = [...(input.aliases || [])];
    if (normalizeTraitTerm(sug.term) !== normalizedName) {
      candidateAliases.unshift(sug.term);
    }
    const aliases = cleanAliasesInput(candidateAliases);

    batch.set(doc(db, 'traitCatalog', traitId), {
      id: traitId,
      numericId: toNumericId(traitId),
      name,
      normalizedName,
      category,
      aliases,
      active: true,
      approvedFromSuggestionId: input.suggestionId,
      createdByUid: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'traitSuggestions', input.suggestionId), {
      category,
      status: 'approved',
      matchedTraitId: traitId,
      matchedTraitName: name,
      adminNote: note,
      reviewedByUid: adminUser.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (input.decision === 'merge_existing') {
    const targetId = clamp(input.targetTraitId, 128);
    if (!targetId) {
      throw new Error('Please choose an existing catalog trait to map this term as an alias.');
    }
    const catalog = await listTraitCatalogFs();
    const targetEntry =
      catalog.find((c) => c.id === targetId) || STARTER_TRAIT_CATALOG.find((c) => c.id === targetId);
    if (!targetEntry) {
      throw new Error('Selected catalog trait was not found.');
    }

    const existingCatSnap = await getDoc(doc(db, 'traitCatalog', targetEntry.id)).catch(() => null);
    const mergedAliases = cleanAliasesInput([
      ...targetEntry.aliases,
      ...(input.aliases || []),
      sug.term,
    ]);

    if (existingCatSnap && existingCatSnap.exists()) {
      batch.update(doc(db, 'traitCatalog', targetEntry.id), {
        aliases: mergedAliases,
        active: true,
        approvedFromSuggestionId: input.suggestionId,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'traitCatalog', targetEntry.id), {
        id: targetEntry.id,
        numericId: toNumericId(targetEntry.id),
        name: targetEntry.name,
        normalizedName: normalizeTraitTerm(targetEntry.name).slice(0, 80),
        category: targetEntry.category,
        aliases: mergedAliases,
        active: true,
        approvedFromSuggestionId: input.suggestionId,
        createdByUid: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'traitSuggestions', input.suggestionId), {
      status: 'merged',
      matchedTraitId: targetEntry.id,
      matchedTraitName: targetEntry.name,
      adminNote: note,
      reviewedByUid: adminUser.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'traitSuggestions', input.suggestionId), {
      status: 'rejected',
      matchedTraitId: '',
      matchedTraitName: '',
      adminNote: note,
      reviewedByUid: adminUser.uid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sugPath);
  }

  const logId = generateSafeId('log');
  try {
    await setDoc(doc(db, 'adminLogs', logId), {
      id: logId,
      numericId: toNumericId(logId),
      adminUid: adminUser.uid,
      adminNumericId: toNumericId(adminUser.uid),
      adminEmail: clamp((adminUser.email || '').toLowerCase(), 254),
      action:
        input.decision === 'approve_new'
          ? 'TRAIT_CATALOG_APPROVE'
          : input.decision === 'merge_existing'
            ? 'TRAIT_CATALOG_MERGE_ALIAS'
            : 'TRAIT_CATALOG_REJECT',
      targetUid: clamp(sug.submittedByUid, 128),
      targetNumericId: sug.numericId,
      targetAccountCode: `GS-${10000 + (sug.numericId % 90000)}`,
      reason: clamp(`Trait suggestion "${sug.term}" -> ${input.decision}`, 400),
      result: 'SUCCESS',
      timestamp: serverTimestamp(),
    });
  } catch {
    // Audit log write failure does not roll back committed review
  }
}

// ---------------------------------------------------------
// Blocked Relatives & Kin-Suggested Traits / Profile Facts
// ---------------------------------------------------------

interface BlockedRelativeDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  blockedUid: string;
  blockedName: string;
  reason: string;
  createdAt?: unknown;
}

interface KinProfileSuggestionDoc {
  id: string;
  numericId: number;
  suggesterUid: string;
  suggesterName: string;
  relationshipLabel: string;
  targetUid: string;
  targetMemberId: string;
  targetName: string;
  targetIsLiving: boolean;
  permissionProofType: KinSuggestionPermissionProof;
  permissionProofId: string;
  kind: KinSuggestionKind;
  trait?: UserTraitSelection;
  factField: '' | KinSuggestionFactField;
  factValue: string;
  factHighlight?: LifeHighlightItem;
  note: string;
  status: KinSuggestionStatus;
  reviewNote: string;
  offeredAt?: unknown;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const KIN_SUGGESTION_FACT_LABELS: Record<KinSuggestionFactField, string> = {
  tagline: 'Short Intro Line',
  occupation: 'Occupation or Role',
  currentCity: 'Current City / Country',
  originSummary: 'Home Place / Origin Note',
  languages: 'Spoken Languages',
  bio: 'About / Bio',
  lifeHighlight: 'Life Highlight',
};

const KIN_FACT_FIELD_MAX_LENGTH: Record<Exclude<KinSuggestionFactField, 'lifeHighlight'>, number> = {
  tagline: 160,
  occupation: 120,
  currentCity: 120,
  originSummary: 200,
  languages: 240,
  bio: 1500,
};

export interface KinSuggestionEligibility {
  eligible: boolean;
  isBlockedByMe: boolean;
  targetUid: string;
  targetMemberId: string;
  targetName: string;
  targetIsLiving: boolean;
  relationshipLabel: string;
  permissionProofType: KinSuggestionPermissionProof | null;
  permissionProofId: string | null;
  reason?: string;
}

function mapBlockedRelativeDoc(d: BlockedRelativeDoc): BlockedRelativeRecord {
  return {
    id: d.id,
    numericId: d.numericId,
    ownerUid: d.ownerUid,
    blockedUid: d.blockedUid,
    blockedName: clamp(d.blockedName, 120) || 'Relative',
    reason: clamp(d.reason, 240),
    createdAt: tsToIso(d.createdAt),
  };
}

function mapKinProfileSuggestionDoc(d: KinProfileSuggestionDoc): KinProfileSuggestionRecord {
  const validTrait =
    d.kind === 'trait' && d.trait && isAllowedTraitCategory(d.trait.category)
      ? {
          id: clamp(d.trait.id, 64),
          name: clamp(d.trait.name, 80),
          category: safeTraitCategory(d.trait.category),
        }
      : undefined;

  const validHighlight =
    d.kind === 'fact' && d.factField === 'lifeHighlight' && d.factHighlight
      ? {
          id: clamp(d.factHighlight.id, 64) || generateSafeId('hl').slice(0, 64),
          title: clamp(d.factHighlight.title, 120),
          period: clamp(d.factHighlight.period, 40),
          detail: clamp(d.factHighlight.detail, 400),
        }
      : undefined;

  return {
    id: d.id,
    numericId: d.numericId,
    suggesterUid: d.suggesterUid,
    suggesterName: clamp(d.suggesterName, 120) || 'Family Member',
    relationshipLabel: clamp(d.relationshipLabel, 64) || 'Relative',
    targetUid: d.targetUid || '',
    targetMemberId: d.targetMemberId,
    targetName: clamp(d.targetName, 120) || 'Family Member',
    targetIsLiving: Boolean(d.targetIsLiving),
    permissionProofType: d.permissionProofType,
    permissionProofId: d.permissionProofId,
    kind: d.kind === 'trait' ? 'trait' : 'fact',
    trait: validTrait,
    factField: d.factField || '',
    factValue: clamp(d.factValue, 1500),
    factHighlight: validHighlight,
    note: clamp(d.note, 300),
    status: d.status === 'accepted' || d.status === 'rejected' ? d.status : 'pending',
    reviewNote: clamp(d.reviewNote, 240),
    offeredAt: d.offeredAt ? tsToIso(d.offeredAt) : null,
    reviewedAt: d.reviewedAt ? tsToIso(d.reviewedAt) : null,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

export async function listBlockedRelativesFs(uid: string): Promise<BlockedRelativeRecord[]> {
  requireVerifiedCurrentUser();
  const docs = await listOwnerSubcollection<BlockedRelativeDoc>(uid, 'blockedRelatives');
  return docs
    .map(mapBlockedRelativeDoc)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function blockRelativeFs(
  uid: string,
  input: { blockedUid: string; blockedName: string; reason?: string },
): Promise<BlockedRelativeRecord> {
  requireVerifiedCurrentUser();
  const blockedUid = clamp(input.blockedUid, 128);
  if (!blockedUid || blockedUid === uid) {
    throw new Error('Cannot block this account.');
  }
  const blockedName = clamp(input.blockedName, 120) || 'Relative';
  const reason = clamp(input.reason, 240);
  const path = `users/${uid}/blockedRelatives/${blockedUid}`;

  const payload = {
    id: blockedUid,
    numericId: toNumericId(blockedUid),
    ownerUid: uid,
    blockedUid,
    blockedName,
    reason,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'blockedRelatives', blockedUid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  // Automatically dismiss any open pending incoming suggestions from the blocked relative
  try {
    const incomingSnap = await getDocs(
      query(collection(db, 'kinProfileSuggestions'), where('targetUid', '==', uid)),
    );
    const pendingFromBlocked = incomingSnap.docs.filter((d) => {
      const data = d.data() as KinProfileSuggestionDoc;
      return data.status === 'pending' && data.suggesterUid === blockedUid;
    });
    for (let i = 0; i < pendingFromBlocked.length; i += 400) {
      const batch = writeBatch(db);
      for (const sDoc of pendingFromBlocked.slice(i, i + 400)) {
        batch.update(sDoc.ref, {
          status: 'rejected',
          reviewNote: 'Dismissed when relative was blocked',
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch {
    // Blocking succeeds even if suggestion cleanup encounters a transient issue
  }

  await recordActivityEventFs(
    uid,
    'RELATIVE_BLOCKED',
    `Blocked ${blockedName} from suggesting traits or profile facts`,
    'privacy',
  );

  return {
    id: blockedUid,
    numericId: toNumericId(blockedUid),
    ownerUid: uid,
    blockedUid,
    blockedName,
    reason,
    createdAt: new Date().toISOString(),
  };
}

export async function unblockRelativeFs(uid: string, blockedUid: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanBlockedUid = clamp(blockedUid, 128);
  if (!cleanBlockedUid) return;
  const path = `users/${uid}/blockedRelatives/${cleanBlockedUid}`;
  let existingName = 'Relative';
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'blockedRelatives', cleanBlockedUid));
    if (existingSnap.exists()) {
      existingName = clamp((existingSnap.data() as BlockedRelativeDoc).blockedName, 120) || 'Relative';
    }
    await deleteDoc(doc(db, 'users', uid, 'blockedRelatives', cleanBlockedUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await recordActivityEventFs(
    uid,
    'RELATIVE_UNBLOCKED',
    `Unblocked ${existingName} for relative suggestions`,
    'privacy',
  );
}

export async function getSuggestionEligibilityForRelativeFs(
  suggesterUid: string,
  input: { memberDocId?: string; personId?: number },
): Promise<KinSuggestionEligibility> {
  requireVerifiedCurrentUser();
  const members = await listOwnerSubcollection<FamilyMemberDoc>(suggesterUid, 'familyMembers');
  const member = input.memberDocId
    ? members.find((m) => m.id === input.memberDocId)
    : typeof input.personId === 'number'
      ? members.find((m) => m.numericId === input.personId)
      : undefined;

  if (!member) {
    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: '',
      targetMemberId: input.memberDocId || '',
      targetName: 'Relative',
      targetIsLiving: true,
      relationshipLabel: 'Relative',
      permissionProofType: null,
      permissionProofId: null,
      reason: 'Family record not found in your tree.',
    };
  }

  const targetName = clamp(`${member.firstName} ${member.lastName}`.trim(), 120) || 'Relative';
  const relationshipLabel =
    clamp(member.relationshipType.replace(/_/g, ' '), 64) || 'Relative';

  if (!member.isLiving) {
    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: member.linkedUid || '',
      targetMemberId: member.id,
      targetName,
      targetIsLiving: false,
      relationshipLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason: 'Deceased ancestor details are edited directly on their family tree record.',
    };
  }

  if (safeConfidence(member.relationshipConfidence) !== 'confirmed') {
    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: member.linkedUid || '',
      targetMemberId: member.id,
      targetName,
      targetIsLiving: true,
      relationshipLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason: 'Confirm this relationship before suggesting profile traits or facts.',
    };
  }

  const linkedUid = clamp(member.linkedUid, 128);
  if (!linkedUid) {
    return {
      eligible: true,
      isBlockedByMe: false,
      targetUid: '',
      targetMemberId: member.id,
      targetName,
      targetIsLiving: true,
      relationshipLabel,
      permissionProofType: 'unjoined_living_private',
      permissionProofId: member.id,
    };
  }

  if (linkedUid === suggesterUid) {
    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: linkedUid,
      targetMemberId: member.id,
      targetName,
      targetIsLiving: true,
      relationshipLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason: 'Edit your own traits and facts directly from My Profile.',
    };
  }

  // Check if suggester has blocked this relative locally
  const myBlocked = await listBlockedRelativesFs(suggesterUid).catch(() => [] as BlockedRelativeRecord[]);
  if (myBlocked.some((b) => b.blockedUid === linkedUid)) {
    return {
      eligible: false,
      isBlockedByMe: true,
      targetUid: linkedUid,
      targetMemberId: member.id,
      targetName,
      targetIsLiving: true,
      relationshipLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason: 'You have blocked this relative. Unblock them to send or receive suggestions.',
    };
  }

  // 1) Active Add/Edit branch permission granted by the relative to suggester
  try {
    const bpSnap = await getDocs(
      query(collection(db, 'branchPermissions'), where('granteeUid', '==', suggesterUid)),
    );
    const matchingPerm = bpSnap.docs
      .map((d) => d.data() as BranchPermissionDoc)
      .find(
        (p) =>
          p.ownerUid === linkedUid &&
          p.status === 'active' &&
          (p.permissionLevel === 'add' || p.permissionLevel === 'edit'),
      );
    if (matchingPerm) {
      return {
        eligible: true,
        isBlockedByMe: false,
        targetUid: linkedUid,
        targetMemberId: member.id,
        targetName,
        targetIsLiving: true,
        relationshipLabel,
        permissionProofType: 'branch_permission',
        permissionProofId: matchingPerm.id,
      };
    }
  } catch {
    // Continue to accepted invite proof check
  }

  // 2) Accepted invitation sent by suggester to this relative
  try {
    const invSnap = await getDocs(
      query(collection(db, 'familyInvitations'), where('inviterUid', '==', suggesterUid)),
    );
    const invDocs = invSnap.docs.map((d) => d.data() as FamilyInvitationDoc);
    const matchingInvite =
      (member.pendingInviteId
        ? invDocs.find(
            (i) =>
              i.id === member.pendingInviteId &&
              i.status === 'accepted' &&
              i.acceptedByUid === linkedUid,
          )
        : undefined) ||
      invDocs.find((i) => i.status === 'accepted' && i.acceptedByUid === linkedUid);

    if (matchingInvite) {
      return {
        eligible: true,
        isBlockedByMe: false,
        targetUid: linkedUid,
        targetMemberId: member.id,
        targetName,
        targetIsLiving: true,
        relationshipLabel,
        permissionProofType: 'confirmed_invite',
        permissionProofId: matchingInvite.id,
      };
    }
  } catch {
    // Fall through to permission guidance
  }

  return {
    eligible: false,
    isBlockedByMe: false,
    targetUid: linkedUid,
    targetMemberId: member.id,
    targetName,
    targetIsLiving: true,
    relationshipLabel,
    permissionProofType: null,
    permissionProofId: null,
    reason:
      'You need active Add or Edit branch permission (or an accepted family invitation) with this relative before suggesting profile additions.',
  };
}

export async function createKinProfileSuggestionFs(
  suggesterUid: string,
  input: {
    targetMemberId?: string;
    targetPersonId?: number;
    kind: KinSuggestionKind;
    trait?: UserTraitSelection;
    factField?: KinSuggestionFactField;
    factValue?: string;
    factHighlight?: { title: string; period?: string; detail?: string };
    note?: string;
  },
): Promise<KinProfileSuggestionRecord> {
  requireVerifiedCurrentUser();
  const eligibility = await getSuggestionEligibilityForRelativeFs(suggesterUid, {
    memberDocId: input.targetMemberId,
    personId: input.targetPersonId,
  });

  if (!eligibility.eligible || !eligibility.permissionProofType || !eligibility.permissionProofId) {
    throw new Error(eligibility.reason || 'You do not have permission to suggest additions for this relative.');
  }

  const userSnap = await getUserDocFresh(suggesterUid).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `users/${suggesterUid}`),
  );
  const userData = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const suggesterName =
    clamp(userData?.displayName, 120) ||
    clamp(`${userData?.firstName || ''} ${userData?.lastName || ''}`.trim(), 120) ||
    'Family Member';

  const sugId = generateSafeId('kinsug');
  const note = clamp(input.note, 300);
  const basePayload: Record<string, unknown> = {
    id: sugId,
    numericId: toNumericId(sugId),
    suggesterUid,
    suggesterName,
    relationshipLabel: eligibility.relationshipLabel,
    targetUid: eligibility.targetUid,
    targetMemberId: eligibility.targetMemberId,
    targetName: eligibility.targetName,
    targetIsLiving: eligibility.targetIsLiving,
    permissionProofType: eligibility.permissionProofType,
    permissionProofId: eligibility.permissionProofId,
    kind: input.kind,
    note,
    status: 'pending',
    reviewNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (eligibility.targetUid) {
    basePayload.offeredAt = serverTimestamp();
  }

  let validatedTrait: UserTraitSelection | undefined;
  let validatedHighlight: LifeHighlightItem | undefined;
  let validatedFactField: '' | KinSuggestionFactField = '';
  let validatedFactValue = '';

  if (input.kind === 'trait') {
    if (!input.trait || !isAllowedTraitCategory(input.trait.category)) {
      throw new Error(
        'Choose a trait from one of the allowed categories: talent, hobby, skill, passion, language, sport, or craft.',
      );
    }
    const cleanTraitId = clamp(input.trait.id, 64);
    const cleanTraitName = clamp(input.trait.name, 80);
    if (!cleanTraitId || !cleanTraitName) {
      throw new Error('Select a trait from the catalog.');
    }
    validatedTrait = {
      id: cleanTraitId,
      name: cleanTraitName,
      category: safeTraitCategory(input.trait.category),
    };
    basePayload.trait = validatedTrait;
    basePayload.factField = '';
    basePayload.factValue = '';
  } else {
    const field = input.factField;
    if (!field || !Object.prototype.hasOwnProperty.call(KIN_SUGGESTION_FACT_LABELS, field)) {
      throw new Error('Select a valid profile fact field.');
    }
    validatedFactField = field;
    basePayload.factField = field;
    if (field === 'lifeHighlight') {
      const title = clamp(input.factHighlight?.title, 120);
      const period = clamp(input.factHighlight?.period, 40);
      const detail = clamp(input.factHighlight?.detail, 400);
      if (!title) {
        throw new Error('Enter a title for the life highlight.');
      }
      validatedHighlight = {
        id: generateSafeId('hl').slice(0, 64),
        title,
        period,
        detail,
      };
      basePayload.factHighlight = validatedHighlight;
      basePayload.factValue = '';
    } else {
      const maxLen = KIN_FACT_FIELD_MAX_LENGTH[field];
      const val = clamp(input.factValue, maxLen);
      if (!val) {
        throw new Error(`Enter a value for ${KIN_SUGGESTION_FACT_LABELS[field]}.`);
      }
      validatedFactValue = val;
      basePayload.factValue = val;
    }
  }

  const path = `kinProfileSuggestions/${sugId}`;
  try {
    await setDoc(doc(db, 'kinProfileSuggestions', sugId), basePayload);
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error(
        'This suggestion could not be sent because permission is missing or the relative has blocked suggestions.',
      );
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const nowIso = new Date().toISOString();
  return {
    id: sugId,
    numericId: toNumericId(sugId),
    suggesterUid,
    suggesterName,
    relationshipLabel: eligibility.relationshipLabel,
    targetUid: eligibility.targetUid,
    targetMemberId: eligibility.targetMemberId,
    targetName: eligibility.targetName,
    targetIsLiving: eligibility.targetIsLiving,
    permissionProofType: eligibility.permissionProofType,
    permissionProofId: eligibility.permissionProofId,
    kind: input.kind,
    trait: validatedTrait,
    factField: validatedFactField,
    factValue: validatedFactValue,
    factHighlight: validatedHighlight,
    note,
    status: 'pending',
    reviewNote: '',
    offeredAt: eligibility.targetUid ? nowIso : null,
    reviewedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function offerPendingSuggestionsForJoinedRelativeFs(suggesterUid: string): Promise<number> {
  requireVerifiedCurrentUser();
  let offeredCount = 0;
  try {
    const [sugSnap, members, blocked] = await Promise.all([
      getDocs(query(collection(db, 'kinProfileSuggestions'), where('suggesterUid', '==', suggesterUid))),
      listOwnerSubcollection<FamilyMemberDoc>(suggesterUid, 'familyMembers'),
      listBlockedRelativesFs(suggesterUid).catch(() => [] as BlockedRelativeRecord[]),
    ]);
    const blockedSet = new Set(blocked.map((b) => b.blockedUid));
    const memberById = new Map(members.map((m) => [m.id, m]));

    for (const d of sugSnap.docs) {
      const sug = d.data() as KinProfileSuggestionDoc;
      if (sug.targetUid !== '' || sug.status !== 'pending') continue;
      const member = memberById.get(sug.targetMemberId);
      const linkedUid = clamp(member?.linkedUid, 128);
      if (
        !member ||
        !linkedUid ||
        linkedUid === suggesterUid ||
        safeConfidence(member.relationshipConfidence) !== 'confirmed' ||
        blockedSet.has(linkedUid)
      ) {
        continue;
      }
      try {
        await updateDoc(d.ref, {
          targetUid: linkedUid,
          offeredAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        offeredCount++;
      } catch {
        // Target may have blocked suggester; stays private to suggester
      }
    }
  } catch {
    // Non-fatal background sync
  }
  return offeredCount;
}

export async function listIncomingKinSuggestionsFs(
  ownerUid: string,
): Promise<KinProfileSuggestionRecord[]> {
  requireVerifiedCurrentUser();
  const path = 'kinProfileSuggestions';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('targetUid', '==', ownerUid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  const blocked = await listBlockedRelativesFs(ownerUid).catch(() => [] as BlockedRelativeRecord[]);
  const blockedUids = new Set(blocked.map((b) => b.blockedUid));

  return snap.docs
    .map((d) => mapKinProfileSuggestionDoc(d.data() as KinProfileSuggestionDoc))
    .filter((s) => !(s.status === 'pending' && blockedUids.has(s.suggesterUid)))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function listSentKinSuggestionsFs(
  suggesterUid: string,
): Promise<KinProfileSuggestionRecord[]> {
  requireVerifiedCurrentUser();
  await offerPendingSuggestionsForJoinedRelativeFs(suggesterUid);
  const path = 'kinProfileSuggestions';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('suggesterUid', '==', suggesterUid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  return snap.docs
    .map((d) => mapKinProfileSuggestionDoc(d.data() as KinProfileSuggestionDoc))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function reviewKinProfileSuggestionFs(
  ownerUid: string,
  suggestionId: string,
  decision: 'accept' | 'reject',
  reviewNote?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(suggestionId, 128);
  const path = `kinProfileSuggestions/${cleanId}`;
  let sugSnap;
  try {
    sugSnap = await getDoc(doc(db, 'kinProfileSuggestions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!sugSnap.exists()) {
    throw new Error('Suggestion was not found.');
  }
  const sug = mapKinProfileSuggestionDoc(sugSnap.data() as KinProfileSuggestionDoc);
  if (sug.targetUid !== ownerUid) {
    throw new Error('Only the profile owner can review this suggestion.');
  }
  if (sug.status !== 'pending') {
    throw new Error('This suggestion has already been reviewed.');
  }

  const cleanNote = clamp(reviewNote, 240);

  if (decision === 'accept') {
    const userSnap = await getUserDocFresh(ownerUid).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `users/${ownerUid}`),
    );
    if (!userSnap.exists()) {
      throw new Error('Account profile not found.');
    }
    const account = userSnap.data() as UserAccountDoc;

    if (sug.kind === 'trait' && sug.trait) {
      if (!isAllowedTraitCategory(sug.trait.category)) {
        throw new Error('Only allowed trait categories can be added.');
      }
      const traitDocs = await listOwnerSubcollection<UserTraitDoc>(ownerUid, 'traits').catch(
        () => [] as UserTraitDoc[],
      );
      const existingTraits = mergeTraitsFromSubcollectionAndLegacy(traitDocs, account.traits);
      const alreadyHas = existingTraits.some(
        (t) => t.id === sug.trait!.id || t.name.toLowerCase() === sug.trait!.name.toLowerCase(),
      );
      if (!alreadyHas && existingTraits.length >= 24) {
        throw new Error('You already have the maximum of 24 traits on your profile.');
      }
      const nextTraits = alreadyHas ? existingTraits : [...existingTraits, sug.trait];
      await updateUserProfileFs(ownerUid, { traits: nextTraits });
    } else if (sug.kind === 'fact' && sug.factField) {
      if (sug.factField === 'lifeHighlight' && sug.factHighlight) {
        const highlightDocs = await listOwnerSubcollection<UserLifeHighlightDoc>(
          ownerUid,
          'lifeHighlights',
        ).catch(() => [] as UserLifeHighlightDoc[]);
        const existingHighlights = mergeHighlightsFromSubcollectionAndLegacy(
          highlightDocs,
          account.lifeHighlights,
        );
        const alreadyHas = existingHighlights.some(
          (h) => h.title.toLowerCase() === sug.factHighlight!.title.toLowerCase(),
        );
        const nextHighlights = alreadyHas
          ? existingHighlights
          : [sug.factHighlight, ...existingHighlights].slice(0, 12);
        await updateUserProfileFs(ownerUid, { lifeHighlights: nextHighlights });
      } else if (sug.factField === 'languages') {
        const existingLangs = normalizeLanguagesList(account.languages);
        const incomingLangs = sug.factValue
          .split(/[,;\n]+/)
          .map((s) => s.trim().slice(0, 40))
          .filter(Boolean);
        const seen = new Set(existingLangs.map((l) => l.toLowerCase()));
        const merged = [...existingLangs];
        for (const lang of incomingLangs) {
          if (!seen.has(lang.toLowerCase()) && merged.length < 12) {
            seen.add(lang.toLowerCase());
            merged.push(lang);
          }
        }
        await updateUserProfileFs(ownerUid, { languages: merged });
      } else if (sug.factField === 'bio') {
        await updateUserProfileFs(ownerUid, { bio: sug.factValue });
      } else if (sug.factField === 'tagline') {
        await updateUserProfileFs(ownerUid, { tagline: sug.factValue });
      } else if (sug.factField === 'occupation') {
        await updateUserProfileFs(ownerUid, { occupation: sug.factValue });
      } else if (sug.factField === 'currentCity') {
        await updateUserProfileFs(ownerUid, {
          currentCity: sug.factValue,
          currentResidenceSummary: sug.factValue,
        });
      } else if (sug.factField === 'originSummary') {
        await updateUserProfileFs(ownerUid, { originSummary: sug.factValue });
      }
    }
  }

  try {
    await updateDoc(doc(db, 'kinProfileSuggestions', cleanId), {
      status: decision === 'accept' ? 'accepted' : 'rejected',
      reviewNote: cleanNote,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const label =
    sug.kind === 'trait' && sug.trait
      ? `trait "${sug.trait.name}"`
      : sug.factField
        ? `${KIN_SUGGESTION_FACT_LABELS[sug.factField]}`
        : 'profile suggestion';
  await recordActivityEventFs(
    ownerUid,
    decision === 'accept' ? 'KIN_SUGGESTION_ACCEPTED' : 'KIN_SUGGESTION_REJECTED',
    `${decision === 'accept' ? 'Accepted' : 'Declined'} ${label} suggested by ${sug.suggesterName}`,
    'profile',
  );
}

export async function withdrawKinProfileSuggestionFs(
  uid: string,
  suggestionId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(suggestionId, 128);
  const path = `kinProfileSuggestions/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'kinProfileSuggestions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Family Events & RSVPs (Branch-Scoped, Automatic Profile Dates, Memorials)
// ---------------------------------------------------------------------------

interface FamilyEventDoc {
  id: string;
  numericId: number;
  creatorUid: string;
  creatorName: string;
  branchOwnerUid: string;
  branchKey: string;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  eventType: FamilyEventType;
  title: string;
  date: string;
  place: string;
  description: string;
  recurrence: FamilyEventRecurrence;
  sourceDate: string;
  isAutoGenerated: boolean;
  sourceKind: FamilyEventSourceKind;
  participantUids: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

interface FamilyEventRsvpDoc {
  uid: string;
  numericId: number;
  eventId: string;
  responderName: string;
  status: FamilyEventRsvpStatus;
  note: string;
  createdAt: unknown;
  updatedAt: unknown;
}

const SUPPORTED_EVENT_TYPES = new Set<FamilyEventType>([
  'birthday',
  'wedding',
  'reunion',
  'memorial',
  'other',
]);

const SUPPORTED_RSVP_STATUSES = new Set<FamilyEventRsvpStatus>(['going', 'maybe', 'no']);

function safeFamilyEventType(val?: string | null): FamilyEventType {
  if (val && SUPPORTED_EVENT_TYPES.has(val as FamilyEventType)) {
    return val as FamilyEventType;
  }
  return 'other';
}

function safeRsvpStatus(val?: string | null): FamilyEventRsvpStatus {
  if (val && SUPPORTED_RSVP_STATUSES.has(val as FamilyEventRsvpStatus)) {
    return val as FamilyEventRsvpStatus;
  }
  return 'going';
}

function mapFamilyEventRsvpDoc(raw: FamilyEventRsvpDoc): FamilyEventRsvpRecord {
  return {
    uid: raw.uid,
    numericId: raw.numericId,
    eventId: raw.eventId,
    responderName: raw.responderName,
    status: safeRsvpStatus(raw.status),
    note: raw.note || '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function buildEventRecordFromDocs(
  ev: FamilyEventDoc,
  rsvps: FamilyEventRsvpRecord[],
  viewerUid: string,
  editableBranchKeys: Set<string>,
): FamilyEventRecord {
  const counts = { going: 0, maybe: 0, no: 0 };
  let myRsvp: FamilyEventRsvpStatus | null = null;
  for (const r of rsvps) {
    counts[r.status] += 1;
    if (r.uid === viewerUid) {
      myRsvp = r.status;
    }
  }
  const effectiveDate =
    ev.recurrence === 'yearly'
      ? computeNextAnnualOccurrenceYmd(ev.sourceDate || ev.date) || ev.date
      : ev.date;

  const isCreatorOrOwner = ev.creatorUid === viewerUid || ev.branchOwnerUid === viewerUid;
  const canEdit = isCreatorOrOwner || editableBranchKeys.has(ev.branchKey);
  const canDelete = isCreatorOrOwner;
  const isParticipant =
    ev.creatorUid === viewerUid || (ev.participantUids || []).includes(viewerUid);

  return {
    id: ev.id,
    numericId: ev.numericId,
    creatorUid: ev.creatorUid,
    creatorName: ev.creatorName,
    branchOwnerUid: ev.branchOwnerUid,
    branchKey: ev.branchKey,
    branchId: ev.branchId,
    branchScope: safeBranchScope(ev.branchScope),
    branchRootPersonId: Math.max(0, ev.branchRootPersonId || 0),
    branchLabel: ev.branchLabel,
    eventType: safeFamilyEventType(ev.eventType),
    title: ev.title,
    date: effectiveDate,
    place: ev.place || '',
    description: ev.description || '',
    recurrence: ev.recurrence === 'yearly' ? 'yearly' : 'none',
    sourceDate: ev.sourceDate || '',
    isAutoGenerated: Boolean(ev.isAutoGenerated),
    sourceKind:
      ev.sourceKind === 'profile_birthday' || ev.sourceKind === 'profile_anniversary'
        ? ev.sourceKind
        : 'manual',
    participantUids: Array.isArray(ev.participantUids) ? ev.participantUids : [],
    rsvps: [...rsvps].sort((a, b) => a.responderName.localeCompare(b.responderName)),
    myRsvp,
    counts,
    canEdit,
    canDelete,
    canRsvp: isParticipant,
    createdAt: tsToIso(ev.createdAt),
    updatedAt: tsToIso(ev.updatedAt),
  };
}

export async function getAccessibleEventBranchesFs(uid: string): Promise<AccessibleEventBranch[]> {
  requireVerifiedCurrentUser();
  const [overview, members, sharedWithMe] = await Promise.all([
    getUserOverviewFs(uid),
    getUserFamilyFs(uid),
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
  ]);

  const ownerName =
    clamp(
      overview.user.displayName || `${overview.person.firstName} ${overview.person.lastName}`,
      120,
    ) || 'You';
  const ownOptions = buildBranchOptions(members);
  const results: AccessibleEventBranch[] = ownOptions.map((opt) => ({
    branchKey: `${uid}__${opt.branchId}`,
    branchOwnerUid: uid,
    branchOwnerName: ownerName,
    branchId: opt.branchId,
    branchScope: opt.branchScope,
    branchRootPersonId: opt.branchRootPersonId,
    branchLabel: opt.branchLabel,
    accessRole: 'owner',
    description: opt.description,
  }));

  for (const sb of sharedWithMe) {
    if (sb.myPermission !== 'add' && sb.myPermission !== 'edit') continue;
    results.push({
      branchKey: sb.branchKey,
      branchOwnerUid: sb.ownerUid,
      branchOwnerName: sb.ownerName,
      branchId: sb.branchId,
      branchScope: sb.branchScope,
      branchRootPersonId: sb.branchRootPersonId,
      branchLabel: `${sb.ownerName} — ${sb.branchLabel}`,
      accessRole: sb.myPermission,
      description: `Shared branch (${sb.myPermission === 'edit' ? 'Edit access' : 'Add access'})`,
    });
  }

  return results;
}

async function resolveParticipantsForBranchFs(
  actorUid: string,
  branch: AccessibleEventBranch,
): Promise<string[]> {
  const uidSet = new Set<string>([actorUid, branch.branchOwnerUid]);

  if (branch.branchOwnerUid === actorUid) {
    const [members, ownerPerms] = await Promise.all([
      getUserFamilyFs(actorUid),
      getOwnerBranchPermissionsFs(actorUid).catch(() => [] as BranchPermissionRecord[]),
    ]);
    const scopedMembers = filterMembersForBranch(
      members,
      branch.branchScope,
      branch.branchRootPersonId,
    );
    for (const m of scopedMembers) {
      if (m.linkedUid && isValidSafeDocId(m.linkedUid)) {
        uidSet.add(m.linkedUid);
      }
    }
    for (const perm of ownerPerms) {
      if (perm.status !== 'active') continue;
      if (perm.branchId === 'all' || perm.branchId === branch.branchId) {
        if (isValidSafeDocId(perm.granteeUid)) {
          uidSet.add(perm.granteeUid);
        }
      }
    }
  } else {
    const [branchSnap, membersSnap] = await Promise.all([
      getDoc(doc(db, 'sharedBranches', branch.branchKey)),
      getDocs(collection(db, 'sharedBranches', branch.branchKey, 'members')),
    ]);
    if (branchSnap.exists()) {
      const sb = branchSnap.data() as SharedBranchDoc;
      if (isValidSafeDocId(sb.ownerUid)) uidSet.add(sb.ownerUid);
      for (const vUid of sb.viewerUids || []) {
        if (isValidSafeDocId(vUid)) uidSet.add(vUid);
      }
    }
    for (const mDoc of membersSnap.docs) {
      const m = mDoc.data() as SharedBranchMemberDoc;
      if (m.linkedUid && isValidSafeDocId(m.linkedUid)) {
        uidSet.add(m.linkedUid);
      }
    }
  }

  return Array.from(uidSet).slice(0, 60);
}

async function deleteAutoEventIfExistsFs(eventId: string): Promise<void> {
  const eventRef = doc(db, 'familyEvents', eventId);
  try {
    const snap = await getDoc(eventRef);
    if (!snap.exists()) return;
    const rsvpSnap = await getDocs(collection(db, 'familyEvents', eventId, 'rsvps'));
    if (rsvpSnap.docs.length > 0) {
      const batch = writeBatch(db);
      for (const r of rsvpSnap.docs) batch.delete(r.ref);
      await batch.commit();
    }
    await deleteDoc(eventRef);
  } catch {
    // Non-fatal if doc did not exist or was already removed
  }
}

export async function syncAutoRecurringEventsFs(uid: string): Promise<void> {
  requireVerifiedCurrentUser();
  const userSnap = await getUserDocFresh(uid);
  if (!userSnap.exists()) return;
  const user = userSnap.data() as UserAccountDoc;
  const fv = normalizeFieldVisibility(user.fieldVisibility, user.visibility);

  const cleanBirthDate = normalizeIsoDateYmd(user.birthDate);
  const cleanAnniversaryDate = normalizeIsoDateYmd(user.anniversaryDate);
  const shareBirthToKin = fv.birthDate !== 'private' && cleanBirthDate !== '';
  const shareAnnivToKin = fv.anniversaryDate !== 'private' && cleanAnniversaryDate !== '';

  const bdayEventId = `auto_bday_${uid}`;
  const annivEventId = `auto_anniv_${uid}`;

  if (!shareBirthToKin && !shareAnnivToKin) {
    await Promise.all([
      deleteAutoEventIfExistsFs(bdayEventId),
      deleteAutoEventIfExistsFs(annivEventId),
    ]);
    return;
  }

  const [members, ownerPerms] = await Promise.all([
    getUserFamilyFs(uid),
    getOwnerBranchPermissionsFs(uid).catch(() => [] as BranchPermissionRecord[]),
  ]);
  const participantSet = new Set<string>([uid]);
  for (const m of members) {
    if (m.linkedUid && isValidSafeDocId(m.linkedUid)) participantSet.add(m.linkedUid);
  }
  for (const perm of ownerPerms) {
    if (perm.status === 'active' && isValidSafeDocId(perm.granteeUid)) {
      participantSet.add(perm.granteeUid);
    }
  }
  const participantUids = Array.from(participantSet).slice(0, 60);

  const creatorName =
    clamp(user.displayName || `${user.firstName} ${user.lastName}`, 120) || 'Family member';
  const shortName = clamp(user.firstName, 60) || creatorName.split(/\s+/)[0] || 'Member';
  const defaultPlace = clamp(
    user.currentCity || user.currentResidenceSummary || user.originSummary,
    160,
  );
  const branchKey = `${uid}__all`;

  const syncSingleAutoEvent = async (opts: {
    active: boolean;
    eventId: string;
    eventType: FamilyEventType;
    sourceKind: 'profile_birthday' | 'profile_anniversary';
    sourceDate: string;
    title: string;
    description: string;
  }) => {
    if (!opts.active) {
      await deleteAutoEventIfExistsFs(opts.eventId);
      return;
    }
    const nextDate = computeNextAnnualOccurrenceYmd(opts.sourceDate);
    if (!nextDate) {
      await deleteAutoEventIfExistsFs(opts.eventId);
      return;
    }
    const eventRef = doc(db, 'familyEvents', opts.eventId);
    const existingSnap = await getDoc(eventRef);
    if (!existingSnap.exists()) {
      await setDoc(eventRef, {
        id: opts.eventId,
        numericId: toNumericId(opts.eventId),
        creatorUid: uid,
        creatorName,
        branchOwnerUid: uid,
        branchKey,
        branchId: 'all',
        branchScope: 'all',
        branchRootPersonId: 0,
        branchLabel: 'Whole Family Tree',
        eventType: opts.eventType,
        title: clamp(opts.title, 140),
        date: nextDate,
        place: defaultPlace,
        description: clamp(opts.description, 1500),
        recurrence: 'yearly',
        sourceDate: opts.sourceDate,
        isAutoGenerated: true,
        sourceKind: opts.sourceKind,
        participantUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const cur = existingSnap.data() as FamilyEventDoc;
    const sameParticipants =
      Array.isArray(cur.participantUids) &&
      cur.participantUids.length === participantUids.length &&
      participantUids.every((p, idx) => cur.participantUids[idx] === p);

    if (
      cur.date !== nextDate ||
      cur.sourceDate !== opts.sourceDate ||
      cur.title !== clamp(opts.title, 140) ||
      cur.place !== defaultPlace ||
      !sameParticipants
    ) {
      await updateDoc(eventRef, {
        title: clamp(opts.title, 140),
        date: nextDate,
        place: defaultPlace,
        sourceDate: opts.sourceDate,
        participantUids,
        updatedAt: serverTimestamp(),
      });
    }
  };

  await Promise.all([
    syncSingleAutoEvent({
      active: shareBirthToKin,
      eventId: bdayEventId,
      eventType: 'birthday',
      sourceKind: 'profile_birthday',
      sourceDate: cleanBirthDate,
      title: `${shortName}'s Birthday`,
      description: 'Annual birthday reminder shared with family.',
    }),
    syncSingleAutoEvent({
      active: shareAnnivToKin,
      eventId: annivEventId,
      eventType: 'other',
      sourceKind: 'profile_anniversary',
      sourceDate: cleanAnniversaryDate,
      title: `${shortName}'s Anniversary`,
      description: 'Annual anniversary reminder shared with family.',
    }),
  ]);
}

export async function listFamilyEventsFs(uid: string): Promise<FamilyEventRecord[]> {
  requireVerifiedCurrentUser();
  await syncAutoRecurringEventsFs(uid).catch(() => undefined);

  const path = 'familyEvents';
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, path), where('participantUids', 'array-contains', uid)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const [sharedWithMe, members] = await Promise.all([
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
    getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
  ]);
  const editableBranchKeys = new Set(
    sharedWithMe.filter((sb) => sb.myPermission === 'edit').map((sb) => sb.branchKey),
  );

  const rsvpResults = await Promise.all(
    snap.docs.map(async (evDoc) => {
      const rsvpSnap = await getDocs(collection(db, 'familyEvents', evDoc.id, 'rsvps')).catch(
        () => null,
      );
      return rsvpSnap
        ? rsvpSnap.docs.map((d) => mapFamilyEventRsvpDoc(d.data() as FamilyEventRsvpDoc))
        : [];
    }),
  );

  const records: FamilyEventRecord[] = snap.docs.map((evDoc, idx) =>
    buildEventRecordFromDocs(
      evDoc.data() as FamilyEventDoc,
      rsvpResults[idx] || [],
      uid,
      editableBranchKeys,
    ),
  );

  // Also check connected relatives' visible birthDate / anniversaryDate from sharedProfiles
  // in case they haven't synced their own auto_bday / auto_anniv doc yet
  const existingAutoKeys = new Set(
    records
      .filter((r) => r.isAutoGenerated)
      .map((r) => `${r.creatorUid}:${r.sourceKind}`),
  );

  for (const m of members) {
    if (!m.linkedUid || m.linkedUid === uid) continue;
    const relName = clamp(`${m.firstName} ${m.lastName}`.trim(), 120) || m.firstName;
    const shortName = clamp(m.firstName, 60) || relName;

    if (m.birthDate && !existingAutoKeys.has(`${m.linkedUid}:profile_birthday`)) {
      const nextBday = computeNextAnnualOccurrenceYmd(m.birthDate);
      if (nextBday) {
        records.push({
          id: `derived_bday_${m.linkedUid}`,
          numericId: toNumericId(`derived_bday_${m.linkedUid}`),
          creatorUid: m.linkedUid,
          creatorName: relName,
          branchOwnerUid: m.linkedUid,
          branchKey: `${m.linkedUid}__all`,
          branchId: 'all',
          branchScope: 'all',
          branchRootPersonId: 0,
          branchLabel: 'Connected relative',
          eventType: 'birthday',
          title: `${shortName}'s Birthday`,
          date: nextBday,
          place: clamp(m.currentCity || m.originSummary || '', 160),
          description: 'Annual birthday shared on their profile.',
          recurrence: 'yearly',
          sourceDate: m.birthDate,
          isAutoGenerated: true,
          sourceKind: 'profile_birthday',
          participantUids: [m.linkedUid, uid],
          rsvps: [],
          myRsvp: null,
          counts: { going: 0, maybe: 0, no: 0 },
          canEdit: false,
          canDelete: false,
          canRsvp: false,
          isDerivedKinDate: true,
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
        });
      }
    }

    if (m.anniversaryDate && !existingAutoKeys.has(`${m.linkedUid}:profile_anniversary`)) {
      const nextAnniv = computeNextAnnualOccurrenceYmd(m.anniversaryDate);
      if (nextAnniv) {
        records.push({
          id: `derived_anniv_${m.linkedUid}`,
          numericId: toNumericId(`derived_anniv_${m.linkedUid}`),
          creatorUid: m.linkedUid,
          creatorName: relName,
          branchOwnerUid: m.linkedUid,
          branchKey: `${m.linkedUid}__all`,
          branchId: 'all',
          branchScope: 'all',
          branchRootPersonId: 0,
          branchLabel: 'Connected relative',
          eventType: 'other',
          title: `${shortName}'s Anniversary`,
          date: nextAnniv,
          place: clamp(m.currentCity || m.originSummary || '', 160),
          description: 'Annual anniversary shared on their profile.',
          recurrence: 'yearly',
          sourceDate: m.anniversaryDate,
          isAutoGenerated: true,
          sourceKind: 'profile_anniversary',
          participantUids: [m.linkedUid, uid],
          rsvps: [],
          myRsvp: null,
          counts: { going: 0, maybe: 0, no: 0 },
          canEdit: false,
          canDelete: false,
          canRsvp: false,
          isDerivedKinDate: true,
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(),
        });
      }
    }
  }

  return records.sort((a, b) => a.date.localeCompare(b.date));
}

export async function createFamilyEventFs(
  uid: string,
  input: {
    eventType: FamilyEventType;
    title: string;
    date: string;
    place?: string;
    description?: string;
    recurrence?: FamilyEventRecurrence;
    branchKey: string;
  },
): Promise<string> {
  const user = requireVerifiedCurrentUser();
  const title = clamp(input.title, 140);
  if (!title) throw new Error('Event title is required.');
  const cleanDate = normalizeIsoDateYmd(input.date);
  if (!cleanDate) throw new Error('Please choose a valid event date.');

  const branches = await getAccessibleEventBranchesFs(uid);
  const selectedBranch = branches.find((b) => b.branchKey === input.branchKey);
  if (!selectedBranch) {
    throw new Error('You do not have permission to create events for the selected branch.');
  }

  const userSnap = await getUserDocFresh(uid);
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const creatorName =
    clamp(
      userDoc?.displayName ||
        `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` ||
        user.displayName ||
        'Family member',
      120,
    ) || 'Family member';

  const participantUids = await resolveParticipantsForBranchFs(uid, selectedBranch);
  const eventId = generateSafeId('fev');
  const eventType = safeFamilyEventType(input.eventType);
  const recurrence: FamilyEventRecurrence =
    eventType === 'memorial'
      ? input.recurrence === 'yearly'
        ? 'yearly'
        : 'none'
      : input.recurrence === 'yearly'
        ? 'yearly'
        : 'none';

  const payload = {
    id: eventId,
    numericId: toNumericId(eventId),
    creatorUid: uid,
    creatorName,
    branchOwnerUid: selectedBranch.branchOwnerUid,
    branchKey: selectedBranch.branchKey,
    branchId: selectedBranch.branchId,
    branchScope: selectedBranch.branchScope,
    branchRootPersonId: Math.max(0, selectedBranch.branchRootPersonId || 0),
    branchLabel: clamp(selectedBranch.branchLabel, 120) || 'Family branch',
    eventType,
    title,
    date: recurrence === 'yearly' ? computeNextAnnualOccurrenceYmd(cleanDate) || cleanDate : cleanDate,
    place: clamp(input.place, 160),
    description: clamp(input.description, 1500),
    recurrence,
    sourceDate: recurrence === 'yearly' ? cleanDate : '',
    isAutoGenerated: false,
    sourceKind: 'manual' as const,
    participantUids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `familyEvents/${eventId}`;
  try {
    await setDoc(doc(db, 'familyEvents', eventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await recordActivityEventFs(
    uid,
    'FAMILY_EVENT_CREATED',
    `Created ${eventType} event "${title}" for ${selectedBranch.branchLabel}`,
    'family_event',
  );
  return eventId;
}

export async function updateFamilyEventFs(
  uid: string,
  eventId: string,
  input: {
    eventType?: FamilyEventType;
    title: string;
    date: string;
    place?: string;
    description?: string;
    recurrence?: FamilyEventRecurrence;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(eventId, 128);
  const title = clamp(input.title, 140);
  if (!title) throw new Error('Event title is required.');
  const cleanDate = normalizeIsoDateYmd(input.date);
  if (!cleanDate) throw new Error('Please choose a valid event date.');

  const path = `familyEvents/${cleanId}`;
  const eventRef = doc(db, 'familyEvents', cleanId);
  let snap;
  try {
    snap = await getDoc(eventRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) throw new Error('Family event not found.');
  const existing = snap.data() as FamilyEventDoc;

  const eventType = input.eventType ? safeFamilyEventType(input.eventType) : existing.eventType;
  const recurrence: FamilyEventRecurrence = existing.isAutoGenerated
    ? 'yearly'
    : input.recurrence === 'yearly'
      ? 'yearly'
      : 'none';

  try {
    await updateDoc(eventRef, {
      eventType,
      title,
      date: recurrence === 'yearly' ? computeNextAnnualOccurrenceYmd(cleanDate) || cleanDate : cleanDate,
      place: clamp(input.place, 160),
      description: clamp(input.description, 1500),
      recurrence,
      sourceDate: recurrence === 'yearly' ? cleanDate : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await recordActivityEventFs(uid, 'FAMILY_EVENT_UPDATED', `Updated event "${title}"`, 'family_event');
}

export async function deleteFamilyEventFs(uid: string, eventId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(eventId, 128);
  const path = `familyEvents/${cleanId}`;
  const eventRef = doc(db, 'familyEvents', cleanId);
  let snap;
  try {
    snap = await getDoc(eventRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
  if (!snap.exists()) return;
  const existing = snap.data() as FamilyEventDoc;

  try {
    const rsvpSnap = await getDocs(collection(db, 'familyEvents', cleanId, 'rsvps'));
    if (rsvpSnap.docs.length > 0) {
      const batch = writeBatch(db);
      for (const d of rsvpSnap.docs) batch.delete(d.ref);
      await batch.commit();
    }
    await deleteDoc(eventRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  await recordActivityEventFs(
    uid,
    'FAMILY_EVENT_DELETED',
    `Removed family event "${existing.title}"`,
    'family_event',
  );
}

export async function setFamilyEventRsvpFs(
  uid: string,
  eventId: string,
  status: FamilyEventRsvpStatus,
  note = '',
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const cleanEventId = clamp(eventId, 128);
  const cleanStatus = safeRsvpStatus(status);
  const cleanNote = clamp(note, 240);

  const userSnap = await getUserDocFresh(uid);
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const responderName =
    clamp(
      userDoc?.displayName ||
        `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` ||
        user.displayName ||
        'Family member',
      120,
    ) || 'Family member';

  const rsvpRef = doc(db, 'familyEvents', cleanEventId, 'rsvps', uid);
  const rsvpPath = `familyEvents/${cleanEventId}/rsvps/${uid}`;

  let existingSnap: DocumentSnapshot | null = null;
  try {
    existingSnap = await getDoc(rsvpRef);
  } catch {
    existingSnap = null;
  }

  try {
    if (existingSnap && existingSnap.exists()) {
      await updateDoc(rsvpRef, {
        responderName,
        status: cleanStatus,
        note: cleanNote,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(rsvpRef, {
        uid,
        numericId: toNumericId(uid),
        eventId: cleanEventId,
        responderName,
        status: cleanStatus,
        note: cleanNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existingSnap?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      rsvpPath,
    );
  }
}


