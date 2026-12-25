import type { User } from 'firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  resolveCoarseLocationCentroid,
  roundLat,
  roundLng,
  validateWardOrCommunityOriginText,
} from './coarse-geo.ts';
import type {
  AccessibleEventBranch,
  AccessibleWallBranch,
  AdminAccessLogEntry,
  BlockedRelativeRecord,
  BranchAuditAction,
  BranchAuditLogEntry,
  BranchPermissionLevel,
  BranchPermissionRecord,
  BranchScope,
  BranchWallComment,
  BranchWallFilterTab,
  BranchWallMediaType,
  BranchWallPost,
  BranchWallPostType,
  BranchWallReaction,
  BranchWallReactionType,
  BranchWallReport,
  BranchWallReportReason,
  BranchWallTaggableCandidate,
  BranchWallTaggedPerson,
  ChildGuardianRole,
  ChildHandoverStatus,
  ChildHandoverSummary,
  ChildProfileRecord,
  ChildRelationshipToGuardian,
  CommunityConnectionType,
  CommunityCounterLedger,
  CommunityDirectoryEntry,
  CommunityDirectoryEntryKind,
  CommunityDirectoryListingFields,
  CommunityDiscovery,
  CommunityDispute,
  CommunityDisputeAlternativeAccount,
  CommunityDisputeAuditEntry,
  CommunityDisputeOutcome,
  CommunityDisputeStatus,
  CommunityDisputeTargetType,
  CommunityHeritageLink,
  CommunityInvite,
  CommunityJoinMode,
  CommunityMemberType,
  CommunityMembership,
  CommunityMembershipSummary,
  CommunityNamedStewardCard,
  CommunityNotice,
  CommunityNoticeCategory,
  CommunityNoticeModerationState,
  CommunityNoticeReport,
  CommunityNoticeReportReason,
  CommunityNoticeStatus,
  CommunityPoll,
  CommunityPollOption,
  CommunityPollStatus,
  CommunityPollVote,
  CommunityPublicHeritageLink,
  CommunityPublicProfile,
  CommunityPublicVisibilitySettings,
  CommunityResource,
  CommunityResourceAskType,
  CommunityResourceKind,
  CommunityResourceStatus,
  CommunitySteward,
  CommunityStewardAction,
  CommunityStewardActionProposedData,
  CommunityStewardActionStatus,
  CommunityStewardActionType,
  CommunityStewardGroup,
  CommunityStewardRole,
  CommunityStewardStatus,
  CommunityTrustLabel,
  CommunityType,
  CommunityVerification,
  CommunityVerificationRecordType,
  CommunityVerificationTier,
  CommunityVouchAnomaly,
  CommunityVouchSignal,
  CommunityWithConnection,
  ConnectionLabelType,
  ConnectionRequestRecord,
  ConnectionRequestStatus,
  ConsentMethod,
  ConsentRecord,
  ConsentScope,
  DiscoverablePersonRecord,
  ElderConsentMethod,
  EnrichedConnectionItem,
  HeritageLinkKind,
  HeritageLinkLevel,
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
  OpportunityEnquiryPersona,
  OpportunityEnquiryRecord,
  OpportunityEnquiryStatus,
  OtherPersonProfileData,
  OwnedBranchContribution,
  PeopleSuggestionItem,
  PersonConnectionRecord,
  PersonProfileFieldKey,
  PersonProfileFieldVisibilityMap,
  PlaceConnectionType,
  PlaceFactCategory,
  PlaceFactConfidence,
  PlaceFactRecord,
  PlaceFactStatus,
  PlacePageData,
  PlaceTarget,
  PlaceWithConnection,
  ProfileAudienceLevel,
  ProfileSectionHeader,
  ProfileSectionKey,
  ProfileSectionRecord,
  ProfileVerificationStatus,
  PublicOpportunityRecord,
  PublicPlaceRecord,
  RelationshipConfidence,
  RelationshipType,
  Release2Community,
  Release2CommunityKind,
  Release2CommunityStatus,
  SharedBranchMemberRecord,
  SharedBranchSummary,
  SharingAuditEntry,
  SingleBranchScope,
  StewardEvidenceFile,
  StewardInviteRecord,
  StewardInviteStatus,
  StewardRefereeRecord,
  StewardRefereeStatus,
  StewardRequestCommunityKind,
  StewardRequestKind,
  StewardRequestRecord,
  StewardRequestStatus,
  StewardRequestTimelineEntry,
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
  buildCommunitySearchTerms,
  doesPrimaryHomePlaceMatchCommunity,
  formatHomePlaceSummary,
  isEligiblePrimaryHomePlace,
  resolvePrimaryHomePlace,
} from './community-search.ts';
import {
  DEFAULT_AVATAR_STYLE,
  isValidAvatarUrlString,
  normalizeAvatarStyle,
  type AvatarStyle,
} from './avatar-presets.ts';
import {
  getEighteenthBirthdayDate,
  isAtLeast18Ymd,
  isUnder18Ymd,
  isValidIsoYmd,
} from './age-utils.ts';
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
  computeAdminCommunityRatioRows,
  getInternalMetricsFs,
  getUtcIsoWeekInfo,
  reconcileInternalMetricsBaselineFs,
  BOOTSTRAP_ADMIN_EMAIL,
  recordAccountDeletedMetricFs,
  recordActiveFamilyThisWeekFs,
  recordCommunityActivatedMetricFs,
  recordCommunityProposedMetricFs,
  recordDirectoryListingDeltaMetricFs,
  recordDisputeClosedMetricFs,
  recordDisputeOpenedMetricFs,
  recordEngagementMetricFs,
  recordHomePlaceTransitionMetricFs,
  recordInvitationAcceptedMetricFs,
  recordInvitationSentMetricFs,
  recordJoinRequestApprovedMetricFs,
  recordModerationTicketFs,
  recordNewUserMetricFs,
  recordReturningUserIfEligibleFs,
  recordStewardAppointedMetricFs,
  userHasHomePlaceSet,
} from './internal-metrics.ts';

export { computeAdminCommunityRatioRows, getInternalMetricsFs };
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
  const hasVerifiedPhone = typeof user.phoneNumber === 'string' && user.phoneNumber.trim().length > 0;
  if (!user.emailVerified && !hasVerifiedPhone) {
    throw new Error('Verify your email address or mobile number before saving or modifying records.');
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

/**
 * Single source of truth for platform admin checks (matches firestore.rules hasAdminClaim):
 * verified bootstrap admin email OR presence of /admins/{uid}.
 * Never trusts users/{uid}.role for authorization.
 */
export async function isCurrentUserPlatformAdminFs(fbUser?: User | null): Promise<boolean> {
  const user = fbUser ?? auth.currentUser;
  if (!user || !user.emailVerified) return false;
  if (isBootstrapAdminUser(user)) return true;
  if (!isValidSafeDocId(user.uid)) return false;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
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
  primaryHomePlaceId?: string;
  avatarUrl?: string;
  avatarStyle?: AvatarStyle;
  visibility: VisibilitySetting;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  onboardingCompleted: boolean;
  alertsEnabled: boolean;
  suggestMeToPeople?: boolean;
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
  'primaryHomePlaceId',
  'avatarUrl',
  'avatarStyle',
  'visibility',
  'role',
  'status',
  'onboardingCompleted',
  'alertsEnabled',
  'suggestMeToPeople',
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
  return getDoc(ref);
}

async function getUserDocFast(uid: string): Promise<DocumentSnapshot> {
  const ref = doc(db, 'users', uid);
  try {
    const cached = await getDocFromCache(ref);
    if (cached.exists()) return cached;
  } catch {
    // Fall back to standard Firestore read when not yet cached locally
  }
  return getDoc(ref);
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

  if (
    'primaryHomePlaceId' in rawExisting &&
    (typeof rawExisting.primaryHomePlaceId !== 'string' || rawExisting.primaryHomePlaceId.length > 128)
  ) {
    patch.primaryHomePlaceId =
      typeof rawExisting.primaryHomePlaceId === 'string'
        ? rawExisting.primaryHomePlaceId.slice(0, 128)
        : '';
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
    const validFv =
      isPlainRecord(fv) &&
      Object.keys(fv).length === PROFILE_FIELD_KEYS.length &&
      PROFILE_FIELD_KEYS.every((k) => fv[k] === 'private' || fv[k] === 'kin' || fv[k] === 'community');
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
      rawExisting.avatarUrl.length > 160000 ||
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
    if (
      !isPlainRecord(fv) ||
      Object.keys(fv).length !== PROFILE_FIELD_KEYS.length ||
      !PROFILE_FIELD_KEYS.every((k) => fv[k] === 'private' || fv[k] === 'kin' || fv[k] === 'community')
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
      mergedDoc.avatarUrl.length > 160000 ||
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
  isMinorChild?: boolean;
  childProfileId?: string;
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
  allowedKinUids?: string[];
  allowedCommunityIds?: string[];
  lastKinInviteId?: string;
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
  inviteeUid?: string;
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
  ownerGender?: string;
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
  scope: ConsentScope;
  purpose: string;
  method: ConsentMethod;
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

interface BranchWallPostDoc {
  id: string;
  numericId: number;
  branchKey: string;
  branchOwnerUid: string;
  branchOwnerName: string;
  branchId: string;
  branchScope: SingleBranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  authorUid: string;
  authorName: string;
  postType: BranchWallPostType;
  mediaType: BranchWallMediaType;
  contentType: string;
  fileSize: number;
  storagePath: string;
  body: string;
  taggedPeople: BranchWallTaggedPerson[];
  createdAt: unknown;
  updatedAt: unknown;
}

interface BranchWallCommentDoc {
  id: string;
  numericId: number;
  branchKey: string;
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt: unknown;
  updatedAt: unknown;
}

interface BranchWallReactionDoc {
  uid: string;
  numericId: number;
  branchKey: string;
  postId: string;
  responderName: string;
  reactionType: BranchWallReactionType;
  createdAt: unknown;
  updatedAt: unknown;
}

interface BranchWallReportDoc {
  id: string;
  numericId: number;
  branchKey: string;
  postId: string;
  reporterUid: string;
  reporterName: string;
  reason: BranchWallReportReason;
  details: string;
  status: 'open';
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
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return [];
  }
  const path = `users/${uid}/${subcollectionName}`;
  try {
    const q = query(
      collection(db, 'users', uid, subcollectionName),
      where('ownerUid', '==', uid),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as T);
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return [];
    }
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

interface UserFieldVisibilityDoc {
  id: string;
  numericId: number;
  ownerUid: string;
  level: FieldVisibilityLevel;
  updatedAt: unknown;
}

function mergeFieldVisibilityFromSubcollectionAndLegacy(
  subcollectionDocs: UserFieldVisibilityDoc[],
  legacyFieldVisibility: unknown,
  legacyVisibility?: VisibilitySetting | null,
): PersonProfileFieldVisibilityMap {
  const base = normalizeFieldVisibility(
    isPlainRecord(legacyFieldVisibility)
      ? (legacyFieldVisibility as Partial<Record<PersonProfileFieldKey, string | null | undefined>>)
      : null,
    legacyVisibility,
  );
  if (subcollectionDocs.length === 0) return base;
  const validKeys = new Set<string>(PROFILE_FIELD_KEYS);
  const result: PersonProfileFieldVisibilityMap = { ...base };
  for (const item of subcollectionDocs) {
    if (validKeys.has(item.id)) {
      result[item.id as PersonProfileFieldKey] = safeFieldVisibilityLevel(item.level);
    }
  }
  return result;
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

async function syncUserFieldVisibilitySubcollectionFs(
  uid: string,
  nextMap: PersonProfileFieldVisibilityMap,
): Promise<PersonProfileFieldVisibilityMap> {
  const path = `users/${uid}/fieldVisibility`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'fieldVisibility'), where('ownerUid', '==', uid)),
    );
    const existingById = new Map<string, (typeof existingSnap.docs)[number]>();
    for (const d of existingSnap.docs) {
      existingById.set(d.id, d);
    }

    const batch = writeBatch(db);
    let opCount = 0;

    for (const key of PROFILE_FIELD_KEYS) {
      const desiredLevel = safeFieldVisibilityLevel(nextMap[key]);
      const existingDoc = existingById.get(key);
      const raw = existingDoc?.data() as Partial<UserFieldVisibilityDoc> | undefined;
      const canUpdateInPlace =
        Boolean(existingDoc) &&
        raw?.id === key &&
        raw?.ownerUid === uid &&
        typeof raw?.numericId === 'number' &&
        Number.isSafeInteger(raw.numericId) &&
        raw.numericId >= 1;

      if (canUpdateInPlace && existingDoc) {
        if (raw?.level !== desiredLevel) {
          batch.update(existingDoc.ref, {
            level: desiredLevel,
            updatedAt: serverTimestamp(),
          });
          opCount += 1;
        }
      } else {
        batch.set(doc(db, 'users', uid, 'fieldVisibility', key), {
          id: key,
          numericId: toNumericId(`fv_${key}`),
          ownerUid: uid,
          level: desiredLevel,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
    return nextMap;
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

async function listConfirmedCommunityIdsForProfileFs(uid: string): Promise<string[]> {
  const cids = new Set<string>();
  try {
    const snap = await getDocs(
      query(collectionGroup(db, 'memberships'), where('personUid', '==', uid), limit(50)),
    );
    for (const d of snap.docs) {
      const data = d.data() as { status?: unknown; communityId?: unknown };
      if (data.status === 'confirmed' && typeof data.communityId === 'string' && isValidSafeDocId(data.communityId)) {
        cids.add(data.communityId);
        if (cids.size >= 10) break;
      }
    }
    return Array.from(cids);
  } catch {
    const consentDocs = await listOwnerSubcollection<ConsentRecordDoc>(uid, 'consentRecords').catch(
      () => [] as ConsentRecordDoc[],
    );
    for (const c of consentDocs) {
      if (
        c.scope === 'community_membership' &&
        c.status === 'active' &&
        c.storyId &&
        isValidSafeDocId(c.storyId)
      ) {
        const memSnap = await getDoc(doc(db, 'communities', c.storyId, 'memberships', uid)).catch(() => null);
        if (memSnap && memSnap.exists()) {
          const data = memSnap.data() as { status?: unknown };
          if (data.status === 'confirmed') {
            cids.add(c.storyId);
            if (cids.size >= 10) break;
          }
        }
      }
    }
    return Array.from(cids);
  }
}

async function getSharedProfileAudienceListsFs(
  uid: string,
  effectiveDocVisibility: VisibilitySetting,
): Promise<{ allowedKinUids: string[]; allowedCommunityIds: string[] }> {
  const [{ blockedUids }, members, permsSnap, sharedBranchLinks] = await Promise.all([
    getBlockedLookupSetsFs(uid).catch(() => ({
      blockedUids: new Set<string>(),
      blockedEmailsLower: new Set<string>(),
      blockedMemberIds: new Set<string>(),
    })),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers').catch(() => [] as FamilyMemberDoc[]),
    getDocs(query(collection(db, 'branchPermissions'), where('ownerUid', '==', uid))).catch(() => null),
    getSharedBranchFamilyLinksFs(uid).catch(
      () => new Map<string, { ownerName: string; branchLabel: string }>(),
    ),
  ]);

  const kinSet = new Set<string>();
  for (const m of members) {
    if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
    const linked = (m.linkedUid || '').trim();
    if (linked && linked !== uid && isValidSafeDocId(linked) && !blockedUids.has(linked)) {
      kinSet.add(linked);
    }
    if (kinSet.size >= 100) break;
  }

  if (permsSnap && kinSet.size < 100) {
    for (const pDoc of permsSnap.docs) {
      const perm = pDoc.data() as Partial<BranchPermissionDoc>;
      const grantee = (perm.granteeUid || '').trim();
      if (
        perm.status === 'active' &&
        grantee &&
        grantee !== uid &&
        isValidSafeDocId(grantee) &&
        !blockedUids.has(grantee)
      ) {
        kinSet.add(grantee);
        if (kinSet.size >= 100) break;
      }
    }
  }

  if (sharedBranchLinks.size > 0 && kinSet.size < 100) {
    for (const branchUid of sharedBranchLinks.keys()) {
      if (branchUid && branchUid !== uid && isValidSafeDocId(branchUid) && !blockedUids.has(branchUid)) {
        kinSet.add(branchUid);
        if (kinSet.size >= 100) break;
      }
    }
  }

  const allowedCommunityIds =
    effectiveDocVisibility === 'public'
      ? (await listConfirmedCommunityIdsForProfileFs(uid)).slice(0, 10)
      : [];

  return {
    allowedKinUids: Array.from(kinSet),
    allowedCommunityIds,
  };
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
  const [places, traitDocs, highlightDocs, fieldVisDocs] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places').catch(() => [] as PlaceDoc[]),
    listOwnerSubcollection<UserTraitDoc>(uid, 'traits').catch(() => [] as UserTraitDoc[]),
    listOwnerSubcollection<UserLifeHighlightDoc>(uid, 'lifeHighlights').catch(
      () => [] as UserLifeHighlightDoc[],
    ),
    listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
      () => [] as UserFieldVisibilityDoc[],
    ),
  ]);
  const fv = mergeFieldVisibilityFromSubcollectionAndLegacy(
    fieldVisDocs,
    user.fieldVisibility,
    user.visibility,
  );
  const derivedVisibility = deriveProfileVisibilityFromFields(fv);
  const hasAnySharedField = PROFILE_FIELD_KEYS.some((key) => fv[key] !== 'private');
  const sharedPlaces = places.filter((p) => p.visibility === 'shared' || p.visibility === 'public');
  const effectiveTraits = mergeTraitsFromSubcollectionAndLegacy(traitDocs, user.traits);
  const effectiveHighlights = mergeHighlightsFromSubcollectionAndLegacy(
    highlightDocs,
    user.lifeHighlights,
  );

  // If every profile field is private AND effective visibility is private,
  // delete sharedProfiles/{uid} and its subcollections so nothing is exposed outside the owner account.
  const effectiveUserVisibility = fieldVisDocs.length > 0 ? derivedVisibility : user.visibility;
  if (!hasAnySharedField && effectiveUserVisibility === 'private') {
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
    : effectiveUserVisibility === 'private'
      ? 'shared'
      : effectiveUserVisibility;

  const { allowedKinUids, allowedCommunityIds } = await getSharedProfileAudienceListsFs(
    uid,
    effectiveDocVisibility,
  );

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
    avatarUrl: canSharePhoto && isValidAvatarUrlString(user.avatarUrl) ? clamp(user.avatarUrl, 160000) : '',
    avatarStyle: canSharePhoto ? normalizeAvatarStyle(user.avatarStyle) : DEFAULT_AVATAR_STYLE,
    visibility: effectiveDocVisibility,
    allowedKinUids,
    allowedCommunityIds,
    lastKinInviteId: '',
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
    const createBatch = writeBatch(db);
    createBatch.set(doc(db, 'users', uid), newUserDoc);
    if (emailLower) {
      createBatch.set(doc(db, 'users', uid, 'emailDeliveries', 'welcome'), {
        id: 'welcome',
        ownerUid: uid,
        status: 'pending',
        attemptCount: 0,
        idempotencyKey: `welcome-email-${uid}`,
        providerMessageId: '',
        lastError: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await createBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (!isBootstrap) {
    void recordNewUserMetricFs(uid);
  }
  await recordActivityEventFs(
    uid,
    'USER_CREATED',
    emailLower ? `Account created for ${emailLower}` : 'Account created with verified mobile number',
    'user',
  );

  try {
    const created = await getDoc(doc(db, 'users', uid));
    return created.data() as UserAccountDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function shouldTriggerWelcomeEmailFs(uid: string): Promise<boolean> {
  const path = `users/${uid}/emailDeliveries/welcome`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'emailDeliveries', 'welcome'));
    if (!snap.exists()) {
      // Existing user created before welcome-email tracking was enabled: never send retroactively.
      return false;
    }
    const data = snap.data() as {
      status?: string;
      attemptCount?: number;
      lastAttemptAt?: Timestamp | null;
    };
    if (data.status === 'sent') return false;
    const attempts = typeof data.attemptCount === 'number' ? data.attemptCount : 0;
    if (attempts >= 5) return false;
    if (data.status === 'sending' && data.lastAttemptAt) {
      const lastAttemptMs = data.lastAttemptAt.toMillis();
      if (Date.now() - lastAttemptMs < 2 * 60 * 1000) {
        return false;
      }
    }
    return data.status === 'pending' || data.status === 'failed' || data.status === 'sending';
  } catch (error) {
    console.warn(`Could not check welcome email delivery status at ${path}:`, error);
    return false;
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

  const [
    places,
    communities,
    familyMembers,
    activityEvents,
    traitDocs,
    highlightDocs,
    fieldVisDocs,
    isPlatformAdmin,
  ] =
    await Promise.all([
      listOwnerSubcollection<PlaceDoc>(uid, 'places'),
      listOwnerSubcollection<CommunityDoc>(uid, 'communities'),
      listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
      listOwnerSubcollection<ActivityEventDoc>(uid, 'activityEvents'),
      listOwnerSubcollection<UserTraitDoc>(uid, 'traits').catch(() => [] as UserTraitDoc[]),
      listOwnerSubcollection<UserLifeHighlightDoc>(uid, 'lifeHighlights').catch(
        () => [] as UserLifeHighlightDoc[],
      ),
      listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
        () => [] as UserFieldVisibilityDoc[],
      ),
      auth.currentUser?.uid === uid
        ? isCurrentUserPlatformAdminFs(auth.currentUser)
        : Promise.resolve(false),
    ]);
  const effectiveFieldVisibility = mergeFieldVisibilityFromSubcollectionAndLegacy(
    fieldVisDocs,
    userData.fieldVisibility,
    userData.visibility,
  );
  const effectiveVisibility =
    fieldVisDocs.length > 0 ? deriveProfileVisibilityFromFields(effectiveFieldVisibility) : userData.visibility;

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

  // Upgrade legacy sharedProfiles/{uid} documents missing explicit audience lists
  if (effectiveVisibility !== 'private' || PROFILE_FIELD_KEYS.some((k) => effectiveFieldVisibility[k] !== 'private')) {
    void getSharedProfileDocFresh(uid)
      .then((spSnap) => {
        if (!spSnap || !spSnap.exists()) {
          return syncSharedProfileFs(uid);
        }
        const spRaw = spSnap.data() as Partial<SharedProfileDoc>;
        if (!Array.isArray(spRaw.allowedKinUids) || !Array.isArray(spRaw.allowedCommunityIds)) {
          return syncSharedProfileFs(uid);
        }
        return undefined;
      })
      .catch(() => undefined);
  }

  return {
    isPlatformAdmin,
    user: {
      id: userData.numericId,
      uid: userData.uid,
      email: userData.email,
      displayName: userData.displayName || null,
      role: isPlatformAdmin ? 'admin' : 'user',
      status: userData.status,
      onboardingCompleted: userData.onboardingCompleted,
      primaryHomePlaceId: userData.primaryHomePlaceId || null,
      suggestMeToPeople: userData.suggestMeToPeople === true,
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
      fieldVisibility: effectiveFieldVisibility,
      currentResidenceSummary: userData.currentResidenceSummary || userData.currentCity || null,
      originSummary: userData.originSummary || null,
      avatarUrl: userData.avatarUrl || null,
      avatarStyle: userData.avatarStyle ? normalizeAvatarStyle(userData.avatarStyle) : DEFAULT_AVATAR_STYLE,
      visibility: effectiveVisibility,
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
    gender?: string | null;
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
  const hasVisibilityChange = data.fieldVisibility !== undefined || data.visibility !== undefined;
  let snap;
  let existingFieldVisDocs: UserFieldVisibilityDoc[] = [];
  try {
    const [userSnapRes, visDocsRes] = await Promise.all([
      getUserDocFast(uid),
      hasVisibilityChange
        ? listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
            () => [] as UserFieldVisibilityDoc[],
          )
        : Promise.resolve([] as UserFieldVisibilityDoc[]),
    ]);
    snap = userSnapRes;
    existingFieldVisDocs = visDocsRes;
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

  const currentFieldVisibility = mergeFieldVisibilityFromSubcollectionAndLegacy(
    existingFieldVisDocs,
    current.fieldVisibility,
    current.visibility,
  );
  const currentEffectiveVisibility =
    existingFieldVisDocs.length > 0
      ? deriveProfileVisibilityFromFields(currentFieldVisibility)
      : current.visibility;

  let nextFieldVisibility: PersonProfileFieldVisibilityMap = { ...currentFieldVisibility };
  let nextDerivedVisibility: VisibilitySetting = currentEffectiveVisibility;
  if (hasVisibilityChange) {
    if (data.fieldVisibility) {
      for (const key of PROFILE_FIELD_KEYS) {
        if (data.fieldVisibility[key] !== undefined) {
          nextFieldVisibility[key] = safeFieldVisibilityLevel(data.fieldVisibility[key]);
        }
      }
      nextDerivedVisibility = deriveProfileVisibilityFromFields(nextFieldVisibility);
    } else if (data.visibility !== undefined) {
      nextDerivedVisibility = safeVisibility(data.visibility);
      if (nextDerivedVisibility === 'private') {
        nextFieldVisibility = { ...DEFAULT_PROFILE_FIELD_VISIBILITY };
      }
    }
  }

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
    if (data.gender !== undefined) {
      payload.gender = safeGender(data.gender);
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

    if (hasVisibilityChange) {
      if ('fieldVisibility' in rawDoc) {
        payload.fieldVisibility = deleteField();
      }
      if (nextDerivedVisibility !== docData.visibility) {
        payload.visibility = nextDerivedVisibility;
      }
    }

    if (data.avatarUrl !== undefined) {
      const cleanUrl = clamp(data.avatarUrl, 160000);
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
    const cleanUrl = clamp(data.avatarUrl, 160000);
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

  const previewPayload = buildProfileUpdates(rawCurrent, sanitizationPatch);
  const hasRootUserUpdates = Object.keys(previewPayload).some((k) => k !== 'updatedAt');

  const primaryWrites: Array<Promise<unknown>> = [];
  if (hasVisibilityChange) {
    primaryWrites.push(syncUserFieldVisibilitySubcollectionFs(uid, nextFieldVisibility));
  }
  if (data.traits !== undefined) {
    primaryWrites.push(syncUserTraitsSubcollectionFs(uid, data.traits));
  }
  if (data.lifeHighlights !== undefined) {
    primaryWrites.push(syncUserLifeHighlightsSubcollectionFs(uid, data.lifeHighlights));
  }
  const rootUpdatePromise = hasRootUserUpdates
    ? updateUsersDocWithHealingFs(
        uid,
        'updateUserProfileFs',
        buildProfileUpdates,
        rawCurrent,
        sanitizationPatch,
      )
    : Promise.resolve({} as Record<string, unknown>);
  primaryWrites.push(rootUpdatePromise);

  await Promise.all(primaryWrites);
  const updates = await rootUpdatePromise;

  const homePlaceFieldsChanged =
    data.originSummary !== undefined ||
    data.currentResidenceSummary !== undefined ||
    data.currentCity !== undefined;
  if (homePlaceFieldsChanged) {
    void listOwnerSubcollection<PlaceDoc>(uid, 'places')
      .then((existingPlacesForHomeCheck) => {
        const hadHomePlace = userHasHomePlaceSet(existingPlacesForHomeCheck, current);
        const hasHomePlace = userHasHomePlaceSet(existingPlacesForHomeCheck, {
          originSummary: String(('originSummary' in updates ? updates.originSummary : current.originSummary) || ''),
          currentResidenceSummary: String(
            ('currentResidenceSummary' in updates ? updates.currentResidenceSummary : current.currentResidenceSummary) || '',
          ),
        });
        return recordHomePlaceTransitionMetricFs(uid, hadHomePlace, hasHomePlace);
      })
      .catch(() => undefined);
  }

  void syncSharedProfileFs(uid).catch(() => undefined);
  if (hasVisibilityChange || data.avatarUrl !== undefined || data.avatarStyle !== undefined) {
    void syncMyDiscoverablePersonFs(uid).catch(() => undefined);
  }
  if (data.gender !== undefined || data.firstName !== undefined || data.lastName !== undefined) {
    void syncAllOwnerSharedBranchesFs(uid).catch(() => undefined);
  }
  if (
    data.birthDate !== undefined ||
    data.anniversaryDate !== undefined ||
    data.firstName !== undefined ||
    data.lastName !== undefined ||
    hasVisibilityChange
  ) {
    void syncAutoRecurringEventsFs(uid).catch(() => undefined);
  }

  const appliedFieldVisibility = hasVisibilityChange ? nextFieldVisibility : currentFieldVisibility;
  const appliedVisibility = hasVisibilityChange ? nextDerivedVisibility : currentEffectiveVisibility;

  const activityTasks: Array<Promise<unknown>> = [
    recordActivityEventFs(uid, 'PROFILE_UPDATED', 'Personal profile information updated', 'profile'),
  ];
  if (hasVisibilityChange) {
    for (const fieldKey of PROFILE_FIELD_KEYS) {
      const prevLevel = currentFieldVisibility[fieldKey];
      const nextLevel = appliedFieldVisibility[fieldKey];
      if (prevLevel !== nextLevel) {
        activityTasks.push(
          recordActivityEventFs(
            uid,
            'PROFILE_FIELD_VISIBILITY_UPDATED',
            `Changed "${PROFILE_FIELD_LABELS[fieldKey]}" privacy from ${formatFieldVisibilityLabel(prevLevel)} to ${formatFieldVisibilityLabel(nextLevel)}.`,
            'profile',
            {
              scope: `field_${fieldKey}`,
              previous: prevLevel,
              selected: nextLevel,
            },
          ),
        );
      }
    }
    if (appliedVisibility !== currentEffectiveVisibility && !data.fieldVisibility) {
      activityTasks.push(
        recordActivityEventFs(
          uid,
          'PROFILE_SHARING_PREFERENCE_UPDATED',
          'Profile sharing preference changed',
          'profile',
          {
            scope: 'profile_details_through_family_connections',
            previous: currentEffectiveVisibility,
            selected: appliedVisibility,
          },
        ),
      );
    }
  }
  void Promise.all(activityTasks).catch(() => undefined);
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
  const cleanUrl = clamp(input.avatarUrl, 160000);
  if (!isValidAvatarUrlString(cleanUrl)) {
    throw new Error('Invalid profile picture reference.');
  }

  await updateUserAccountFieldsFs(uid, {
    avatarUrl: cleanUrl,
    avatarStyle: normalizeAvatarStyle(input.avatarStyle),
  });

  await syncSharedProfileFs(uid);
  void syncMyDiscoverablePersonFs(uid).catch(() => undefined);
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
    docId: p.id,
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

export async function setPrimaryHomePlaceFs(uid: string, placeDocId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanPlaceId = clamp(placeDocId, 128);
  if (!isValidSafeDocId(cleanPlaceId)) {
    throw new Error('Invalid place identifier.');
  }

  const placeRef = doc(db, 'users', uid, 'places', cleanPlaceId);
  let placeSnap;
  try {
    placeSnap = await getDoc(placeRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, placeRef.path);
  }
  if (!placeSnap.exists()) {
    throw new Error('Selected home place could not be found.');
  }
  const place = placeSnap.data() as PlaceDoc;
  if (place.connectionType === 'residence') {
    throw new Error('Residence places stay separate. Pick an origin, ancestral, or birthplace record as your primary home place.');
  }

  let userSnap;
  try {
    userSnap = await getUserDocFresh(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }
  if (!userSnap.exists()) {
    throw new Error('Account profile not found.');
  }
  const rawExisting = userSnap.data() as Record<string, unknown>;
  const sanitizationPatch = buildUserAccountSanitizationPatch(
    rawExisting,
    auth.currentUser,
    uid,
    userSnap.metadata?.hasPendingWrites,
  );

  await updateUsersDocWithHealingFs(
    uid,
    'setPrimaryHomePlaceFs',
    (_doc, sanPatch) => ({
      ...sanPatch,
      primaryHomePlaceId: cleanPlaceId,
      updatedAt: serverTimestamp(),
    }),
    rawExisting,
    sanitizationPatch,
  );

  await recordActivityEventFs(
    uid,
    'PRIMARY_HOME_PLACE_UPDATED',
    `Set primary home place to ${place.name}, ${place.country}`,
    'place_connection',
  );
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

  void syncSharedProfileFs(uid).catch(() => undefined);
  void recordActivityEventFs(uid, 'PLACE_ADDED', `Added place connection: ${cleanName}, ${cleanCountry} (${humanLabel})`, 'place').catch(() => undefined);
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

  void syncSharedProfileFs(uid).catch(() => undefined);
  if (data.visibility && data.visibility !== existing.visibility) {
    void recordActivityEventFs(
      uid,
      'PLACE_SHARING_PREFERENCE_UPDATED',
      `Place sharing changed for ${cleanName}, ${cleanCountry} (${existing.visibility} → ${nextVisibility})`,
      'place_connection',
      {
        scope: 'place_connection',
        previous: existing.visibility,
        selected: nextVisibility,
      },
    ).catch(() => undefined);
  }
  void recordActivityEventFs(uid, 'PLACE_UPDATED', `Updated place connection: ${cleanName}, ${cleanCountry}`, 'place').catch(() => undefined);
}

export async function removePlaceConnectionFs(uid: string, connectionId: number): Promise<void> {
  requireVerifiedCurrentUser();
  const [places, userSnap] = await Promise.all([
    listOwnerSubcollection<PlaceDoc>(uid, 'places'),
    getUserDocFast(uid).catch(() => null),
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

  void syncSharedProfileFs(uid).catch(() => undefined);
  void recordActivityEventFs(uid, 'PLACE_REMOVED', 'Removed place connection', 'place').catch(() => undefined);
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
  const [memberDocs, blockedSets] = await Promise.all([
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
    getBlockedLookupSetsFs(uid),
  ]);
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
    const isBlockedByViewer = Boolean(
      (m.linkedUid && blockedSets.blockedUids.has(m.linkedUid)) ||
        blockedSets.blockedMemberIds.has(m.id),
    );
    const isMinorMember = Boolean(m.isMinorChild) || isUnder18Ymd(m.birthDate);
    let sharedProfile: SharedProfileDoc | null = null;
    if (m.linkedUid && m.linkedUid !== uid && !isBlockedByViewer && !isMinorMember) {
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
        // Non-shared profiles with 'private' docs or blocked viewers deny cross-user read cleanly
        const msg = error instanceof Error ? error.message.toLowerCase() : '';
        if (!msg.includes('permission') && !msg.includes('insufficient')) {
          handleFirestoreError(error, OperationType.GET, spPath);
        }
      }
    }

    let isLinkedAccount = Boolean(m.linkedUid);
    if (isLinkedAccount && m.linkedUid && m.linkedUid !== uid && !sharedProfile) {
      const accountDeleted = await isLinkedMemberAccountDeletedFs(uid, m.id, m.linkedUid);
      if (accountDeleted) {
        isLinkedAccount = false;
        void unlinkDeletedFamilyMemberFs(uid, m.id);
      }
    }
    const effectiveLinkedUid = isLinkedAccount ? m.linkedUid : '';
    const canViewSharedDetails = !isBlockedByViewer && (isLinkedAccount ? Boolean(sharedProfile) : !m.isLiving);
    const effectiveGender =
      isLinkedAccount && sharedProfile?.gender && sharedProfile.gender !== 'unspecified'
        ? sharedProfile.gender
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

    const canSeePhoto = !isBlockedByViewer && !isMinorMember && Boolean(sharedProfile && spFv && spFv.photo !== 'private');
    const canSeeOrigin = !isBlockedByViewer && (isLinkedAccount
      ? Boolean(sharedProfile && spFv && spFv.originSummary !== 'private')
      : !m.isLiving);
    const canSeeCity = !isBlockedByViewer && !isMinorMember && Boolean(sharedProfile && spFv && spFv.currentCity !== 'private');

    const canSeeSharedTraits = !isBlockedByViewer && !isMinorMember && Boolean(sharedProfile && spFv && spFv.traits !== 'private');
    const canSeeSharedHighlights = !isBlockedByViewer && !isMinorMember && Boolean(
      sharedProfile && spFv && spFv.lifeHighlights !== 'private',
    );
    let sharedTraits: UserTraitSelection[] = [];
    let sharedHighlights: LifeHighlightItem[] = [];
    if (
      !isBlockedByViewer &&
      !isMinorMember &&
      m.linkedUid &&
      m.linkedUid !== uid &&
      sharedProfile &&
      (canSeeSharedTraits || canSeeSharedHighlights)
    ) {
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
      isMinorChild: isMinorMember,
      isBlockedByViewer,
      childProfileId: m.childProfileId || null,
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
      isMinorChild: Boolean(member.isMinorChild),
      isBlockedByViewer: Boolean(member.isBlockedByViewer),
      childProfileId: member.childProfileId || null,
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
  void recordActivityEventFs(
    uid,
    'FAMILY_MEMBER_ADDED',
    `Added ${isLiving ? '' : 'late '}family connection: ${firstName} ${lastName} (${anchorRel}, ${confidence})`,
    'person',
  ).catch(() => undefined);
  void syncAllOwnerSharedBranchesFs(uid).catch(() => undefined);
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
  void recordActivityEventFs(uid, 'RELATIONSHIP_UPDATED', `Updated relationship #${target.numericId}`, 'relationship').catch(() => undefined);
  void syncAllOwnerSharedBranchesFs(uid).catch(() => undefined);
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

  void recordActivityEventFs(uid, 'RELATIONSHIP_REMOVED', 'Removed family connection', 'relationship').catch(() => undefined);
  void syncAllOwnerSharedBranchesFs(uid).catch(() => undefined);
  void syncSharedProfileFs(uid).catch(() => undefined);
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
  'inviteeUid',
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

  const hasValidInviteeUid =
    typeof raw.inviteeUid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(raw.inviteeUid);

  if ('shareMode' in raw) {
    if (raw.shareMode === 'account' && hasValidInviteeUid) {
      // Valid direct-account share mode; keep as-is
    } else if (raw.shareMode !== 'email' && raw.shareMode !== 'link') {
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
  ownerGender?: string,
): Promise<void> {
  const safeBranchId = clamp(branchId, 48).replace(/[^a-zA-Z0-9_-]/g, '_') || 'all';
  const branchKey = `${ownerUid}__${safeBranchId}`;
  const branchRef = doc(db, 'sharedBranches', branchKey);

  let resolvedOwnerGender = ownerGender ? safeGender(ownerGender) : 'unspecified';
  if (resolvedOwnerGender === 'unspecified') {
    const ownerSnap = await getDoc(doc(db, 'users', ownerUid)).catch(() => null);
    if (ownerSnap && ownerSnap.exists()) {
      resolvedOwnerGender = safeGender((ownerSnap.data() as UserAccountDoc).gender);
    }
  }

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

  const branchMembers = filterMembersForBranch(allMembers, branchScope, branchRootPersonId).filter(
    (m) => !m.isMinorChild && !m.childProfileId && !isUnder18Ymd(m.birthDate),
  );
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
      ownerGender: resolvedOwnerGender,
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
      ownerGender: resolvedOwnerGender,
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
      linkedUid: m.linkedUid || '',
      firstName: clamp(m.firstName, 80) || 'Relative',
      lastName: clamp(maskedLastName, 80),
      gender: safeGender(m.gender || rawDoc?.gender),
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
  const [userSnap, branchSnap] = await Promise.all([
    getUserDocFast(ownerUid),
    getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', ownerUid))),
  ]);
  if (!userSnap.exists() || branchSnap.empty) return;
  const userDoc = userSnap.data() as UserAccountDoc;
  const ownerName = clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`, 120) || 'Branch Owner';
  const ownerGender = safeGender(userDoc.gender);
  await Promise.all(
    branchSnap.docs.map((d) => {
      const b = d.data() as SharedBranchDoc;
      return syncOwnerSharedBranchFs(
        ownerUid,
        ownerName,
        b.branchId,
        safeBranchScope(b.branchScope),
        b.branchRootPersonId || 0,
        b.branchLabel,
        ownerGender,
      ).catch(() => undefined);
    }),
  );
}

export interface CreatedFamilyInvitationResult {
  inviteCode: string;
  inviteId: string;
  inviteUrl: string;
  shareMode: InvitationShareMode;
  inviteeEmail?: string;
  inviteeUid?: string;
  branchId: string;
  branchLabel: string;
  permissionLevel: BranchPermissionLevel;
  inviterName: string;
  personName: string;
}

export async function createFamilyInvitationFs(
  uid: string,
  data: {
    personId?: number;
    inviteeEmail?: string;
    inviteeUid?: string;
    personNameOverride?: string;
    relationshipType?: string;
    shareMode?: InvitationShareMode;
    branchId?: string;
    branchScope?: BranchScope;
    branchRootPersonId?: number;
    branchLabel?: string;
    permissionLevel?: BranchPermissionLevel;
  },
): Promise<CreatedFamilyInvitationResult> {
  const user = requireVerifiedCurrentUser();
  const rawEmail = (data.inviteeEmail || '').trim().toLowerCase();
  const explicitInviteeUid = (data.inviteeUid || '').trim();

  const [members, blockedSets, userSnap] = await Promise.all([
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
    getBlockedLookupSetsFs(uid),
    getUserDocFast(uid),
  ]);
  if (rawEmail && blockedSets.blockedEmails.has(rawEmail)) {
    throw new Error('Remove this relative from your Hidden & Blocked list before sending an invitation.');
  }

  const personId = typeof data.personId === 'number' && data.personId > 0 ? data.personId : 0;
  let member: FamilyMemberDoc | undefined;
  if (personId > 0) {
    member = members.find((m) => m.numericId === personId);
    if (!member) {
      throw new Error('The selected family member could not be found in your tree.');
    }
    if (!member.isLiving) {
      throw new Error('Deceased family members cannot be invited to claim an account.');
    }
    if (member.isMinorChild || member.childProfileId || isUnder18Ymd(member.birthDate)) {
      throw new Error('Under-18 child profiles must use GeoSmart guardian-managed access, not a standard family invitation.');
    }
    if (blockedSets.blockedMemberIds.has(member.id)) {
      throw new Error('Remove this relative from your Hidden & Blocked list before sending an invitation.');
    }
  }

  const targetUid = member?.linkedUid || explicitInviteeUid;
  const shareMode: InvitationShareMode = targetUid
    ? 'account'
    : data.shareMode
      ? data.shareMode
      : rawEmail
        ? 'email'
        : 'link';

  if (shareMode === 'account') {
    if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
      throw new Error('Could not find the GeoSmart account for this relative.');
    }
    if (targetUid === uid) {
      throw new Error('You cannot share a branch with your own account.');
    }
    if (blockedSets.blockedUids.has(targetUid)) {
      throw new Error('Remove this relative from your Hidden & Blocked list before sending an invitation.');
    }
  } else if (shareMode === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254) {
      throw new Error('Enter a valid email address for the invited relative.');
    }
    if (user.email && rawEmail === user.email.trim().toLowerCase()) {
      throw new Error('You cannot invite your own email address.');
    }
  } else if (rawEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 254)) {
    throw new Error('Enter a valid email address or leave email blank to use a share link.');
  }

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
    : clamp(data.personNameOverride || branchLabel, 160);
  const logId = generateSafeId('blog');

  // Only supersede member.pendingInviteId for unclaimed members (not linked GeoSmart accounts,
  // so multiple branches can be shared concurrently with a linked relative without revoking each other).
  let supersededPendingInv: FamilyInvitationDoc | null = null;
  if (member && !member.linkedUid && member.pendingInviteId) {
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
  if (member && !member.linkedUid) {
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
    inviteeUid: shareMode === 'account' ? targetUid : '',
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
      targetUid: shareMode === 'account' ? targetUid : '',
      targetName: member || data.personNameOverride ? personName : rawEmail || 'Share link invitation',
      previousPermission: '',
      newPermission: permissionLevel,
      summary:
        shareMode === 'account'
          ? `Shared "${branchLabel}" directly with ${personName}'s GeoSmart account (${permissionLevel} permission).`
          : `Created ${shareMode === 'link' ? 'share-link' : 'email'} invitation for "${branchLabel}" with ${permissionLevel} permission${member || data.personNameOverride ? ` (${personName})` : ''}.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `familyInvitations/${inviteId}`);
  }

  void recordInvitationSentMetricFs(uid);

  void recordActivityEventFs(
    uid,
    'FAMILY_INVITATION_CREATED',
    shareMode === 'account'
      ? `Shared "${branchLabel}" directly with ${personName} (${permissionLevel} access)`
      : `Created invitation for "${branchLabel}" (${permissionLevel} access)`,
    'branch',
  ).catch(() => undefined);

  return {
    inviteCode: shareMode === 'link' ? inviteCode : '',
    inviteId,
    inviteUrl: shareMode === 'link' ? buildInvitationLink(inviteCode) : '',
    shareMode,
    inviteeEmail: shareMode === 'email' ? clamp(rawEmail, 254) : '',
    inviteeUid: shareMode === 'account' ? targetUid : '',
    branchId,
    branchLabel,
    permissionLevel,
    inviterName,
    personName,
  };
}

export async function createMultipleBranchInvitationsFs(
  uid: string,
  data: {
    branches: Array<{
      branchId: string;
      branchScope: BranchScope;
      branchRootPersonId: number;
      branchLabel: string;
    }>;
    personId?: number;
    memberHasLinkedAccount?: boolean;
    inviteeEmail?: string;
    inviteeUid?: string;
    personNameOverride?: string;
    relationshipType?: string;
    shareMode?: InvitationShareMode;
    permissionLevel: BranchPermissionLevel;
  },
): Promise<CreatedFamilyInvitationResult[]> {
  if (!data.branches || data.branches.length === 0) {
    throw new Error('Select at least one branch to share.');
  }
  return Promise.all(
    data.branches.map((branch, i) => {
      // For unclaimed tree members, only attach personId to the first branch so subsequent branches
      // don't overwrite/revoke member.pendingInviteId; for linked GeoSmart accounts, keep personId on all.
      const usePersonId =
        data.personId && data.personId > 0 && (data.memberHasLinkedAccount || i === 0)
          ? data.personId
          : undefined;
      return createFamilyInvitationFs(uid, {
        personId: usePersonId,
        inviteeEmail: data.inviteeEmail,
        inviteeUid: data.inviteeUid,
        personNameOverride: data.personNameOverride,
        relationshipType: data.relationshipType,
        shareMode: data.shareMode,
        branchId: branch.branchId,
        branchScope: branch.branchScope,
        branchRootPersonId: branch.branchRootPersonId,
        branchLabel: branch.branchLabel,
        permissionLevel: data.permissionLevel,
      });
    }),
  );
}

export async function getConnectedRelativesForSharingFs(
  uid: string,
): Promise<Array<{ uid: string; displayName: string; source: 'shared_with_me' | 'shared_by_me' }>> {
  requireVerifiedCurrentUser();
  const [sharedWithMeSnap, sharedByMeSnap, blockedSets] = await Promise.all([
    getDocs(query(collection(db, 'branchPermissions'), where('granteeUid', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'branchPermissions'), where('ownerUid', '==', uid))).catch(() => null),
    getBlockedLookupSetsFs(uid),
  ]);

  const byUid = new Map<string, { uid: string; displayName: string; source: 'shared_with_me' | 'shared_by_me' }>();

  if (sharedWithMeSnap) {
    for (const d of sharedWithMeSnap.docs) {
      const p = d.data() as BranchPermissionDoc;
      if (p.status !== 'active' || !p.ownerUid || p.ownerUid === uid || blockedSets.blockedUids.has(p.ownerUid)) {
        continue;
      }
      if (!byUid.has(p.ownerUid)) {
        byUid.set(p.ownerUid, {
          uid: p.ownerUid,
          displayName: p.ownerName || 'Connected relative',
          source: 'shared_with_me',
        });
      }
    }
  }

  if (sharedByMeSnap) {
    for (const d of sharedByMeSnap.docs) {
      const p = d.data() as BranchPermissionDoc;
      if (!p.granteeUid || p.granteeUid === uid || blockedSets.blockedUids.has(p.granteeUid)) {
        continue;
      }
      if (!byUid.has(p.granteeUid)) {
        byUid.set(p.granteeUid, {
          uid: p.granteeUid,
          displayName: p.granteeName || 'Connected relative',
          source: 'shared_by_me',
        });
      }
    }
  }

  return Array.from(byUid.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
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
      inviteeUid: inv.inviteeUid || '',
      inviteCode: null,
      shareMode: inv.shareMode || (inv.inviteeUid ? 'account' : inv.inviteeEmail ? 'email' : 'link'),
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
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) {
    return [];
  }
  const emailLower = email.trim().toLowerCase();
  const path = 'familyInvitations';
  const byId = new Map<string, FamilyInvitationDoc>();
  try {
    const [emailSnap, uidSnap] = await Promise.all([
      emailLower
        ? getDocs(query(collection(db, path), where('inviteeEmail', '==', emailLower)))
        : Promise.resolve(null),
      getDocs(query(collection(db, path), where('inviteeUid', '==', uid))),
    ]);
    if (emailSnap) {
      for (const d of emailSnap.docs) {
        byId.set(d.id, { ...(d.data() as FamilyInvitationDoc), id: d.id });
      }
    }
    for (const d of uidSnap.docs) {
      byId.set(d.id, { ...(d.data() as FamilyInvitationDoc), id: d.id });
    }
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }

  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return [];
  }
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  const now = Date.now();
  return Array.from(byId.values())
    .filter(
      (inv) =>
        inv.inviterUid !== uid &&
        !blockedUids.has(inv.inviterUid) &&
        inv.status === 'pending' &&
        tsToMs(inv.expiresAt) > now,
    )
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
}

export async function getKinshipDiscoverySuggestionsFs(
  uid: string,
): Promise<{ suggestions: KinshipDiscoveryMatch[]; emailVerified: boolean }> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) {
    return { suggestions: [], emailVerified: false };
  }

  const pending = await listReceivedPendingInvitations(fbUser.email || '', uid);
  return {
    emailVerified: true,
    suggestions: pending.map((inv) => ({
      invitationId: inv.numericId,
      inviteId: inv.id,
      personId: inv.memberNumericId,
      discoveredByUserId: toNumericId(inv.inviterUid),
      inviterUid: inv.inviterUid,
      discoveredByName: inv.inviterName || 'A GeoSmart member',
      suggestedRelationship: inv.relationshipType,
      suggestedGender: inv.gender === 'unspecified' ? null : inv.gender,
      personName: inv.personName,
      matchReason:
        inv.shareMode === 'account' || inv.inviteeUid === uid
          ? 'Shared directly with your GeoSmart account.'
          : 'A family branch invitation was sent to your verified email address.',
      totalFamilyInNetwork: inv.inviterFamilyCount,
      shareMode: inv.shareMode || (inv.inviteeUid ? 'account' : 'email'),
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
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  if (blockedUids.has(inv.inviterUid)) {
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
    inviterUid: inv.inviterUid,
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
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  if (blockedUids.has(inviteDoc.inviterUid)) {
    throw new Error('This invitation is no longer pending or has expired.');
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

  // For direct-account shares (shareMode === 'account'), the relative's tree record already has
  // linkedUid == uid, so skip updating familyMembers to allow accepting multiple concurrent branches.
  if (inviteDoc.memberId && inviteDoc.memberId !== 'branch_invite' && inviteDoc.shareMode !== 'account') {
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

  void Promise.all([
    syncSharedProfileFs(uid).catch(() => undefined),
    updateDoc(doc(db, 'sharedProfiles', inviteDoc.inviterUid), {
      allowedKinUids: arrayUnion(uid),
      lastKinInviteId: inviteDoc.id,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined),
    recordActivityEventFs(
      uid,
      'FAMILY_INVITATION_ACCEPTED',
      `Accepted invitation from ${inviteDoc.inviterName} for "${branchLabel}" (${permissionLevel})`,
      'branch',
    ).catch(() => undefined),
  ]);

  void recordInvitationAcceptedMetricFs(uid);
}

export async function claimDiscoveredPersonFs(uid: string, invitationNumericId: number): Promise<void> {
  const user = requireVerifiedCurrentUser();

  const pending = await listReceivedPendingInvitations(user.email || '', uid);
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

const deletedLinkedMemberCache = new Map<string, boolean>();
const unlinkingLinkedMemberSet = new Set<string>();
const deletedBranchGranteeCache = new Map<string, boolean>();
const reconciledOwnedBranchesSessionSet = new Set<string>();

async function isLinkedMemberAccountDeletedFs(
  ownerUid: string,
  memberId: string,
  linkedUid: string,
): Promise<boolean> {
  if (!linkedUid) return false;
  const checkId = `${ownerUid}__${memberId}__${linkedUid}`;
  if (deletedLinkedMemberCache.has(checkId)) {
    return deletedLinkedMemberCache.get(checkId)!;
  }
  try {
    // Firestore rule only allows this get() when resource == null AND !exists(/users/{linkedUid}).
    // Any active account or network error throws, guaranteeing zero false positives.
    await getDoc(doc(db, 'deletedAccountChecks', checkId));
    deletedLinkedMemberCache.set(checkId, true);
    return true;
  } catch {
    deletedLinkedMemberCache.set(checkId, false);
    return false;
  }
}

async function unlinkDeletedFamilyMemberFs(ownerUid: string, memberId: string): Promise<void> {
  const key = `${ownerUid}__${memberId}`;
  if (unlinkingLinkedMemberSet.has(key)) return;
  unlinkingLinkedMemberSet.add(key);
  try {
    await updateDoc(doc(db, 'users', ownerUid, 'familyMembers', memberId), {
      linkedUid: '',
      pendingInviteId: '',
      updatedAt: serverTimestamp(),
    });
    await syncAllOwnerSharedBranchesFs(ownerUid).catch(() => undefined);
  } catch {
    // Non-blocking best-effort cleanup
  }
}

async function isBranchGranteeAccountDeletedFs(permissionId: string): Promise<boolean> {
  if (deletedBranchGranteeCache.has(permissionId)) {
    return deletedBranchGranteeCache.get(permissionId)!;
  }
  try {
    // Firestore rule only allows this get() when resource == null AND !exists(/users/{granteeUid}).
    // Active accounts or transient errors throw, guaranteeing zero false positives.
    await getDoc(doc(db, 'deletedAccountChecks', permissionId));
    deletedBranchGranteeCache.set(permissionId, true);
    return true;
  } catch {
    deletedBranchGranteeCache.set(permissionId, false);
    return false;
  }
}

async function purgeDeletedBranchGranteePermissionFs(
  ownerUid: string,
  perm: BranchPermissionDoc,
): Promise<void> {
  const branchKey = `${perm.ownerUid}__${perm.branchId}`;
  const branchRef = doc(db, 'sharedBranches', branchKey);
  const branchSnap = await getDoc(branchRef).catch(() => null);
  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  if (branchSnap && branchSnap.exists()) {
    const lists = await computeBranchAccessLists(ownerUid, perm.branchId, {
      granteeUid: perm.granteeUid,
      status: 'revoked',
      permissionLevel: safePermissionLevel(perm.permissionLevel),
    });
    batch.update(branchRef, {
      viewerUids: lists.viewerUids,
      contributorUids: lists.contributorUids,
      editorUids: lists.editorUids,
      updatedAt: serverTimestamp(),
    });
  }
  batch.delete(doc(db, 'branchPermissions', perm.id));
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid,
      actorUid: ownerUid,
      actorName: perm.ownerName || 'Branch Owner',
      action: 'PERMISSION_REVOKED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      invitationId: perm.invitationId,
      permissionId: perm.id,
      targetUid: perm.granteeUid,
      targetName: perm.granteeName,
      previousPermission: safePermissionLevel(perm.permissionLevel),
      newPermission: '',
      summary: `Removed ${perm.granteeName}'s access on "${perm.branchLabel}" because their GeoSmart account was deleted.`,
    }),
  );
  try {
    await batch.commit();
  } catch {
    // Non-blocking best-effort cleanup
  }
}

export async function reconcileOwnedSharedBranchesFs(
  ownerUid: string,
  ownerMembers?: FamilyMemberWithPerson[],
): Promise<void> {
  if (!ownerUid || reconciledOwnedBranchesSessionSet.has(ownerUid)) return;
  reconciledOwnedBranchesSessionSet.add(ownerUid);
  try {
    await getOwnerBranchPermissionsFs(ownerUid).catch(() => [] as BranchPermissionRecord[]);

    const members = ownerMembers || (await getUserFamilyFs(ownerUid).catch(() => [] as FamilyMemberWithPerson[]));
    if (members.length === 0) return;

    const branchSnap = await getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', ownerUid)));
    if (branchSnap.empty) return;

    const memberByNumeric = new Map<number, FamilyMemberWithPerson>();
    for (const m of members) memberByNumeric.set(m.personId, m);

    const userSnap = await getDoc(doc(db, 'users', ownerUid));
    if (!userSnap.exists()) return;
    const userDoc = userSnap.data() as UserAccountDoc;
    const ownerName = clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`, 120) || 'Branch Owner';
    const ownerGender = safeGender(userDoc.gender);

    for (const bDoc of branchSnap.docs) {
      const b = bDoc.data() as SharedBranchDoc;
      const snapMembers = await getDocs(collection(db, 'sharedBranches', bDoc.id, 'members')).catch(() => null);
      if (!snapMembers) continue;
      let needsSync = safeGender(b.ownerGender) !== ownerGender && ownerGender !== 'unspecified';
      if (!needsSync) {
        for (const mDoc of snapMembers.docs) {
          if (!mDoc.id.startsWith('src_')) continue;
          const sm = mDoc.data() as SharedBranchMemberDoc;
          const current = memberByNumeric.get(sm.sourceMemberNumericId || sm.numericId);
          if (!current) continue;
          const expectedGender = safeGender(current.gender);
          const currentGender = safeGender(sm.gender);
          const expectedLinked = current.linkedUid || '';
          const currentLinked = sm.linkedUid || '';
          if ((currentGender === 'unspecified' && expectedGender !== 'unspecified') || currentLinked !== expectedLinked) {
            needsSync = true;
            break;
          }
        }
      }
      if (needsSync) {
        await syncOwnerSharedBranchFs(
          ownerUid,
          ownerName,
          b.branchId,
          safeBranchScope(b.branchScope),
          b.branchRootPersonId || 0,
          b.branchLabel,
          ownerGender,
        ).catch(() => undefined);
      }
    }
  } catch {
    // Non-blocking reconciliation
  }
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

  const activeDocs: BranchPermissionDoc[] = [];
  for (const p of docs) {
    const isDeleted = await isBranchGranteeAccountDeletedFs(p.id);
    if (isDeleted) {
      void purgeDeletedBranchGranteePermissionFs(uid, p);
      continue;
    }
    activeDocs.push(p);
  }

  return [...activeDocs]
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

  await syncSharedProfileFs(uid).catch(() => undefined);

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
      const [branchSnap, membersSnap, ownerProfileSnap] = await Promise.all([
        getDoc(doc(db, 'sharedBranches', branchKey)),
        getDocs(collection(db, 'sharedBranches', branchKey, 'members')),
        getDoc(doc(db, 'sharedProfiles', perm.ownerUid)).catch(() => null),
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

      const ownerProfile = ownerProfileSnap && ownerProfileSnap.exists()
        ? (ownerProfileSnap.data() as SharedProfileDoc)
        : null;
      let resolvedOwnerGender: string | null =
        (ownerProfile?.gender && ownerProfile.gender !== 'unspecified' ? ownerProfile.gender : null) ||
        (b.ownerGender && b.ownerGender !== 'unspecified' ? b.ownerGender : null);

      const linkedViewerMember = members.find((m) => m.linkedUid === uid);
      let viewerMemberNumericId: number | null =
        linkedViewerMember && linkedViewerMember.sourceMemberNumericId > 0
          ? linkedViewerMember.sourceMemberNumericId
          : null;
      if ((viewerMemberNumericId === null || !resolvedOwnerGender) && perm.invitationId) {
        try {
          const invSnap = await getDoc(doc(db, 'familyInvitations', perm.invitationId));
          if (invSnap.exists()) {
            const inv = invSnap.data() as FamilyInvitationDoc;
            if (viewerMemberNumericId === null && typeof inv.memberNumericId === 'number' && inv.memberNumericId > 0) {
              viewerMemberNumericId = inv.memberNumericId;
            }
            if (!resolvedOwnerGender && inv.inviterGender && inv.inviterGender !== 'unspecified') {
              resolvedOwnerGender = inv.inviterGender;
            }
          }
        } catch {
          // Best-effort lookup only
        }
      }

      summaries.push({
        branchKey,
        ownerUid: perm.ownerUid,
        ownerName: b.ownerName || perm.ownerName,
        ownerGender: resolvedOwnerGender,
        ownerAvatarUrl: ownerProfile?.avatarUrl || null,
        viewerMemberNumericId,
        branchId: perm.branchId,
        branchScope: safeBranchScope(b.branchScope || perm.branchScope),
        branchRootPersonId: b.branchRootPersonId || perm.branchRootPersonId || 0,
        branchLabel: b.branchLabel || perm.branchLabel,
        myPermission: safePermissionLevel(perm.permissionLevel),
        permissionId: perm.id,
        members,
        viewerUids: Array.isArray(b.viewerUids) ? b.viewerUids : [],
        updatedAt: tsToIso(b.updatedAt),
      });
    } catch {
      // Skip if access was just revoked mid-fetch
    }
  }

  return summaries.sort((a, b) => a.ownerName.localeCompare(b.ownerName));
}

export async function getOwnedBranchContributionsFs(
  ownerUid: string,
): Promise<OwnedBranchContribution[]> {
  requireVerifiedCurrentUser();
  const branchSnap = await getDocs(
    query(collection(db, 'sharedBranches'), where('ownerUid', '==', ownerUid)),
  ).catch((error) => handleFirestoreError(error, OperationType.LIST, 'sharedBranches'));

  const contributions: OwnedBranchContribution[] = [];
  for (const bDoc of branchSnap.docs) {
    const b = bDoc.data() as SharedBranchDoc;
    const branchKey = b.id || bDoc.id;
    try {
      const memSnap = await getDocs(collection(db, 'sharedBranches', branchKey, 'members'));
      for (const d of memSnap.docs) {
        const m = d.data() as SharedBranchMemberDoc;
        if (m.sourceMemberId || m.createdByUid === ownerUid) continue;
        contributions.push({
          branchKey,
          branchId: b.branchId || 'all',
          branchLabel: b.branchLabel || 'Whole Family Tree',
          member: {
            id: m.id || d.id,
            numericId: m.numericId || toNumericId(m.id || d.id),
            branchKey,
            ownerUid: m.ownerUid || ownerUid,
            sourceMemberId: m.sourceMemberId || '',
            sourceMemberNumericId: m.sourceMemberNumericId || 0,
            linkedUid: m.linkedUid || '',
            firstName: m.firstName,
            lastName: m.lastName || '',
            gender: m.gender || 'unspecified',
            isLiving: m.isLiving !== false,
            birthDate: m.birthDate || null,
            deathDate: m.deathDate || null,
            relationshipType: safeRelationship(m.relationshipType),
            relationshipConfidence: safeConfidence(m.relationshipConfidence),
            anchorPersonNumericId: m.anchorPersonNumericId || 0,
            anchorRelationshipType: safeRelationship(m.anchorRelationshipType || m.relationshipType),
            coAnchorPersonNumericId: m.coAnchorPersonNumericId || 0,
            originPlaceName: m.originPlaceName || '',
            originPlaceCountry: m.originPlaceCountry || '',
            notes: m.notes || '',
            createdByUid: m.createdByUid || '',
            createdByName: m.createdByName || 'Relative',
            updatedByUid: m.updatedByUid || '',
            updatedByName: m.updatedByName || 'Relative',
            createdAt: tsToIso(m.createdAt),
            updatedAt: tsToIso(m.updatedAt),
          },
        });
      }
    } catch (err) {
      console.warn(`Could not read shared branch members for ${branchKey}:`, err);
    }
  }

  return contributions.sort((a, b) =>
    (b.member.createdAt || '').localeCompare(a.member.createdAt || ''),
  );
}

export async function adoptOwnedBranchContributionFs(
  ownerUid: string,
  params: { branchKey: string; memberId: string },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const memberRef = doc(db, 'sharedBranches', params.branchKey, 'members', params.memberId);
  const [branchSnap, memberSnap, userSnap] = await Promise.all([
    getDoc(doc(db, 'sharedBranches', params.branchKey)),
    getDoc(memberRef),
    getDoc(doc(db, 'users', ownerUid)),
  ]);
  if (!branchSnap.exists()) throw new Error('Shared branch not found.');
  const branch = branchSnap.data() as SharedBranchDoc;
  if (branch.ownerUid !== ownerUid) throw new Error('Only the branch owner can save this entry to their tree.');
  if (!memberSnap.exists()) throw new Error('Relative entry was already removed.');
  const existing = memberSnap.data() as SharedBranchMemberDoc;
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const ownerName =
    clamp(
      userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Branch Owner',
      120,
    ) || 'Branch Owner';

  const anchorId = Math.max(0, Math.floor(Number(existing.anchorPersonNumericId) || 0));
  const ownMembers = await getUserFamilyFs(ownerUid);
  const validAnchorId =
    anchorId > 0 && ownMembers.some((m) => m.personId === anchorId) ? anchorId : 0;
  const effectiveRel = safeRelationship(
    validAnchorId > 0
      ? existing.anchorRelationshipType || existing.relationshipType
      : existing.relationshipType,
  );
  const resolvedLastName =
    clamp(existing.lastName, 80) || clamp(userDoc?.lastName, 80) || 'Family';

  await addFamilyMemberFs(ownerUid, {
    firstName: clamp(existing.firstName, 80) || 'Relative',
    lastName: resolvedLastName,
    gender: safeGender(existing.gender),
    isLiving: existing.isLiving !== false,
    birthDate: !existing.isLiving ? existing.birthDate || null : null,
    deathDate: !existing.isLiving ? existing.deathDate || null : null,
    relationshipType: effectiveRel,
    relationshipConfidence: safeConfidence(existing.relationshipConfidence),
    anchorPersonNumericId: validAnchorId,
    anchorRelationshipType: effectiveRel,
    originPlace:
      !existing.isLiving && (existing.originPlaceName || existing.originPlaceCountry)
        ? {
            name: existing.originPlaceName || '',
            country: existing.originPlaceCountry || '',
          }
        : undefined,
    notes: !existing.isLiving ? existing.notes || null : null,
  });

  const targetName = `${existing.firstName || ''} ${existing.lastName || ''}`.trim() || 'Relative';
  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.delete(memberRef);
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid,
      actorUid: ownerUid,
      actorName: ownerName,
      action: 'BRANCH_MEMBER_EDITED',
      branchId: branch.branchId || 'all',
      branchLabel: branch.branchLabel || 'Whole Family Tree',
      targetUid: existing.createdByUid || '',
      targetName,
      previousPermission: '',
      newPermission: '',
      summary: `${ownerName} saved ${targetName} (added by ${existing.createdByName || 'a relative'}) into their main family tree.`,
    }),
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedBranches/${params.branchKey}/members/${params.memberId}`);
  }
}

export async function dismissOwnedBranchContributionFs(
  ownerUid: string,
  params: { branchKey: string; memberId: string },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const memberRef = doc(db, 'sharedBranches', params.branchKey, 'members', params.memberId);
  const [branchSnap, memberSnap, userSnap] = await Promise.all([
    getDoc(doc(db, 'sharedBranches', params.branchKey)),
    getDoc(memberRef),
    getDoc(doc(db, 'users', ownerUid)),
  ]);
  if (!branchSnap.exists()) throw new Error('Shared branch not found.');
  const branch = branchSnap.data() as SharedBranchDoc;
  if (branch.ownerUid !== ownerUid) throw new Error('Only the branch owner can remove this entry.');
  if (!memberSnap.exists()) return;
  const existing = memberSnap.data() as SharedBranchMemberDoc;
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const ownerName =
    clamp(
      userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Branch Owner',
      120,
    ) || 'Branch Owner';
  const targetName = `${existing.firstName || ''} ${existing.lastName || ''}`.trim() || 'Relative';

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.delete(memberRef);
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid,
      actorUid: ownerUid,
      actorName: ownerName,
      action: 'BRANCH_MEMBER_REMOVED',
      branchId: branch.branchId || 'all',
      branchLabel: branch.branchLabel || 'Whole Family Tree',
      targetUid: existing.createdByUid || '',
      targetName,
      previousPermission: '',
      newPermission: '',
      summary: `${ownerName} removed ${targetName} (added by ${existing.createdByName || 'a relative'}) from "${branch.branchLabel || 'Whole Family Tree'}".`,
    }),
  );
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedBranches/${params.branchKey}/members/${params.memberId}`);
  }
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
    anchorPersonNumericId?: number;
    anchorRelationshipType?: RelationshipType;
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
  const anchorPersonNumericId = Math.max(0, Math.floor(Number(params.anchorPersonNumericId) || 0));
  const anchorRelationshipType = safeRelationship(params.anchorRelationshipType || relType);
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
    anchorPersonNumericId,
    anchorRelationshipType,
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
      summary: `${actorName} added ${firstName} ${safeLast}`.trim() + ` (${anchorRelationshipType}) to "${perm.branchLabel}".`,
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
    anchorPersonNumericId?: number;
    anchorRelationshipType?: RelationshipType;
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

  if (params.anchorPersonNumericId !== undefined) {
    updateFields.anchorPersonNumericId = Math.max(0, Math.floor(Number(params.anchorPersonNumericId) || 0));
  }
  if (params.anchorRelationshipType !== undefined) {
    updateFields.anchorRelationshipType = safeRelationship(params.anchorRelationshipType);
  }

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

export async function removeMemberFromSharedBranchFs(
  uid: string,
  params: {
    branchKey: string;
    permissionId: string;
    memberId: string;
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
    throw new Error('Edit permission is required to remove relatives you added to this branch.');
  }
  if (!memberSnap.exists()) throw new Error('Branch member not found.');
  const existing = memberSnap.data() as SharedBranchMemberDoc;
  if (existing.createdByUid !== uid || existing.sourceMemberId || existing.linkedUid) {
    throw new Error('You can only remove unlinked relatives that you added to this shared branch.');
  }

  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const actorName =
    clamp(
      userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Relative',
      120,
    ) || 'Relative';
  const targetName = `${existing.firstName || ''} ${existing.lastName || ''}`.trim() || 'Relative';

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'sharedBranches', params.branchKey, 'members', params.memberId));
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: perm.ownerUid,
      actorUid: uid,
      actorName,
      action: 'BRANCH_MEMBER_REMOVED',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      permissionId: perm.id,
      targetUid: uid,
      targetName,
      previousPermission: perm.permissionLevel,
      newPermission: perm.permissionLevel,
      summary: `${actorName} removed ${targetName} (an entry they added) from "${perm.branchLabel}".`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sharedBranches/${params.branchKey}/members/${params.memberId}`);
  }
}

export async function leaveSharedBranchFs(
  uid: string,
  params: {
    branchKey: string;
    permissionId: string;
    reason?: 'left' | 'account_deleted';
  },
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const [permSnap, userSnap] = await Promise.all([
    getDoc(doc(db, 'branchPermissions', params.permissionId)),
    getDoc(doc(db, 'users', uid)),
  ]);
  if (!permSnap.exists()) throw new Error('Branch permission record not found.');
  const perm = permSnap.data() as BranchPermissionDoc;
  if (perm.granteeUid !== uid || perm.status !== 'active') {
    throw new Error('This shared branch access is already inactive.');
  }

  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const actorName =
    clamp(
      userDoc?.displayName || `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` || user.displayName || 'Relative',
      120,
    ) || 'Relative';

  const logId = generateSafeId('blog');
  const batch = writeBatch(db);
  batch.update(doc(db, 'branchPermissions', params.permissionId), {
    status: 'revoked',
    revokedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'sharedBranches', params.branchKey), {
    viewerUids: arrayRemove(uid),
    contributorUids: arrayRemove(uid),
    editorUids: arrayRemove(uid),
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'branchAuditLogs', logId),
    buildBranchAuditPayload({
      logId,
      ownerUid: perm.ownerUid,
      actorUid: uid,
      actorName,
      action: 'BRANCH_LEFT',
      branchId: perm.branchId,
      branchLabel: perm.branchLabel,
      permissionId: perm.id,
      targetUid: uid,
      targetName: actorName,
      previousPermission: perm.permissionLevel,
      newPermission: '',
      summary:
        params.reason === 'account_deleted'
          ? `${actorName} left "${perm.branchLabel}" because their account was deleted.`
          : `${actorName} left "${perm.branchLabel}".`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sharedBranches/${params.branchKey}`);
  }
}

export async function getFamilyInvitationNotificationStateFs(
  uid: string,
): Promise<{ pendingCount: number; groupsPendingCount: number; hasUnreadActivity: boolean; alertsEnabled: boolean }> {
  const emptyState = {
    pendingCount: 0,
    groupsPendingCount: 0,
    hasUnreadActivity: false,
    alertsEnabled: true,
  };
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified) {
    return emptyState;
  }
  const userPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;
    handleFirestoreError(error, OperationType.GET, userPath);
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid || !userSnap.exists()) {
    return emptyState;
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
    if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;
    handleFirestoreError(error, OperationType.LIST, 'familyInvitations');
  }

  if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;

  let receivedPending: FamilyInvitationDoc[] = [];
  if (fbUser.emailVerified) {
    try {
      receivedPending = await listReceivedPendingInvitations(fbUser.email || '', uid);
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;
      throw error;
    }
  }

  if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;

  let incomingGroupInvites: FamilyGroupInvitationDoc[] = [];
  try {
    const gq = query(collection(db, 'familyGroupInvitations'), where('inviteeUid', '==', uid));
    const gSnap = await getDocs(gq);
    incomingGroupInvites = gSnap.docs.map((d) => d.data() as FamilyGroupInvitationDoc);
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;
    handleFirestoreError(error, OperationType.LIST, 'familyGroupInvitations');
  }

  if (!auth.currentUser || auth.currentUser.uid !== uid) return emptyState;

  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  const pendingGroupInvites = incomingGroupInvites.filter(
    (inv) => !blockedUids.has(inv.inviterUid) && inv.status === 'pending' && tsToMs(inv.expiresAt) > now,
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
  if (isUnder18Ymd(userDoc.birthDate)) {
    throw new Error('Accounts under 18 cannot create or message in family groups.');
  }
  const organizerName =
    clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`.trim(), 120) || 'Group organiser';

  const [{ blockedUids }, memberDocs] = await Promise.all([
    getBlockedLookupSetsFs(uid),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
  ]);
  const memberByPersonId = new Map(memberDocs.map((m) => [m.numericId, m]));
  const selectedDocs: FamilyMemberDoc[] = [];
  const seenLinkedUids = new Set<string>();

  for (const personId of uniquePersonIds) {
    const member = memberByPersonId.get(personId);
    if (!member) {
      throw new Error('Groups can invite only people already connected to your family.');
    }
    if (member.isMinorChild || member.childProfileId || isUnder18Ymd(member.birthDate)) {
      throw new Error('Children under 18 cannot be added to family groups or messaging.');
    }
    if (!member.linkedUid || member.linkedUid === uid) {
      throw new Error(
        'Every group participant needs a GeoSmart account. Invite relatives to GeoSmart first, then add them to a group.',
      );
    }
    if (blockedUids.has(member.linkedUid)) {
      throw new Error('Remove a relative from your Hidden & Blocked list before inviting them to a group.');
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
  void recordEngagementMetricFs({ familyGroups: 1 });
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

  const [{ blockedUids }, memberDocs, callerSnap] = await Promise.all([
    getBlockedLookupSetsFs(uid),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
    getDoc(doc(db, 'users', uid)),
  ]);
  const callerDoc = callerSnap.exists() ? (callerSnap.data() as UserAccountDoc) : null;
  if (isUnder18Ymd(callerDoc?.birthDate)) {
    throw new Error('Accounts under 18 cannot invite people to family groups.');
  }
  const person = memberDocs.find((m) => m.numericId === personId);
  if (person && (person.isMinorChild || person.childProfileId || isUnder18Ymd(person.birthDate))) {
    throw new Error('Children under 18 cannot be invited to family groups or messaging.');
  }
  if (!person || !person.linkedUid || person.linkedUid === uid) {
    throw new Error('Choose a connected relative with a GeoSmart account.');
  }
  if (blockedUids.has(person.linkedUid)) {
    throw new Error('Remove this relative from your Hidden & Blocked list before inviting them to a group.');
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
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error('Could not send this group invitation right now.');
    }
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

  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  const now = Date.now();
  return docs
    .filter((inv) => !blockedUids.has(inv.inviterUid) && inv.status === 'pending' && tsToMs(inv.expiresAt) > now)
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
  if (isUnder18Ymd(userDoc?.birthDate)) {
    throw new Error('Messaging is disabled for accounts under 18.');
  }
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
  if (isUnder18Ymd(userDoc?.birthDate)) {
    throw new Error('Messaging is disabled for accounts under 18.');
  }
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
  const [{ blockedUids }, members] = await Promise.all([
    getBlockedLookupSetsFs(uid),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
  ]);
  const unique = new Set<string>([uid]);
  for (const m of members) {
    if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
    const linked = (m.linkedUid || '').trim();
    if (linked && /^[a-zA-Z0-9_-]{1,128}$/.test(linked) && !blockedUids.has(linked)) {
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
    scope: d.scope === 'community_membership' ? 'community_membership' : 'elder_story_dictation',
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

  if (consentDoc.scope === 'community_membership' && isValidSafeDocId(consentDoc.storyId)) {
    await withdrawOrLeaveCommunityFs(uid, consentDoc.storyId).catch(async () => {
      await updateDoc(consentRef, {
        status: 'revoked',
        revokedAtIso: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
    });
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
  void recordEngagementMetricFs({ consentRevocations: 1 });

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

const INLINE_PHOTO_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const INLINE_PHOTO_MIME_SET = new Set(['image/jpeg', 'image/png', 'image/webp']);

function extractMediaIdFromStoragePath(storagePath: string | null | undefined): string | null {
  const trimmed = (storagePath || '').trim();
  if (!SAFE_WALL_STORAGE_PATH_RE.test(trimmed)) return null;
  const parts = trimmed.split('/');
  return parts[1] || null;
}

export async function saveStoryPhotoFallbackFs(
  uid: string,
  payload: {
    dataUrl: string;
    contentType: 'image/jpeg' | 'image/png' | 'image/webp';
    fileSize: number;
  },
): Promise<{ storagePath: string; contentType: string; fileSize: number }> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid)) {
    throw new Error('Invalid user account.');
  }
  const ct = payload.contentType;
  if (!INLINE_PHOTO_MIME_SET.has(ct)) {
    throw new Error('Unsupported photo format.');
  }
  if (
    typeof payload.dataUrl !== 'string' ||
    payload.dataUrl.length < 30 ||
    payload.dataUrl.length > 750000 ||
    !INLINE_PHOTO_DATA_URL_RE.test(payload.dataUrl)
  ) {
    throw new Error('Photo is too large to save directly.');
  }
  const cleanSize = Math.max(1, Math.min(524288, Math.floor(payload.fileSize || 1)));
  const mediaId = generateSafeId('smedia');
  const mediaPath = `users/${uid}/storyMedia/${mediaId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'storyMedia', mediaId), {
      id: mediaId,
      ownerUid: uid,
      contentType: ct,
      fileSize: cleanSize,
      dataUrl: payload.dataUrl,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, mediaPath);
  }
  return {
    storagePath: `${uid}/${mediaId}`,
    contentType: ct,
    fileSize: cleanSize,
  };
}

export async function deleteStoryPhotoFallbackFs(
  uid: string,
  storagePath: string | null | undefined,
): Promise<void> {
  const mediaId = extractMediaIdFromStoragePath(storagePath);
  if (!mediaId || !isValidSafeDocId(uid)) return;
  await deleteDoc(doc(db, 'users', uid, 'storyMedia', mediaId)).catch(() => {});
}

export async function getStoryPhotoFallbackFs(
  viewerUid: string,
  story: { storyId: string; ownerUid: string; storagePath: string },
): Promise<string | null> {
  const mediaId = extractMediaIdFromStoragePath(story.storagePath);
  if (!mediaId) return null;

  if (story.ownerUid === viewerUid && isValidSafeDocId(viewerUid)) {
    const ownerSnap = await getDoc(doc(db, 'users', viewerUid, 'storyMedia', mediaId)).catch(() => null);
    if (ownerSnap && ownerSnap.exists()) {
      const dataUrl = ownerSnap.data()?.dataUrl;
      if (typeof dataUrl === 'string' && INLINE_PHOTO_DATA_URL_RE.test(dataUrl)) {
        return dataUrl;
      }
    }
  }

  if (isValidSafeDocId(story.storyId)) {
    const sharedSnap = await getDoc(
      doc(db, 'sharedFamilyStories', story.storyId, 'media', mediaId),
    ).catch(() => null);
    if (sharedSnap && sharedSnap.exists()) {
      const dataUrl = sharedSnap.data()?.dataUrl;
      if (typeof dataUrl === 'string' && INLINE_PHOTO_DATA_URL_RE.test(dataUrl)) {
        return dataUrl;
      }
    }
  }

  return null;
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

    if (cleanMediaType === 'photo' && cleanStoragePath) {
      const mediaId = extractMediaIdFromStoragePath(cleanStoragePath);
      if (mediaId) {
        const privateMediaSnap = await getDoc(doc(db, 'users', uid, 'storyMedia', mediaId)).catch(() => null);
        if (privateMediaSnap && privateMediaSnap.exists()) {
          const mediaData = privateMediaSnap.data() as {
            contentType?: string;
            fileSize?: number;
            dataUrl?: string;
          };
          if (
            typeof mediaData.dataUrl === 'string' &&
            INLINE_PHOTO_DATA_URL_RE.test(mediaData.dataUrl)
          ) {
            batch.set(doc(db, 'sharedFamilyStories', storyId, 'media', mediaId), {
              id: mediaId,
              storyId,
              ownerUid: uid,
              contentType: INLINE_PHOTO_MIME_SET.has(mediaData.contentType || '')
                ? mediaData.contentType
                : 'image/jpeg',
              fileSize: Math.max(1, Math.min(524288, Math.floor(mediaData.fileSize || cleanFileSize || 1))),
              dataUrl: mediaData.dataUrl,
              createdAt: serverTimestamp(),
            });
          }
        }
      }
    }
  }

  const path = `users/${uid}/stories/${storyId}`;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void recordActiveFamilyThisWeekFs(uid);
  void recordEngagementMetricFs(
    { stories: 1, ...(cleanVisibility === 'family' ? { sharedStories: 1 } : {}) },
    { stories: 1 },
  );

  const kindLabel =
    cleanItemKind === 'voice_note'
      ? 'voice note'
      : cleanItemKind === 'photo'
        ? 'photo'
        : cleanItemKind === 'story'
          ? 'story'
          : 'video story';

  void recordActivityEventFs(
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
  ).catch(() => undefined);

  if (cleanNarratorMode === 'elder_dictation') {
    void recordActivityEventFs(
      uid,
      'ELDER_CONSENT_RECORDED',
      `Recorded ${formatConsentMethodLabel(consentMethod).toLowerCase()} from ${cleanNarratorName} for "${clamp(cleanTitle, 60)}"`,
      'consent_record',
      {
        scope: 'elder_dictation',
        previous: 'none',
        selected: 'active',
      },
    ).catch(() => undefined);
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

  const mediaId = target.mediaType === 'photo' ? extractMediaIdFromStoragePath(target.storagePath) : null;
  const sharedMediaRef = mediaId
    ? doc(db, 'sharedFamilyStories', target.id, 'media', mediaId)
    : null;
  const [sharedMediaSnap, privateMediaSnap] = await Promise.all([
    sharedMediaRef ? getDoc(sharedMediaRef).catch(() => null) : Promise.resolve(null),
    mediaId && visibility === 'family'
      ? getDoc(doc(db, 'users', uid, 'storyMedia', mediaId)).catch(() => null)
      : Promise.resolve(null),
  ]);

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

    if (
      sharedMediaRef &&
      (!sharedMediaSnap || !sharedMediaSnap.exists()) &&
      privateMediaSnap &&
      privateMediaSnap.exists()
    ) {
      const mediaData = privateMediaSnap.data() as {
        contentType?: string;
        fileSize?: number;
        dataUrl?: string;
      };
      if (
        typeof mediaData.dataUrl === 'string' &&
        INLINE_PHOTO_DATA_URL_RE.test(mediaData.dataUrl)
      ) {
        batch.set(sharedMediaRef, {
          id: mediaId!,
          storyId: target.id,
          ownerUid: uid,
          contentType: INLINE_PHOTO_MIME_SET.has(mediaData.contentType || '')
            ? mediaData.contentType
            : 'image/jpeg',
          fileSize: Math.max(1, Math.min(524288, Math.floor(mediaData.fileSize || 1))),
          dataUrl: mediaData.dataUrl,
          createdAt: serverTimestamp(),
        });
      }
    }
  } else {
    if (sharedMediaRef && sharedMediaSnap && sharedMediaSnap.exists()) {
      batch.delete(sharedMediaRef);
    }
    if (sharedExists) {
      batch.delete(sharedRef);
    }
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

export async function updateFamilyStoryContentFs(
  uid: string,
  storyNumericId: number,
  updates: {
    title: string;
    description: string;
    language?: string;
  },
): Promise<{ title: string; description: string; language: string }> {
  requireVerifiedCurrentUser();
  const title = clamp(updates.title, 120);
  if (!title) {
    throw new Error('Please add a title before saving.');
  }
  const description = clamp(updates.description, 5000);
  const language = clamp(updates.language ?? '', 60);

  const docs = await listOwnerSubcollection<StoryDoc>(uid, 'stories');
  const target = docs.find((s) => s.numericId === storyNumericId);
  if (!target) throw new Error('Story not found or permission denied.');

  const sharedRef = doc(db, 'sharedFamilyStories', target.id);
  let sharedExists = false;
  if (target.visibility === 'family') {
    try {
      const sharedSnap = await getDoc(sharedRef);
      sharedExists = sharedSnap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `sharedFamilyStories/${target.id}`);
    }
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid, 'stories', target.id), {
    title,
    description,
    language,
  });
  if (sharedExists) {
    batch.update(sharedRef, {
      title,
      description,
      language,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/stories/${target.id}`);
  }

  return { title, description, language };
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

  const mediaId = extractMediaIdFromStoragePath(target.storagePath);
  const sharedMediaRef = mediaId
    ? doc(db, 'sharedFamilyStories', target.id, 'media', mediaId)
    : null;
  const privateMediaRef = mediaId
    ? doc(db, 'users', uid, 'storyMedia', mediaId)
    : null;
  const [sharedMediaSnap, privateMediaSnap] = await Promise.all([
    sharedMediaRef ? getDoc(sharedMediaRef).catch(() => null) : Promise.resolve(null),
    privateMediaRef ? getDoc(privateMediaRef).catch(() => null) : Promise.resolve(null),
  ]);

  const batch = writeBatch(db);
  if (sharedMediaRef && sharedMediaSnap && sharedMediaSnap.exists()) {
    batch.delete(sharedMediaRef);
  }
  if (privateMediaRef && privateMediaSnap && privateMediaSnap.exists()) {
    batch.delete(privateMediaRef);
  }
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
    } else if (
      ev.eventType === 'COMMUNITY_PROPOSED' ||
      ev.eventType === 'COMMUNITY_JOIN_REQUESTED' ||
      ev.eventType === 'COMMUNITY_LEFT' ||
      ev.eventType === 'COMMUNITY_REQUEST_WITHDRAWN' ||
      ev.eventType === 'COMMUNITY_DIRECTORY_UPDATED' ||
      ev.eventType === 'COMMUNITY_DIRECTORY_HIDDEN' ||
      ev.eventType === 'COMMUNITY_DIRECTORY_WITHDRAWN' ||
      ev.eventType === 'COMMUNITY_STEWARD_NAME_OPTIN_UPDATED'
    ) {
      const actionLabelMap: Record<string, string> = {
        COMMUNITY_PROPOSED: 'Community proposed',
        COMMUNITY_JOIN_REQUESTED: 'Community join requested',
        COMMUNITY_LEFT: 'Left community',
        COMMUNITY_REQUEST_WITHDRAWN: 'Community join request withdrawn',
        COMMUNITY_DIRECTORY_UPDATED: 'Community directory listing updated',
        COMMUNITY_DIRECTORY_HIDDEN: 'Community directory listing hidden',
        COMMUNITY_DIRECTORY_WITHDRAWN: 'Community directory listing withdrawn',
        COMMUNITY_STEWARD_NAME_OPTIN_UPDATED: 'Steward profile name setting updated',
      };
      entries.push({
        id: `ev_${ev.id}`,
        category: 'communities',
        actionLabel: actionLabelMap[ev.eventType] || 'Community privacy updated',
        summary: ev.summary || 'Updated community privacy setting.',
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
    guardianChildProfiles,
    claimedChildProfiles,
    wallPosts,
    communityMemberships,
    personConnections,
    connectionRequests,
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
    listGuardianChildProfilesFs(uid).catch(() => [] as ChildProfileRecord[]),
    listMyClaimedChildProfilesFs(uid).catch(() => [] as ChildProfileRecord[]),
    exportUserWallPostsFs(uid).catch(() => [] as BranchWallPost[]),
    listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
    listMyConnectionsFs(uid).catch(() => [] as PersonConnectionRecord[]),
    listMyConnectionRequestsFs(uid).catch(() => ({
      incoming: [] as ConnectionRequestRecord[],
      outgoing: [] as ConnectionRequestRecord[],
    })),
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
    communityMemberships,
    connections: personConnections,
    connectionRequests,
    family: familyMembers,
    familyTree: {
      summary: familyTree.summary,
      self: familyTree.self,
      nodes: familyTree.nodes,
    },
    familyGroups,
    familyEvents,
    familyWallPosts: wallPosts,
    childProfiles: {
      managedByMe: guardianChildProfiles,
      handedToMeAt18: claimedChildProfiles,
    },
    sharingAndPermissions: {
      profileVisibility: overview.profile.visibility,
      profileFieldVisibility: overview.profile.fieldVisibility,
      suggestMeToPeople: overview.user.suggestMeToPeople === true,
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
    activityLog: (() => {
      void recordEngagementMetricFs({ dataExports: 1 }, { dataExports: 1 });
      return [...activityEvents]
        .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
        .map((ev) => ({
          id: ev.numericId,
          eventType: ev.eventType,
          summary: ev.summary,
          createdAt: tsToIso(ev.createdAt),
        }));
    })(),
  };
}

export async function deleteUserAccountFs(uid: string): Promise<void> {
  requireVerifiedCurrentUser();

  // Withdraw or leave any Release 2 communities cleanly before removing /users/{uid}
  try {
    const r2Memberships = await listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]);
    for (const item of r2Memberships) {
      if (item.membership.status === 'pending' || item.membership.status === 'confirmed') {
        await withdrawOrLeaveCommunityFs(uid, item.communityId).catch(() => undefined);
      }
    }
  } catch {
    // Continue account deletion
  }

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
      const [membersSnap, wallPostsSnap] = await Promise.all([
        getDocs(collection(db, 'sharedBranches', bDoc.id, 'members')),
        getDocs(collection(db, 'sharedBranches', bDoc.id, 'wallPosts')).catch(() => null),
      ]);
      if (wallPostsSnap) {
        for (const wpDoc of wallPostsSnap.docs) {
          await deleteWallPostCascadeFs(bDoc.id, wpDoc.id, true).catch(() => undefined);
        }
      }
      if (membersSnap.docs.length > 0) {
        for (let i = 0; i < membersSnap.docs.length; i += 400) {
          const bBatch = writeBatch(db);
          for (const mDoc of membersSnap.docs.slice(i, i + 400)) bBatch.delete(mDoc.ref);
          await bBatch.commit();
        }
      }
      await deleteDoc(bDoc.ref);
    }
    // Also remove posts authored by this user inside branches shared with them, then leave those shared branches cleanly
    const sharedWithUserBranches = await getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]);
    for (const sb of sharedWithUserBranches) {
      const sbPosts = await getDocs(
        query(collection(db, 'sharedBranches', sb.branchKey, 'wallPosts'), where('authorUid', '==', uid)),
      ).catch(() => null);
      if (sbPosts) {
        for (const wpDoc of sbPosts.docs) {
          await deleteWallPostCascadeFs(sb.branchKey, wpDoc.id, false).catch(() => undefined);
        }
      }
      await leaveSharedBranchFs(uid, {
        branchKey: sb.branchKey,
        permissionId: sb.permissionId,
        reason: 'account_deleted',
      }).catch(() => undefined);
    }
    // Also catch any active branchPermissions where this user is grantee even if the branch doc wasn't returned above
    const granteePermsSnap = await getDocs(
      query(collection(db, 'branchPermissions'), where('granteeUid', '==', uid)),
    ).catch(() => null);
    if (granteePermsSnap) {
      for (const gpDoc of granteePermsSnap.docs) {
        const gp = gpDoc.data() as BranchPermissionDoc;
        if (gp.status !== 'active') continue;
        await leaveSharedBranchFs(uid, {
          branchKey: `${gp.ownerUid}__${gp.branchId}`,
          permissionId: gp.id,
          reason: 'account_deleted',
        }).catch(() => undefined);
      }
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
    // Delete childProfiles (managed or claimed) and childHandovers owned/claimed by this user
    const [managedChildrenSnap, claimedChildrenSnap, guardianHandoversSnap, claimedHandoversSnap] = await Promise.all([
      getDocs(query(collection(db, 'childProfiles'), where('guardianUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'childProfiles'), where('claimedByUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'childHandovers'), where('guardianUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'childHandovers'), where('claimedByUid', '==', uid))).catch(() => null),
    ]);
    const childCleanupRefs: Array<ReturnType<typeof doc>> = [];
    const seenChildCleanup = new Set<string>();
    for (const snapItem of [managedChildrenSnap, claimedChildrenSnap]) {
      if (!snapItem) continue;
      for (const d of snapItem.docs) {
        const cData = d.data() as { handoverStatus?: string; claimedByUid?: string };
        if (cData.handoverStatus === 'claimed' && cData.claimedByUid !== uid) continue;
        if (!seenChildCleanup.has(`cp_${d.id}`)) {
          seenChildCleanup.add(`cp_${d.id}`);
          childCleanupRefs.push(d.ref);
        }
      }
    }
    for (const snapItem of [guardianHandoversSnap, claimedHandoversSnap]) {
      if (!snapItem) continue;
      for (const d of snapItem.docs) {
        if (!seenChildCleanup.has(`ch_${d.id}`)) {
          seenChildCleanup.add(`ch_${d.id}`);
          childCleanupRefs.push(d.ref);
        }
      }
    }
    for (let i = 0; i < childCleanupRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of childCleanupRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch {
    // Continue deletion of private account records
  }

  // Remove opt-in discoverablePeople index, connectionRequests, and connections cleanly
  try {
    await deleteDoc(doc(db, 'discoverablePeople', uid)).catch(() => undefined);
    const [reqFrom, reqTo, connSnap] = await Promise.all([
      getDocs(query(collection(db, 'connectionRequests'), where('fromUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'connectionRequests'), where('toUid', '==', uid))).catch(() => null),
      getDocs(query(collection(db, 'connections'), where('memberUids', 'array-contains', uid))).catch(() => null),
    ]);
    const discoverRefs: Array<ReturnType<typeof doc>> = [];
    const seenDiscover = new Set<string>();
    for (const snap of [reqFrom, reqTo, connSnap]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        if (seenDiscover.has(d.ref.path)) continue;
        seenDiscover.add(d.ref.path);
        discoverRefs.push(d.ref);
      }
    }
    for (let i = 0; i < discoverRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of discoverRefs.slice(i, i + 400)) batch.delete(ref);
      await batch.commit();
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
    'fieldVisibility',
    'dismissedSuggestions',
    'emailDeliveries',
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

    let communitiesFormingBaseline: number | undefined;
    let communitiesActiveBaseline: number | undefined;
    let placesBaseline: number | undefined;
    let publicOpportunitiesBaseline: number | undefined;
    let discoverableProfilesBaseline: number | undefined;
    try {
      const [r2Snap, placesCntSnap, oppsCntSnap, discCntSnap] = await Promise.all([
        getDocs(query(collection(db, 'communities'), limit(500))),
        getCountFromServer(collection(db, 'places')).catch(() => null),
        getCountFromServer(collection(db, 'publicOpportunities')).catch(() => null),
        getCountFromServer(query(collection(db, 'discoverablePeople'), where('enabled', '==', true))).catch(() => null),
      ]);
      let formingCnt = 0;
      let activeCnt = 0;
      for (const cd of r2Snap.docs) {
        const st = (cd.data() as { status?: unknown }).status;
        if (st === 'active') activeCnt++;
        else formingCnt++;
      }
      communitiesFormingBaseline = formingCnt;
      communitiesActiveBaseline = activeCnt;
      totalCommunities = formingCnt + activeCnt;
      if (placesCntSnap) placesBaseline = placesCntSnap.data().count;
      if (oppsCntSnap) publicOpportunitiesBaseline = oppsCntSnap.data().count;
      if (discCntSnap) discoverableProfilesBaseline = discCntSnap.data().count;
    } catch {
      // Preserve existing community counts if communities list is unavailable
    }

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
      communitiesFormingBaseline,
      communitiesActiveBaseline,
      placesBaseline,
      publicOpportunitiesBaseline,
      discoverableProfilesBaseline,
    });
  } else {
    try {
      const r2CountSnap = await getCountFromServer(collection(db, 'communities'));
      totalCommunities = r2CountSnap.data().count;
    } catch {
      // Keep fallback
    }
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
  blockedMemberId?: string;
  blockedEmailLower?: string;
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
  relationshipCorrection: 'Relationship Correction',
};

const KIN_FACT_FIELD_MAX_LENGTH: Record<Exclude<KinSuggestionFactField, 'lifeHighlight'>, number> = {
  tagline: 160,
  occupation: 120,
  currentCity: 120,
  originSummary: 200,
  languages: 240,
  bio: 1500,
  relationshipCorrection: 600,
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
    blockedUid: clamp(d.blockedUid, 128),
    blockedMemberId: clamp(d.blockedMemberId, 128) || null,
    blockedEmailLower: clamp(d.blockedEmailLower, 254).toLowerCase() || null,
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

async function getBlockedLookupSetsFs(uid: string): Promise<{
  blockedUids: Set<string>;
  blockedMemberIds: Set<string>;
  blockedEmails: Set<string>;
  records: BlockedRelativeRecord[];
}> {
  const records = await listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]);
  const blockedUids = new Set<string>();
  const blockedMemberIds = new Set<string>();
  const blockedEmails = new Set<string>();
  for (const r of records) {
    if (r.blockedUid && isValidSafeDocId(r.blockedUid)) blockedUids.add(r.blockedUid);
    if (r.blockedMemberId) blockedMemberIds.add(r.blockedMemberId);
    if (r.blockedEmailLower) blockedEmails.add(r.blockedEmailLower.toLowerCase());
  }
  return { blockedUids, blockedMemberIds, blockedEmails, records };
}

export async function blockRelativeFs(
  uid: string,
  input: {
    blockedUid?: string;
    blockedMemberId?: string;
    blockedEmail?: string;
    blockedName: string;
    reason?: string;
  },
): Promise<BlockedRelativeRecord> {
  requireVerifiedCurrentUser();
  let blockedUid = clamp(input.blockedUid, 128);
  let blockedMemberId = clamp(input.blockedMemberId, 128);
  const rawEmail = (input.blockedEmail || '').trim().toLowerCase();
  const blockedEmailLower =
    rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) && rawEmail.length <= 254 ? rawEmail : '';

  if (blockedUid === uid) {
    throw new Error('Cannot block your own account.');
  }

  // Cross-reference owner's familyMembers so hiding a linked placeholder also blocks their UID
  // and blocking by UID also records their local family member ID.
  try {
    const members = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers');
    if (!blockedUid && blockedMemberId) {
      const m = members.find((item) => item.id === blockedMemberId);
      if (m?.linkedUid && isValidSafeDocId(m.linkedUid) && m.linkedUid !== uid) {
        blockedUid = m.linkedUid;
      }
    } else if (blockedUid && !blockedMemberId) {
      const m = members.find((item) => item.linkedUid === blockedUid);
      if (m) blockedMemberId = m.id;
    }
  } catch {
    // Non-fatal lookup
  }

  if (blockedUid && !isValidSafeDocId(blockedUid)) {
    throw new Error('Invalid account identifier for relative.');
  }
  if (blockedMemberId && !isValidSafeDocId(blockedMemberId)) {
    blockedMemberId = '';
  }

  if (!blockedUid && !blockedMemberId && !blockedEmailLower) {
    throw new Error('Select a relative or enter a valid email address to hide from.');
  }

  let docId = blockedUid;
  if (!docId && blockedMemberId) {
    docId = `mem_${blockedMemberId.slice(0, 110)}`;
  } else if (!docId && blockedEmailLower) {
    const emailHash = await sha256Hex(blockedEmailLower);
    docId = `email_${emailHash.slice(0, 24)}`;
  }

  const blockedName = clamp(input.blockedName, 120) || 'Relative';
  const reason = clamp(input.reason, 240);
  const path = `users/${uid}/blockedRelatives/${docId}`;

  const payload: Record<string, unknown> = {
    id: docId,
    numericId: toNumericId(docId),
    ownerUid: uid,
    blockedUid: blockedUid || '',
    blockedName,
    reason,
    createdAt: serverTimestamp(),
  };
  if (blockedMemberId) payload.blockedMemberId = blockedMemberId;
  if (blockedEmailLower) payload.blockedEmailLower = blockedEmailLower;

  try {
    await setDoc(doc(db, 'users', uid, 'blockedRelatives', docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  // Silent cleanup — never notifies or signals the hidden/blocked relative
  if (blockedUid) {
    // 1) Revoke any active branch permissions granted by owner to blockedUid
    try {
      const bpSnap = await getDocs(
        query(collection(db, 'branchPermissions'), where('ownerUid', '==', uid)),
      );
      const activePerms = bpSnap.docs
        .map((d) => d.data() as BranchPermissionDoc)
        .filter((p) => p.granteeUid === blockedUid && p.status === 'active');
      for (const perm of activePerms) {
        await revokeBranchPermissionFs(uid, perm.id).catch(() => undefined);
      }
    } catch {
      // Non-fatal silent cleanup
    }

    // 2) Update sharedFamilyStories audience to exclude blockedUid
    try {
      const storiesSnap = await getDocs(
        query(collection(db, 'sharedFamilyStories'), where('ownerUid', '==', uid)),
      );
      if (storiesSnap.docs.length > 0) {
        const nextAllowed = await getConnectedFamilyUidsFs(uid);
        for (const sDoc of storiesSnap.docs) {
          const data = sDoc.data() as SharedFamilyStoryDoc;
          if (Array.isArray(data.allowedUids) && data.allowedUids.includes(blockedUid)) {
            await updateDoc(sDoc.ref, {
              allowedUids: nextAllowed,
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        }
      }
    } catch {
      // Non-fatal silent cleanup
    }

    // 3) Remove blockedUid from close-family viewer lists of guardian-managed child profiles
    try {
      const childSnap = await getDocs(
        query(collection(db, 'childProfiles'), where('guardianUid', '==', uid)),
      );
      for (const cDoc of childSnap.docs) {
        const child = cDoc.data() as ChildProfileDoc;
        if (
          child.handoverStatus !== 'claimed' &&
          Array.isArray(child.approvedCloseFamilyUids) &&
          child.approvedCloseFamilyUids.includes(blockedUid)
        ) {
          await updateDoc(cDoc.ref, {
            approvedCloseFamilyUids: child.approvedCloseFamilyUids.filter((id) => id !== blockedUid),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }
    } catch {
      // Non-fatal silent cleanup
    }

    // 4) Remove blockedUid from owned familyEvents participantUids
    try {
      const evSnap = await getDocs(
        query(collection(db, 'familyEvents'), where('participantUids', 'array-contains', uid)),
      );
      for (const evDoc of evSnap.docs) {
        const ev = evDoc.data() as FamilyEventDoc;
        if (
          (ev.creatorUid === uid || ev.branchOwnerUid === uid) &&
          Array.isArray(ev.participantUids) &&
          ev.participantUids.includes(blockedUid)
        ) {
          const nextParticipants = ev.participantUids.filter((id) => id !== blockedUid);
          if (nextParticipants.length >= 1) {
            await updateDoc(evDoc.ref, {
              participantUids: nextParticipants,
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        }
      }
    } catch {
      // Non-fatal silent cleanup
    }

    // 5) Revoke any pending familyGroupInvitations sent to blockedUid
    try {
      const grpInvSnap = await getDocs(
        query(collection(db, 'familyGroupInvitations'), where('inviterUid', '==', uid)),
      );
      for (const gDoc of grpInvSnap.docs) {
        const gInv = gDoc.data() as FamilyGroupInvitationDoc;
        if (gInv.inviteeUid === blockedUid && (gInv.status === 'pending' || gInv.status === 'accepted')) {
          await updateDoc(gDoc.ref, {
            status: 'revoked',
            acceptedAt: deleteField(),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }
    } catch {
      // Non-fatal silent cleanup
    }

    // 6) Silently dismiss open incoming suggestions from blockedUid without leaking reason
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
            reviewNote: '',
            reviewedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch {
      // Non-fatal silent cleanup
    }
  }

  // 7) Silently revoke any pending branch invitations matching this relative/email
  try {
    const invSnap = await getDocs(
      query(collection(db, 'familyInvitations'), where('inviterUid', '==', uid)),
    );
    for (const iDoc of invSnap.docs) {
      const inv = iDoc.data() as FamilyInvitationDoc;
      if (inv.status !== 'pending') continue;
      const matchesMember = blockedMemberId && inv.memberId === blockedMemberId;
      const matchesEmail = blockedEmailLower && inv.inviteeEmail?.toLowerCase() === blockedEmailLower;
      if (matchesMember || matchesEmail) {
        await updateDoc(iDoc.ref, {
          ...buildInvitationLegacyUpdateCleanup(inv, iDoc.id, 'revoke'),
          status: 'revoked',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }
    }
  } catch {
    // Non-fatal silent cleanup
  }

  if (blockedUid) {
    await syncSharedProfileFs(uid).catch(() => undefined);
  }

  await recordActivityEventFs(
    uid,
    'RELATIVE_HIDDEN_SILENTLY',
    `Hid from & blocked ${blockedName} (no notification sent)`,
    'privacy',
  );

  return {
    id: docId,
    numericId: toNumericId(docId),
    ownerUid: uid,
    blockedUid: blockedUid || '',
    blockedMemberId: blockedMemberId || null,
    blockedEmailLower: blockedEmailLower || null,
    blockedName,
    reason,
    createdAt: new Date().toISOString(),
  };
}

export async function unblockRelativeFs(uid: string, blockedDocIdOrUid: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanKey = clamp(blockedDocIdOrUid, 128);
  if (!cleanKey) return;
  let targetDocId = cleanKey;
  let existingName = 'Relative';

  try {
    let existingSnap = await getDoc(doc(db, 'users', uid, 'blockedRelatives', targetDocId));
    if (!existingSnap.exists()) {
      const allBlocked = await listOwnerSubcollection<BlockedRelativeDoc>(uid, 'blockedRelatives');
      const matched = allBlocked.find(
        (b) =>
          b.id === cleanKey ||
          b.blockedUid === cleanKey ||
          b.blockedMemberId === cleanKey,
      );
      if (matched) {
        targetDocId = matched.id;
        existingSnap = await getDoc(doc(db, 'users', uid, 'blockedRelatives', targetDocId));
      }
    }
    if (existingSnap.exists()) {
      existingName = clamp((existingSnap.data() as BlockedRelativeDoc).blockedName, 120) || 'Relative';
    }
    await deleteDoc(doc(db, 'users', uid, 'blockedRelatives', targetDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/blockedRelatives/${targetDocId}`);
  }

  await syncSharedProfileFs(uid).catch(() => undefined);

  await recordActivityEventFs(
    uid,
    'RELATIVE_UNBLOCKED',
    `Removed hide & block for ${existingName}`,
    'privacy',
  );
}

export async function getSuggestionEligibilityForRelativeFs(
  suggesterUid: string,
  input: {
    memberDocId?: string;
    personId?: number;
    linkedUid?: string;
    fallbackName?: string;
    fallbackRelationship?: string;
  },
): Promise<KinSuggestionEligibility> {
  requireVerifiedCurrentUser();
  const [members, actorSnap] = await Promise.all([
    listOwnerSubcollection<FamilyMemberDoc>(suggesterUid, 'familyMembers'),
    getDoc(doc(db, 'users', suggesterUid)),
  ]);
  const actorDoc = actorSnap.exists() ? (actorSnap.data() as UserAccountDoc) : null;
  const cleanInputLinkedUid = clamp(input.linkedUid, 128);
  const member =
    (input.memberDocId ? members.find((m) => m.id === input.memberDocId) : undefined) ||
    (typeof input.personId === 'number'
      ? members.find((m) => m.numericId === input.personId)
      : undefined) ||
    (cleanInputLinkedUid ? members.find((m) => m.linkedUid === cleanInputLinkedUid) : undefined);

  const fallbackTargetName = clamp(input.fallbackName, 120) || 'Relative';
  const fallbackRelLabel =
    clamp((input.fallbackRelationship || 'relative').replace(/_/g, ' '), 64) || 'Relative';

  if (isUnder18Ymd(actorDoc?.birthDate)) {
    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: member?.linkedUid || cleanInputLinkedUid,
      targetMemberId: member?.id || input.memberDocId || '',
      targetName: member
        ? clamp(`${member.firstName} ${member.lastName}`.trim(), 120) || fallbackTargetName
        : fallbackTargetName,
      targetIsLiving: member ? Boolean(member.isLiving) : true,
      relationshipLabel: member
        ? clamp(member.relationshipType.replace(/_/g, ' '), 64) || fallbackRelLabel
        : fallbackRelLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason: 'Accounts under 18 cannot send or receive kin suggestions.',
    };
  }

  const blockedSets = await getBlockedLookupSetsFs(suggesterUid);
  const linkedUid = clamp(member?.linkedUid || cleanInputLinkedUid, 128);

  if (!member) {
    if (!linkedUid || linkedUid === suggesterUid) {
      return {
        eligible: false,
        isBlockedByMe: false,
        targetUid: '',
        targetMemberId: input.memberDocId || '',
        targetName: fallbackTargetName,
        targetIsLiving: true,
        relationshipLabel: fallbackRelLabel,
        permissionProofType: null,
        permissionProofId: null,
        reason: 'Family record not found in your tree.',
      };
    }
    if (blockedSets.blockedUids.has(linkedUid)) {
      return {
        eligible: false,
        isBlockedByMe: true,
        targetUid: linkedUid,
        targetMemberId: '',
        targetName: fallbackTargetName,
        targetIsLiving: true,
        relationshipLabel: fallbackRelLabel,
        permissionProofType: null,
        permissionProofId: null,
        reason: 'You have hidden and blocked this relative. Remove the block in Privacy Settings to send suggestions.',
      };
    }

    // Allow active Add/Edit branch permission in either direction even when viewing from a shared branch
    try {
      const [grantedToMeSnap, grantedByMeSnap] = await Promise.all([
        getDocs(query(collection(db, 'branchPermissions'), where('granteeUid', '==', suggesterUid))).catch(() => null),
        getDocs(query(collection(db, 'branchPermissions'), where('ownerUid', '==', suggesterUid))).catch(() => null),
      ]);
      const matchingPerm = [
        ...(grantedToMeSnap?.docs.map((d) => d.data() as BranchPermissionDoc) || []),
        ...(grantedByMeSnap?.docs.map((d) => d.data() as BranchPermissionDoc) || []),
      ].find(
        (p) =>
          p.status === 'active' &&
          (p.permissionLevel === 'add' || p.permissionLevel === 'edit') &&
          ((p.ownerUid === linkedUid && p.granteeUid === suggesterUid) ||
            (p.ownerUid === suggesterUid && p.granteeUid === linkedUid)),
      );
      if (matchingPerm) {
        return {
          eligible: true,
          isBlockedByMe: false,
          targetUid: linkedUid,
          targetMemberId: matchingPerm.id,
          targetName: fallbackTargetName,
          targetIsLiving: true,
          relationshipLabel: fallbackRelLabel,
          permissionProofType: 'branch_permission',
          permissionProofId: matchingPerm.id,
        };
      }
    } catch {
      // Fall through
    }

    return {
      eligible: false,
      isBlockedByMe: false,
      targetUid: linkedUid,
      targetMemberId: '',
      targetName: fallbackTargetName,
      targetIsLiving: true,
      relationshipLabel: fallbackRelLabel,
      permissionProofType: null,
      permissionProofId: null,
      reason:
        'You need active Add or Edit branch permission (or an accepted family invitation) with this relative before suggesting profile additions.',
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

  if (member.isMinorChild || member.childProfileId || isUnder18Ymd(member.birthDate)) {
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
      reason: 'Under-18 child profiles do not support kin suggestions or messaging.',
    };
  }

  if (
    blockedSets.blockedMemberIds.has(member.id) ||
    (linkedUid && blockedSets.blockedUids.has(linkedUid))
  ) {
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
      reason: 'You have hidden and blocked this relative. Remove the block in Privacy Settings to send suggestions.',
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

  // 1) Active Add/Edit branch permission in either direction (relative shared with suggester OR suggester shared with relative)
  try {
    const [grantedToMeSnap, grantedByMeSnap] = await Promise.all([
      getDocs(query(collection(db, 'branchPermissions'), where('granteeUid', '==', suggesterUid))).catch(() => null),
      getDocs(query(collection(db, 'branchPermissions'), where('ownerUid', '==', suggesterUid))).catch(() => null),
    ]);
    const matchingPerm = [
      ...(grantedToMeSnap?.docs.map((d) => d.data() as BranchPermissionDoc) || []),
      ...(grantedByMeSnap?.docs.map((d) => d.data() as BranchPermissionDoc) || []),
    ].find(
      (p) =>
        p.status === 'active' &&
        (p.permissionLevel === 'add' || p.permissionLevel === 'edit') &&
        ((p.ownerUid === linkedUid && p.granteeUid === suggesterUid) ||
          (p.ownerUid === suggesterUid && p.granteeUid === linkedUid)),
    );
    if (matchingPerm) {
      return {
        eligible: true,
        isBlockedByMe: false,
        targetUid: linkedUid,
        targetMemberId: member.linkedUid === linkedUid ? member.id : matchingPerm.id,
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

  // 2) Accepted invitation between suggester and this relative (in either direction)
  try {
    const [sentSnap, receivedSnap] = await Promise.all([
      getDocs(query(collection(db, 'familyInvitations'), where('inviterUid', '==', suggesterUid))).catch(() => null),
      getDocs(query(collection(db, 'familyInvitations'), where('acceptedByUid', '==', suggesterUid))).catch(() => null),
    ]);
    const invDocs = [
      ...(sentSnap?.docs.map((d) => d.data() as FamilyInvitationDoc) || []),
      ...(receivedSnap?.docs.map((d) => d.data() as FamilyInvitationDoc) || []),
    ];
    const isMutualAccepted = (i: FamilyInvitationDoc) =>
      i.status === 'accepted' &&
      ((i.inviterUid === suggesterUid && i.acceptedByUid === linkedUid) ||
        (i.inviterUid === linkedUid && i.acceptedByUid === suggesterUid));
    const matchingInvite =
      (member.pendingInviteId
        ? invDocs.find((i) => i.id === member.pendingInviteId && isMutualAccepted(i))
        : undefined) || invDocs.find(isMutualAccepted);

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
    targetLinkedUid?: string;
    fallbackName?: string;
    fallbackRelationship?: string;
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
    linkedUid: input.targetLinkedUid,
    fallbackName: input.fallbackName,
    fallbackRelationship: input.fallbackRelationship,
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
        'This suggestion could not be sent right now. Check that you have Add or Edit branch permission for this relative.',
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

export async function proposeSharedBranchRelationshipCorrectionFs(
  suggesterUid: string,
  input: {
    ownerUid: string;
    ownerName: string;
    permissionId: string;
    branchLabel: string;
    subjectName: string;
    currentRelationship: string;
    proposedRelationship: string;
    note?: string;
  },
): Promise<KinProfileSuggestionRecord> {
  requireVerifiedCurrentUser();
  const ownerUid = clamp(input.ownerUid, 128);
  const permissionId = clamp(input.permissionId, 128);
  const subjectName = clamp(input.subjectName, 120);
  const currentRel = clamp(input.currentRelationship, 120);
  const proposedRel = clamp(input.proposedRelationship, 120);
  if (!ownerUid || ownerUid === suggesterUid) {
    throw new Error('You can edit relationships in your own tree directly.');
  }
  if (!permissionId) {
    throw new Error('An active shared branch permission is required to propose a correction.');
  }
  if (!subjectName || !proposedRel) {
    throw new Error('Describe the relative and proposed relationship correction.');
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
  const cleanNote = clamp(input.note, 300);
  const branchLabel = clamp(input.branchLabel, 120) || 'Shared Branch';
  const factValue = clamp(
    `${subjectName} (${branchLabel}): currently listed as ${currentRel || 'Unspecified'} → proposed: ${proposedRel}`,
    600,
  );
  const ownerName = clamp(input.ownerName, 120) || 'Branch Owner';

  const payload: Record<string, unknown> = {
    id: sugId,
    numericId: toNumericId(sugId),
    suggesterUid,
    suggesterName,
    relationshipLabel: branchLabel,
    targetUid: ownerUid,
    targetMemberId: permissionId,
    targetName: ownerName,
    targetIsLiving: true,
    permissionProofType: 'branch_permission',
    permissionProofId: permissionId,
    kind: 'fact',
    factField: 'relationshipCorrection',
    factValue,
    note: cleanNote,
    status: 'pending',
    reviewNote: '',
    offeredAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `kinProfileSuggestions/${sugId}`;
  try {
    await setDoc(doc(db, 'kinProfileSuggestions', sugId), payload);
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error(
        'Could not send this correction proposal right now. Check that your branch access is still active.',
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
    relationshipLabel: branchLabel,
    targetUid: ownerUid,
    targetMemberId: permissionId,
    targetName: ownerName,
    targetIsLiving: true,
    permissionProofType: 'branch_permission',
    permissionProofId: permissionId,
    kind: 'fact',
    factField: 'relationshipCorrection',
    factValue,
    note: cleanNote,
    status: 'pending',
    reviewNote: '',
    offeredAt: nowIso,
    reviewedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function offerPendingSuggestionsForJoinedRelativeFs(suggesterUid: string): Promise<number> {
  requireVerifiedCurrentUser();
  let offeredCount = 0;
  try {
    const [sugSnap, members, blockedSets] = await Promise.all([
      getDocs(query(collection(db, 'kinProfileSuggestions'), where('suggesterUid', '==', suggesterUid))),
      listOwnerSubcollection<FamilyMemberDoc>(suggesterUid, 'familyMembers'),
      getBlockedLookupSetsFs(suggesterUid),
    ]);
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
        member.isMinorChild ||
        member.childProfileId ||
        isUnder18Ymd(member.birthDate) ||
        safeConfidence(member.relationshipConfidence) !== 'confirmed' ||
        blockedSets.blockedUids.has(linkedUid) ||
        blockedSets.blockedMemberIds.has(member.id)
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
  const { blockedUids } = await getBlockedLookupSetsFs(ownerUid);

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
      } else if (sug.factField === 'relationshipCorrection') {
        // Relationship corrections are acknowledged without silently overwriting
        // established family records; the branch owner applies any tree change explicitly.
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

  const { blockedUids } = await getBlockedLookupSetsFs(actorUid);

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
      if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
      if (m.linkedUid && isValidSafeDocId(m.linkedUid) && !blockedUids.has(m.linkedUid)) {
        uidSet.add(m.linkedUid);
      }
    }
    for (const perm of ownerPerms) {
      if (perm.status !== 'active') continue;
      if (perm.branchId === 'all' || perm.branchId === branch.branchId) {
        if (isValidSafeDocId(perm.granteeUid) && !blockedUids.has(perm.granteeUid)) {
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
  const [userSnap, fieldVisDocs] = await Promise.all([
    getUserDocFresh(uid),
    listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
      () => [] as UserFieldVisibilityDoc[],
    ),
  ]);
  if (!userSnap.exists()) return;
  const user = userSnap.data() as UserAccountDoc;
  const fv = mergeFieldVisibilityFromSubcollectionAndLegacy(
    fieldVisDocs,
    user.fieldVisibility,
    user.visibility,
  );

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

  const [members, ownerPerms, blockedSets] = await Promise.all([
    getUserFamilyFs(uid),
    getOwnerBranchPermissionsFs(uid).catch(() => [] as BranchPermissionRecord[]),
    getBlockedLookupSetsFs(uid),
  ]);
  const participantSet = new Set<string>([uid]);
  for (const m of members) {
    if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
    if (m.linkedUid && isValidSafeDocId(m.linkedUid) && !blockedSets.blockedUids.has(m.linkedUid)) {
      participantSet.add(m.linkedUid);
    }
  }
  for (const perm of ownerPerms) {
    if (perm.status === 'active' && isValidSafeDocId(perm.granteeUid) && !blockedSets.blockedUids.has(perm.granteeUid)) {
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

  const [sharedWithMe, members, blockedSets] = await Promise.all([
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
    getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
    getBlockedLookupSetsFs(uid),
  ]);
  const editableBranchKeys = new Set(
    sharedWithMe.filter((sb) => sb.myPermission === 'edit').map((sb) => sb.branchKey),
  );

  const visibleEventDocs = snap.docs.filter((evDoc) => {
    const ev = evDoc.data() as FamilyEventDoc;
    return !blockedSets.blockedUids.has(ev.creatorUid) && !blockedSets.blockedUids.has(ev.branchOwnerUid);
  });

  const rsvpResults = await Promise.all(
    visibleEventDocs.map(async (evDoc) => {
      const rsvpSnap = await getDocs(collection(db, 'familyEvents', evDoc.id, 'rsvps')).catch(
        () => null,
      );
      return rsvpSnap
        ? rsvpSnap.docs.map((d) => mapFamilyEventRsvpDoc(d.data() as FamilyEventRsvpDoc))
        : [];
    }),
  );

  const records: FamilyEventRecord[] = visibleEventDocs.map((evDoc, idx) =>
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
    if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
    if (blockedSets.blockedUids.has(m.linkedUid) || (m.memberDocId && blockedSets.blockedMemberIds.has(m.memberDocId))) continue;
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

  void recordEngagementMetricFs({ familyEvents: 1 }, { familyEvents: 1 });
  void recordActivityEventFs(
    uid,
    'FAMILY_EVENT_CREATED',
    `Created ${eventType} event "${title}" for ${selectedBranch.branchLabel}`,
    'family_event',
  ).catch(() => undefined);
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

  void recordActivityEventFs(uid, 'FAMILY_EVENT_UPDATED', `Updated event "${title}"`, 'family_event').catch(() => undefined);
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

// ---------------------------------------------------------
// Guardian-Controlled Child Profiles (< 18) & 18+ Handover
// ---------------------------------------------------------

interface ChildProfileDoc {
  id: string;
  numericId: number;
  guardianUid: string;
  guardianName: string;
  guardianRole: ChildGuardianRole;
  firstName: string;
  lastName: string;
  birthDate: string;
  becomesAdultAt: unknown;
  gender: string;
  relationshipToGuardian: ChildRelationshipToGuardian;
  originPlaceName: string;
  originPlaceCountry: string;
  avatarStyle?: AvatarStyle;
  approvedCloseFamilyUids: string[];
  sourceMemberId: string;
  handoverStatus: ChildHandoverStatus;
  handoverTargetEmail: string;
  handoverInviteId: string;
  claimedByUid: string;
  claimedAt?: unknown;
  reviewCompletedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface ChildHandoverDoc {
  id: string;
  numericId: number;
  childId: string;
  guardianUid: string;
  guardianName: string;
  childFirstName: string;
  handoverCodeHash: string;
  targetEmail: string;
  shareMode: 'email' | 'link';
  status: 'pending' | 'claimed' | 'revoked';
  claimedByUid: string;
  becomesAdultAt: unknown;
  expiresAt: unknown;
  claimedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const CHILD_RELATIONSHIPS = new Set<ChildRelationshipToGuardian>([
  'child',
  'grandchild',
  'sibling',
  'relative',
  'other',
]);

function safeChildRelationship(val?: string | null): ChildRelationshipToGuardian {
  if (val && CHILD_RELATIONSHIPS.has(val as ChildRelationshipToGuardian)) {
    return val as ChildRelationshipToGuardian;
  }
  return 'child';
}

function normalizeChildAvatarStyle(style?: AvatarStyle | null): AvatarStyle {
  const base = normalizeAvatarStyle(style || DEFAULT_AVATAR_STYLE);
  return {
    ...base,
    mode: base.mode === 'initials' ? 'initials' : 'illustrated',
  };
}

function mapChildProfileDoc(d: ChildProfileDoc): ChildProfileRecord {
  const handoverStatus: ChildHandoverStatus =
    d.handoverStatus === 'claimed'
      ? 'claimed'
      : d.handoverStatus === 'ready_at_18'
        ? 'ready_at_18'
        : 'guardian_managed';
  return {
    id: d.id,
    numericId: d.numericId,
    guardianUid: d.guardianUid,
    guardianName: clamp(d.guardianName, 120) || 'Guardian',
    guardianRole: d.guardianRole === 'guardian' ? 'guardian' : 'parent',
    firstName: clamp(d.firstName, 80) || 'Child',
    lastName: clamp(d.lastName, 80),
    birthDate: clamp(d.birthDate, 10),
    becomesAdultAt: tsToIso(d.becomesAdultAt),
    gender: safeGender(d.gender),
    relationshipToGuardian: safeChildRelationship(d.relationshipToGuardian),
    originPlaceName: clamp(d.originPlaceName, 120),
    originPlaceCountry: clamp(d.originPlaceCountry, 100),
    avatarStyle: d.avatarStyle ? normalizeChildAvatarStyle(d.avatarStyle) : null,
    approvedCloseFamilyUids: Array.isArray(d.approvedCloseFamilyUids)
      ? d.approvedCloseFamilyUids.filter((id) => isValidSafeDocId(id)).slice(0, 15)
      : [],
    sourceMemberId: d.sourceMemberId || '',
    handoverStatus,
    handoverTargetEmail: d.handoverTargetEmail || '',
    handoverInviteId: d.handoverInviteId || '',
    claimedByUid: d.claimedByUid || '',
    claimedAt: d.claimedAt ? tsToIso(d.claimedAt) : null,
    reviewCompletedAt: d.reviewCompletedAt ? tsToIso(d.reviewCompletedAt) : null,
    createdAt: tsToIso(d.createdAt),
    updatedAt: tsToIso(d.updatedAt),
  };
}

function mapChildHandoverDoc(d: ChildHandoverDoc, handoverCode?: string): ChildHandoverSummary {
  return {
    id: d.id,
    numericId: d.numericId,
    childId: d.childId,
    guardianUid: d.guardianUid,
    guardianName: clamp(d.guardianName, 120) || 'Guardian',
    childFirstName: clamp(d.childFirstName, 80) || 'Relative',
    targetEmail: d.targetEmail || '',
    shareMode: d.shareMode === 'email' ? 'email' : 'link',
    status: d.status === 'claimed' || d.status === 'revoked' ? d.status : 'pending',
    claimedByUid: d.claimedByUid || '',
    becomesAdultAt: tsToIso(d.becomesAdultAt),
    expiresAt: tsToIso(d.expiresAt),
    claimedAt: d.claimedAt ? tsToIso(d.claimedAt) : null,
    createdAt: tsToIso(d.createdAt),
    handoverCode,
  };
}

export async function listGuardianChildProfilesFs(uid: string): Promise<ChildProfileRecord[]> {
  requireVerifiedCurrentUser();
  const path = 'childProfiles';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('guardianUid', '==', uid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  return snap.docs
    .map((d) => mapChildProfileDoc(d.data() as ChildProfileDoc))
    .filter((c) => c.handoverStatus !== 'claimed')
    .sort((a, b) => a.firstName.localeCompare(b.firstName));
}

export async function listCloseFamilyChildProfilesFs(uid: string): Promise<ChildProfileRecord[]> {
  requireVerifiedCurrentUser();
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, 'childProfiles'), where('approvedCloseFamilyUids', 'array-contains', uid)),
    );
  } catch {
    return [];
  }
  return snap.docs
    .map((d) => mapChildProfileDoc(d.data() as ChildProfileDoc))
    .filter(
      (c) =>
        c.handoverStatus !== 'claimed' &&
        c.guardianUid !== uid &&
        !blockedUids.has(c.guardianUid),
    )
    .sort((a, b) => a.firstName.localeCompare(b.firstName));
}

export async function listMyClaimedChildProfilesFs(uid: string): Promise<ChildProfileRecord[]> {
  requireVerifiedCurrentUser();
  const path = 'childProfiles';
  let snap;
  try {
    snap = await getDocs(query(collection(db, path), where('claimedByUid', '==', uid)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  return snap.docs
    .map((d) => mapChildProfileDoc(d.data() as ChildProfileDoc))
    .sort((a, b) => tsToMs(b.claimedAt || b.updatedAt) - tsToMs(a.claimedAt || a.updatedAt));
}

export async function listIncomingChildHandoversFs(uid: string): Promise<ChildHandoverSummary[]> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid || !fbUser.emailVerified || !fbUser.email) {
    return [];
  }
  const emailLower = fbUser.email.trim().toLowerCase();
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  try {
    const snap = await getDocs(
      query(collection(db, 'childHandovers'), where('targetEmail', '==', emailLower)),
    );
    const now = Date.now();
    return snap.docs
      .map((d) => mapChildHandoverDoc(d.data() as ChildHandoverDoc))
      .filter(
        (h) =>
          h.guardianUid !== uid &&
          !blockedUids.has(h.guardianUid) &&
          h.status === 'pending' &&
          tsToMs(h.expiresAt) > now &&
          tsToMs(h.becomesAdultAt) <= now,
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export async function createChildProfileFs(
  uid: string,
  input: {
    firstName: string;
    lastName?: string;
    birthDate: string;
    gender?: string;
    guardianRole?: ChildGuardianRole;
    relationshipToGuardian?: ChildRelationshipToGuardian;
    originPlaceName?: string;
    originPlaceCountry?: string;
    avatarStyle?: AvatarStyle | null;
    approvedCloseFamilyUids?: string[];
    existingMemberId?: string;
    linkToFamilyTree?: boolean;
  },
): Promise<ChildProfileRecord> {
  requireVerifiedCurrentUser();
  const firstName = clamp(input.firstName, 80);
  const lastName = clamp(input.lastName, 80);
  const birthDate = clamp(input.birthDate, 10);
  if (!firstName) {
    throw new Error("Enter the child's first name.");
  }
  if (!isValidIsoYmd(birthDate) || !isUnder18Ymd(birthDate)) {
    throw new Error('Child profiles are strictly for anyone under 18. Enter a valid birth date under age 18.');
  }
  const adultDate = getEighteenthBirthdayDate(birthDate);
  if (!adultDate || adultDate.getTime() <= Date.now()) {
    throw new Error('This person is already 18 or older. Create a standard adult connection instead.');
  }

  const [userSnap, blockedSets, existingMembers] = await Promise.all([
    getUserDocFresh(uid),
    getBlockedLookupSetsFs(uid),
    listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers'),
  ]);
  if (!userSnap.exists()) throw new Error('Account profile not found.');
  const userDoc = userSnap.data() as UserAccountDoc;
  if (isUnder18Ymd(userDoc.birthDate)) {
    throw new Error('Only a parent or adult guardian can create and manage a child profile.');
  }
  const guardianName =
    clamp(userDoc.displayName || `${userDoc.firstName} ${userDoc.lastName}`.trim(), 120) || 'Parent / Guardian';

  const cleanViewerUids = Array.from(
    new Set(
      (input.approvedCloseFamilyUids || [])
        .map((id) => clamp(id, 128))
        .filter((id) => isValidSafeDocId(id) && id !== uid && !blockedSets.blockedUids.has(id)),
    ),
  ).slice(0, 15);

  const childId = generateSafeId('child');
  const childNumericId = toNumericId(childId);
  const guardianRole: ChildGuardianRole = input.guardianRole === 'guardian' ? 'guardian' : 'parent';
  const relationshipToGuardian = safeChildRelationship(input.relationshipToGuardian);
  const originPlaceName = clamp(input.originPlaceName, 120);
  const originPlaceCountry = clamp(input.originPlaceCountry, 100);
  const avatarStyle = normalizeChildAvatarStyle(input.avatarStyle);

  let sourceMemberId = clamp(input.existingMemberId, 128);
  const batch = writeBatch(db);

  if (sourceMemberId) {
    const matched = existingMembers.find((m) => m.id === sourceMemberId);
    if (!matched || matched.linkedUid) {
      throw new Error('Selected placeholder record is missing or already linked to an adult account.');
    }
    batch.update(doc(db, 'users', uid, 'familyMembers', matched.id), {
      isMinorChild: true,
      childProfileId: childId,
      updatedAt: serverTimestamp(),
    });
  } else if (input.linkToFamilyTree !== false) {
    const treeRel: RelationshipType =
      relationshipToGuardian === 'grandchild'
        ? 'grandchild'
        : relationshipToGuardian === 'sibling'
          ? 'sibling'
          : relationshipToGuardian === 'relative'
            ? 'relative'
            : relationshipToGuardian === 'other'
              ? 'other'
              : 'child';
    const newMemberId = generateSafeId('mem');
    sourceMemberId = newMemberId;
    batch.set(doc(db, 'users', uid, 'familyMembers', newMemberId), {
      id: newMemberId,
      numericId: toNumericId(newMemberId),
      ownerUid: uid,
      linkedUid: '',
      pendingInviteId: '',
      firstName,
      lastName: lastName || clamp(userDoc.lastName, 80) || 'Family',
      otherNames: '',
      gender: safeGender(input.gender),
      isLiving: true,
      relationshipType: treeRel,
      inverseRelationshipType: getInverseRelationship(treeRel),
      relationshipConfidence: 'confirmed',
      anchorPersonNumericId: 0,
      anchorRelationshipType: treeRel,
      coAnchorPersonNumericId: 0,
      notes: '',
      visibility: 'private',
      originPlaceName: '',
      originPlaceCountry: '',
      isMinorChild: true,
      childProfileId: childId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const childPayload = {
    id: childId,
    numericId: childNumericId,
    guardianUid: uid,
    guardianName,
    guardianRole,
    firstName,
    lastName,
    birthDate,
    becomesAdultAt: Timestamp.fromDate(adultDate),
    gender: safeGender(input.gender),
    relationshipToGuardian,
    originPlaceName,
    originPlaceCountry,
    avatarStyle,
    approvedCloseFamilyUids: cleanViewerUids,
    sourceMemberId,
    handoverStatus: 'guardian_managed' as ChildHandoverStatus,
    handoverTargetEmail: '',
    handoverInviteId: '',
    claimedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'childProfiles', childId), childPayload);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `childProfiles/${childId}`);
  }

  void recordEngagementMetricFs({ childProfiles: 1 });
  await syncAllOwnerSharedBranchesFs(uid).catch(() => {});
  await recordActivityEventFs(
    uid,
    'CHILD_PROFILE_CREATED',
    `Created under-18 child profile for ${firstName} (${cleanViewerUids.length} close-family viewer${cleanViewerUids.length === 1 ? '' : 's'})`,
    'child_profile',
  );

  const nowIso = new Date().toISOString();
  return {
    id: childId,
    numericId: childNumericId,
    guardianUid: uid,
    guardianName,
    guardianRole,
    firstName,
    lastName,
    birthDate,
    becomesAdultAt: adultDate.toISOString(),
    gender: safeGender(input.gender),
    relationshipToGuardian,
    originPlaceName,
    originPlaceCountry,
    avatarStyle,
    approvedCloseFamilyUids: cleanViewerUids,
    sourceMemberId,
    handoverStatus: 'guardian_managed',
    handoverTargetEmail: '',
    handoverInviteId: '',
    claimedByUid: '',
    claimedAt: null,
    reviewCompletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateChildProfileFs(
  uid: string,
  childId: string,
  input: {
    firstName?: string;
    lastName?: string;
    birthDate?: string;
    gender?: string;
    guardianRole?: ChildGuardianRole;
    relationshipToGuardian?: ChildRelationshipToGuardian;
    originPlaceName?: string;
    originPlaceCountry?: string;
    avatarStyle?: AvatarStyle | null;
    approvedCloseFamilyUids?: string[];
  },
): Promise<ChildProfileRecord> {
  requireVerifiedCurrentUser();
  const ref = doc(db, 'childProfiles', childId);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `childProfiles/${childId}`);
  }
  if (!snap.exists()) throw new Error('Child profile not found.');
  const existing = snap.data() as ChildProfileDoc;
  const isClaimedOwner = existing.handoverStatus === 'claimed' && existing.claimedByUid === uid;
  const isGuardian = existing.handoverStatus !== 'claimed' && existing.guardianUid === uid;
  if (!isGuardian && !isClaimedOwner) {
    throw new Error('Only the parent/guardian or the adult account owner can update this profile.');
  }

  const nextFirstName = input.firstName !== undefined ? clamp(input.firstName, 80) : existing.firstName;
  if (!nextFirstName) throw new Error('First name is required.');
  const nextLastName = input.lastName !== undefined ? clamp(input.lastName, 80) : existing.lastName;
  const canEditBirthDate = isClaimedOwner || existing.handoverStatus === 'guardian_managed';
  const requestedBirthDate = input.birthDate !== undefined ? clamp(input.birthDate, 10) : existing.birthDate;
  const birthDateChanged = requestedBirthDate !== existing.birthDate;
  if (!canEditBirthDate && birthDateChanged) {
    throw new Error('Birth date cannot be changed once 18+ handover has been initiated.');
  }
  const nextBirthDate = canEditBirthDate ? requestedBirthDate : existing.birthDate;
  if (!isValidIsoYmd(nextBirthDate)) throw new Error('Enter a valid birth date (YYYY-MM-DD).');
  const nextAdultDate = getEighteenthBirthdayDate(nextBirthDate);
  if (!nextAdultDate) throw new Error('Enter a valid birth date.');

  const blockedSets = await getBlockedLookupSetsFs(uid);
  const nextViewers = isClaimedOwner
    ? []
    : input.approvedCloseFamilyUids !== undefined
      ? Array.from(
          new Set(
            input.approvedCloseFamilyUids
              .map((id) => clamp(id, 128))
              .filter(
                (id) =>
                  isValidSafeDocId(id) &&
                  id !== existing.guardianUid &&
                  id !== uid &&
                  !blockedSets.blockedUids.has(id),
              ),
          ),
        ).slice(0, 15)
      : existing.approvedCloseFamilyUids || [];

  const updatePayload: Record<string, unknown> = {
    firstName: nextFirstName,
    lastName: nextLastName,
    gender: input.gender !== undefined ? safeGender(input.gender) : existing.gender,
    originPlaceName:
      input.originPlaceName !== undefined ? clamp(input.originPlaceName, 120) : existing.originPlaceName,
    originPlaceCountry:
      input.originPlaceCountry !== undefined ? clamp(input.originPlaceCountry, 100) : existing.originPlaceCountry,
    avatarStyle:
      input.avatarStyle !== undefined
        ? normalizeChildAvatarStyle(input.avatarStyle)
        : existing.avatarStyle
          ? normalizeChildAvatarStyle(existing.avatarStyle)
          : normalizeChildAvatarStyle(DEFAULT_AVATAR_STYLE),
    approvedCloseFamilyUids: nextViewers,
    updatedAt: serverTimestamp(),
  };

  if (canEditBirthDate && birthDateChanged) {
    updatePayload.birthDate = nextBirthDate;
    updatePayload.becomesAdultAt = Timestamp.fromDate(nextAdultDate);
  }

  if (isClaimedOwner) {
    updatePayload.guardianUid = '';
  }

  if (isGuardian) {
    if (input.guardianRole !== undefined) {
      updatePayload.guardianRole = input.guardianRole === 'guardian' ? 'guardian' : 'parent';
    }
    if (input.relationshipToGuardian !== undefined) {
      updatePayload.relationshipToGuardian = safeChildRelationship(input.relationshipToGuardian);
    }
  }

  try {
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `childProfiles/${childId}`);
  }

  if (isGuardian && input.approvedCloseFamilyUids !== undefined) {
    await recordActivityEventFs(
      uid,
      'CHILD_VIEWERS_UPDATED',
      `Updated close-family viewers for ${nextFirstName} (${nextViewers.length} relative${nextViewers.length === 1 ? '' : 's'})`,
      'child_profile',
    );
  } else {
    await recordActivityEventFs(
      uid,
      'CHILD_PROFILE_UPDATED',
      `Updated limited profile details for ${nextFirstName}`,
      'child_profile',
    );
  }

  const refreshed = await getDoc(ref);
  return mapChildProfileDoc(refreshed.data() as ChildProfileDoc);
}

export async function deleteChildProfileFs(uid: string, childId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const ref = doc(db, 'childProfiles', childId);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `childProfiles/${childId}`);
  }
  if (!snap.exists()) return;
  const existing = snap.data() as ChildProfileDoc;
  const canDelete =
    existing.claimedByUid === uid ||
    (existing.handoverStatus !== 'claimed' && existing.guardianUid === uid);
  if (!canDelete) {
    throw new Error('Only the current owner or guardian can delete this profile.');
  }

  const batch = writeBatch(db);
  batch.delete(ref);
  if (existing.handoverInviteId) {
    const hRef = doc(db, 'childHandovers', existing.handoverInviteId);
    const hExists = await getDoc(hRef).then((s) => s.exists()).catch(() => false);
    if (hExists) batch.delete(hRef);
  }
  if (existing.guardianUid === uid && existing.handoverStatus !== 'claimed' && existing.sourceMemberId) {
    batch.update(doc(db, 'users', uid, 'familyMembers', existing.sourceMemberId), {
      childProfileId: '',
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `childProfiles/${childId}`);
  }

  await recordActivityEventFs(
    uid,
    'CHILD_PROFILE_DELETED',
    `Deleted childhood profile for ${existing.firstName}`,
    'child_profile',
  );
}

export async function prepareChildHandoverFs(
  uid: string,
  childId: string,
  input: { shareMode: 'email' | 'link'; targetEmail?: string },
): Promise<{ handover: ChildHandoverSummary; handoverCode: string }> {
  const user = requireVerifiedCurrentUser();
  const childRef = doc(db, 'childProfiles', childId);
  let childSnap;
  try {
    childSnap = await getDoc(childRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `childProfiles/${childId}`);
  }
  if (!childSnap.exists()) throw new Error('Child profile not found.');
  const child = childSnap.data() as ChildProfileDoc;
  if (child.guardianUid !== uid || child.handoverStatus === 'claimed') {
    throw new Error('Only the parent or guardian can hand over an unclaimed profile.');
  }
  if (!isAtLeast18Ymd(child.birthDate)) {
    throw new Error('Handover is locked until this person turns 18.');
  }

  const targetEmail = clamp(input.targetEmail, 254).toLowerCase();
  const shareMode: 'email' | 'link' = input.shareMode === 'email' ? 'email' : 'link';
  if (shareMode === 'email') {
    if (!isValidEmailFormat(targetEmail)) {
      throw new Error('Enter a valid email address for the 18-year-old.');
    }
    if (user.email && targetEmail === user.email.trim().toLowerCase()) {
      throw new Error('Use the young adult email address, not your guardian email.');
    }
  } else if (targetEmail && !isValidEmailFormat(targetEmail)) {
    throw new Error('Enter a valid email address or switch to a secret handover link.');
  }

  const handoverCode = generateInviteCode();
  const handoverCodeHash = await sha256Hex(handoverCode);
  const handoverId = `chov_${handoverCodeHash}`;
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000));
  const adultDate = getEighteenthBirthdayDate(child.birthDate) || new Date(Date.now() - 1000);
  const becomesAdultTs = Timestamp.fromDate(adultDate);

  const batch = writeBatch(db);
  if (child.handoverInviteId && child.handoverInviteId !== handoverId) {
    batch.update(doc(db, 'childHandovers', child.handoverInviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'childHandovers', handoverId), {
    id: handoverId,
    numericId: toNumericId(handoverId),
    childId,
    guardianUid: uid,
    guardianName: clamp(child.guardianName, 120) || 'Parent / Guardian',
    childFirstName: clamp(child.firstName, 80) || 'Relative',
    handoverCodeHash,
    targetEmail: shareMode === 'email' ? targetEmail : targetEmail || '',
    shareMode,
    status: 'pending',
    claimedByUid: '',
    becomesAdultAt: becomesAdultTs,
    expiresAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(childRef, {
    handoverStatus: 'ready_at_18',
    handoverTargetEmail: shareMode === 'email' ? targetEmail : targetEmail || '',
    handoverInviteId: handoverId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `childProfiles/${childId}`);
  }

  void recordEngagementMetricFs({ childHandovers: 1 });
  await recordActivityEventFs(
    uid,
    'CHILD_HANDOVER_PREPARED',
    `Prepared 18+ profile handover for ${child.firstName}`,
    'child_profile',
  );

  return {
    handoverCode,
    handover: {
      id: handoverId,
      numericId: toNumericId(handoverId),
      childId,
      guardianUid: uid,
      guardianName: clamp(child.guardianName, 120) || 'Parent / Guardian',
      childFirstName: clamp(child.firstName, 80) || 'Relative',
      targetEmail,
      shareMode,
      status: 'pending',
      claimedByUid: '',
      becomesAdultAt: adultDate.toISOString(),
      expiresAt: expiresAt.toDate().toISOString(),
      claimedAt: null,
      createdAt: new Date().toISOString(),
      handoverCode,
    },
  };
}

export async function lookupChildHandoverByCodeFs(
  uid: string,
  handoverCode: string,
): Promise<ChildHandoverSummary> {
  requireVerifiedCurrentUser();
  const cleanCode = handoverCode.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(cleanCode)) {
    throw new Error('Invalid handover code format.');
  }
  const hash = await sha256Hex(cleanCode);
  const handoverId = `chov_${hash}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'childHandovers', handoverId));
  } catch {
    throw new Error('Handover code was not found or is restricted to another account.');
  }
  if (!snap.exists()) {
    throw new Error('Handover code was not found or has already been claimed.');
  }
  const h = snap.data() as ChildHandoverDoc;
  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  if (blockedUids.has(h.guardianUid) || h.guardianUid === uid) {
    throw new Error('This handover link is unavailable for your account.');
  }
  if (h.status !== 'pending' || tsToMs(h.expiresAt) <= Date.now()) {
    throw new Error('This handover link is no longer active.');
  }
  if (tsToMs(h.becomesAdultAt) > Date.now()) {
    throw new Error('This childhood record cannot be handed over until age 18.');
  }
  return mapChildHandoverDoc(h, cleanCode);
}

export async function claimChildHandoverFs(
  uid: string,
  input: { handoverId?: string; handoverCode?: string },
): Promise<ChildProfileRecord> {
  requireVerifiedCurrentUser();
  let resolvedId = clamp(input.handoverId, 128);
  if (!resolvedId && input.handoverCode) {
    const hash = await sha256Hex(input.handoverCode.trim());
    resolvedId = `chov_${hash}`;
  }
  if (!resolvedId || !/^chov_[a-f0-9]{64}$/.test(resolvedId)) {
    throw new Error('Enter a valid handover code.');
  }

  const hRef = doc(db, 'childHandovers', resolvedId);
  let hSnap;
  try {
    hSnap = await getDoc(hRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `childHandovers/${resolvedId}`);
  }
  if (!hSnap.exists()) throw new Error('Handover invitation was not found.');
  const h = hSnap.data() as ChildHandoverDoc;
  if (h.guardianUid === uid) {
    throw new Error('Only the person turning 18 can claim this handover.');
  }
  if (h.status !== 'pending' || tsToMs(h.expiresAt) <= Date.now()) {
    throw new Error('This handover invitation is no longer pending.');
  }
  if (tsToMs(h.becomesAdultAt) > Date.now()) {
    throw new Error('Handover becomes available on your 18th birthday.');
  }

  const batch = writeBatch(db);
  batch.update(hRef, {
    status: 'claimed',
    claimedByUid: uid,
    claimedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'childProfiles', h.childId), {
    handoverStatus: 'claimed',
    claimedByUid: uid,
    claimedAt: serverTimestamp(),
    guardianUid: '',
    approvedCloseFamilyUids: [],
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `childProfiles/${h.childId}`);
  }

  const childSnap = await getDoc(doc(db, 'childProfiles', h.childId));
  if (!childSnap.exists()) {
    throw new Error('Childhood profile claimed, please reload to review.');
  }

  await recordActivityEventFs(
    uid,
    'CHILD_HANDOVER_CLAIMED',
    `Claimed your childhood heritage profile from ${h.guardianName} — ready to review`,
    'child_profile',
  );

  return mapChildProfileDoc(childSnap.data() as ChildProfileDoc);
}

export async function completeChildHandoverReviewFs(
  uid: string,
  childId: string,
  decision: {
    action: 'keep' | 'delete';
    firstName?: string;
    lastName?: string;
    birthDate?: string;
    gender?: string;
    originPlaceName?: string;
    originPlaceCountry?: string;
    approvedCloseFamilyUids?: string[];
    copyToMyPrivateProfile?: boolean;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  if (decision.action === 'delete') {
    await deleteChildProfileFs(uid, childId);
    return;
  }

  const ref = doc(db, 'childProfiles', childId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Profile not found.');
  const existing = snap.data() as ChildProfileDoc;
  if (existing.claimedByUid !== uid || existing.handoverStatus !== 'claimed') {
    throw new Error('Only the claimed owner can complete this review.');
  }

  const firstName = decision.firstName !== undefined ? clamp(decision.firstName, 80) : existing.firstName;
  const lastName = decision.lastName !== undefined ? clamp(decision.lastName, 80) : existing.lastName;
  const birthDate = decision.birthDate !== undefined ? clamp(decision.birthDate, 10) : existing.birthDate;
  const adultDate = getEighteenthBirthdayDate(birthDate);
  const originPlaceName =
    decision.originPlaceName !== undefined ? clamp(decision.originPlaceName, 120) : existing.originPlaceName;
  const originPlaceCountry =
    decision.originPlaceCountry !== undefined ? clamp(decision.originPlaceCountry, 100) : existing.originPlaceCountry;

  try {
    await updateDoc(ref, {
      guardianUid: '',
      firstName: firstName || existing.firstName,
      lastName,
      birthDate: isValidIsoYmd(birthDate) ? birthDate : existing.birthDate,
      becomesAdultAt: adultDate ? Timestamp.fromDate(adultDate) : existing.becomesAdultAt,
      gender: decision.gender !== undefined ? safeGender(decision.gender) : existing.gender,
      originPlaceName,
      originPlaceCountry,
      approvedCloseFamilyUids: [],
      reviewCompletedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `childProfiles/${childId}`);
  }

  if (decision.copyToMyPrivateProfile) {
    const [userSnap, fieldVisDocs] = await Promise.all([
      getUserDocFresh(uid).catch(() => null),
      listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
        () => [] as UserFieldVisibilityDoc[],
      ),
    ]);
    if (userSnap && userSnap.exists()) {
      const userDoc = userSnap.data() as UserAccountDoc;
      const fv = mergeFieldVisibilityFromSubcollectionAndLegacy(
        fieldVisDocs,
        userDoc.fieldVisibility,
        userDoc.visibility,
      );
      await updateUserProfileFs(uid, {
        firstName: firstName || userDoc.firstName,
        lastName: lastName || userDoc.lastName,
        birthDate: isValidIsoYmd(birthDate) ? birthDate : userDoc.birthDate,
        fieldVisibility: {
          ...fv,
          birthDate: 'private',
          originSummary: 'private',
        },
        originSummary:
          originPlaceName && originPlaceCountry
            ? `${originPlaceName}, ${originPlaceCountry}`
            : originPlaceName || userDoc.originSummary,
      }).catch(() => {});

      if (originPlaceName && originPlaceCountry) {
        const existingPlaces = await getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]);
        const hasHome = existingPlaces.some(
          (p) => p.connectionType === 'origin' || p.connectionType === 'family_ancestral',
        );
        if (!hasHome) {
          await addPlaceConnectionFs(uid, {
            name: originPlaceName,
            country: originPlaceCountry,
            placeType: 'village',
            connectionType: 'origin',
            humanLabel: 'Home Place',
            visibility: 'private',
          }).catch(() => {});
        }
      }
    }
  }

  await recordActivityEventFs(
    uid,
    'CHILD_HANDOVER_REVIEWED',
    `Completed 18+ review of childhood profile for ${firstName || existing.firstName}`,
    'child_profile',
  );
}

// ---------------------------------------------------------------------------
// Single-Branch Family Wall (Text, Photo, Voice Notes, Tags, Reactions, Comments, Reports)
// ---------------------------------------------------------------------------

const WALL_PHOTO_MIME_SET = new Set(['image/jpeg', 'image/png', 'image/webp']);
const WALL_AUDIO_MIME_SET = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
]);
const SAFE_WALL_STORAGE_PATH_RE = /^[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{1,128}$/;

function isSingleBranchScope(scope: BranchScope): scope is SingleBranchScope {
  return (
    scope === 'ancestors' ||
    scope === 'descendants' ||
    scope === 'siblings' ||
    scope === 'spouse_children' ||
    scope === 'person'
  );
}

async function probeReadableDoc(ref: ReturnType<typeof doc>): Promise<'ok' | 'denied' | 'missing'> {
  try {
    const snap = await getDocFromServer(ref);
    return snap.exists() ? 'ok' : 'missing';
  } catch (error) {
    if (isPermissionDeniedError(error)) return 'denied';
    try {
      const cached = await getDoc(ref);
      return cached.exists() ? 'ok' : 'missing';
    } catch (innerErr) {
      if (isPermissionDeniedError(innerErr)) return 'denied';
      return 'ok';
    }
  }
}

function buildWallTaggableCandidatesForOwner(
  uid: string,
  selfName: string,
  members: FamilyMemberWithPerson[],
  scope: SingleBranchScope,
  rootPersonId: number,
  blockedUids: Set<string>,
  blockedMemberIds: Set<string>,
): BranchWallTaggableCandidate[] {
  const scoped = filterMembersForBranch(members, scope, rootPersonId);
  const candidates: BranchWallTaggableCandidate[] = [
    {
      key: `self_${uid}`,
      label: selfName || 'You',
      relationshipLabel: 'You',
      isLiving: true,
      linkedUid: uid,
      personNumericId: 0,
      memberId: '',
      canTag: true,
    },
  ];
  const seenKeys = new Set<string>([`uid:${uid}`]);

  for (const m of scoped) {
    if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) continue;
    if (m.linkedUid && blockedUids.has(m.linkedUid)) continue;
    if (m.memberDocId && blockedMemberIds.has(m.memberDocId)) continue;

    const label = clamp(`${m.firstName} ${m.lastName || ''}`.trim(), 80);
    if (!label) continue;
    const dedupKey = m.linkedUid
      ? `uid:${m.linkedUid}`
      : m.memberDocId
        ? `mem:${m.memberDocId}`
        : `pid:${m.personId}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    if (!m.isLiving) {
      candidates.push({
        key: `mem_${m.memberDocId || m.personId}`,
        label,
        relationshipLabel: m.relationshipType === 'other' ? 'In memory' : `${m.relationshipType} (In memory)`,
        isLiving: false,
        linkedUid: '',
        personNumericId: m.personId,
        memberId: m.memberDocId || '',
        canTag: true,
      });
    } else if (m.hasAccount && m.linkedUid && isValidSafeDocId(m.linkedUid)) {
      candidates.push({
        key: `uid_${m.linkedUid}`,
        label,
        relationshipLabel: m.relationshipType === 'other' ? 'Joined relative' : m.relationshipType,
        isLiving: true,
        linkedUid: m.linkedUid,
        personNumericId: m.personId,
        memberId: m.memberDocId || '',
        canTag: true,
      });
    } else {
      candidates.push({
        key: `unjoined_${m.memberDocId || m.personId}`,
        label,
        relationshipLabel: m.relationshipType === 'other' ? 'Relative' : m.relationshipType,
        isLiving: true,
        linkedUid: '',
        personNumericId: m.personId,
        memberId: m.memberDocId || '',
        canTag: false,
        disabledReason: 'Living person who has not joined GeoSmart cannot be tagged.',
      });
    }
  }

  return candidates;
}

function buildWallTaggableCandidatesForSharedBranch(
  uid: string,
  selfName: string,
  sb: SharedBranchSummary,
  blockedUids: Set<string>,
): BranchWallTaggableCandidate[] {
  const candidates: BranchWallTaggableCandidate[] = [];
  const seenKeys = new Set<string>();

  if (!blockedUids.has(sb.ownerUid)) {
    seenKeys.add(`uid:${sb.ownerUid}`);
    candidates.push({
      key: `owner_${sb.ownerUid}`,
      label: clamp(sb.ownerName, 80) || 'Branch owner',
      relationshipLabel: 'Branch owner',
      isLiving: true,
      linkedUid: sb.ownerUid,
      personNumericId: 0,
      memberId: '',
      canTag: true,
    });
  }

  if (!seenKeys.has(`uid:${uid}`)) {
    seenKeys.add(`uid:${uid}`);
    candidates.push({
      key: `self_${uid}`,
      label: selfName || 'You',
      relationshipLabel: 'You',
      isLiving: true,
      linkedUid: uid,
      personNumericId: 0,
      memberId: '',
      canTag: true,
    });
  }

  for (const m of sb.members) {
    if (isUnder18Ymd(m.birthDate)) continue;
    if (m.linkedUid && blockedUids.has(m.linkedUid)) continue;

    const label = clamp(`${m.firstName} ${m.lastName || ''}`.trim(), 80);
    if (!label) continue;
    const dedupKey = m.linkedUid
      ? `uid:${m.linkedUid}`
      : m.sourceMemberId
        ? `src:${m.sourceMemberId}`
        : `sbm:${m.id}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    if (!m.isLiving) {
      candidates.push({
        key: `sbm_${m.id}`,
        label,
        relationshipLabel: `${m.relationshipType} (In memory)`,
        isLiving: false,
        linkedUid: '',
        personNumericId: m.sourceMemberNumericId || m.numericId,
        memberId: m.sourceMemberId || m.id,
        canTag: true,
      });
    } else if (m.linkedUid && isValidSafeDocId(m.linkedUid)) {
      candidates.push({
        key: `uid_${m.linkedUid}`,
        label,
        relationshipLabel: m.relationshipType,
        isLiving: true,
        linkedUid: m.linkedUid,
        personNumericId: m.sourceMemberNumericId || m.numericId,
        memberId: m.sourceMemberId || m.id,
        canTag: true,
      });
    } else {
      candidates.push({
        key: `unjoined_${m.id}`,
        label,
        relationshipLabel: m.relationshipType,
        isLiving: true,
        linkedUid: '',
        personNumericId: m.sourceMemberNumericId || m.numericId,
        memberId: m.sourceMemberId || m.id,
        canTag: false,
        disabledReason: 'Living person who has not joined GeoSmart cannot be tagged.',
      });
    }
  }

  return candidates;
}

export async function getAccessibleWallBranchesFs(uid: string): Promise<AccessibleWallBranch[]> {
  requireVerifiedCurrentUser();
  const [overview, members, sharedWithMe, ownedSharedSnap, blockedSets] = await Promise.all([
    getUserOverviewFs(uid),
    getUserFamilyFs(uid),
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
    getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', uid))).catch(() => null),
    getBlockedLookupSetsFs(uid),
  ]);

  const ownerName =
    clamp(
      overview.user.displayName || `${overview.person.firstName} ${overview.person.lastName}`,
      120,
    ) || 'You';
  const minorPersonIds = new Set(
    members
      .filter((m) => m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate))
      .map((m) => m.personId),
  );

  // Map existing owned sharedBranches docs so we know which own branches are active/shared
  const ownedSharedMap = new Map<string, { invitedCount: number; updatedAt: string | null }>();
  if (ownedSharedSnap) {
    for (const d of ownedSharedSnap.docs) {
      const data = d.data() as SharedBranchDoc;
      const uniqueInvited = new Set<string>([
        ...(Array.isArray(data.viewerUids) ? data.viewerUids : []),
        ...(Array.isArray(data.contributorUids) ? data.contributorUids : []),
        ...(Array.isArray(data.editorUids) ? data.editorUids : []),
      ]);
      uniqueInvited.delete(uid);
      ownedSharedMap.set(d.id, {
        invitedCount: uniqueInvited.size,
        updatedAt: data.updatedAt ? tsToIso(data.updatedAt) : data.createdAt ? tsToIso(data.createdAt) : null,
      });
    }
  }

  // Probe latest post timestamp (limit 1) only on branches that actually exist in Firestore (quota-safe)
  const activeBranchKeysToProbe = Array.from(
    new Set<string>([
      ...Array.from(ownedSharedMap.keys()),
      ...sharedWithMe
        .filter((sb) => isSingleBranchScope(sb.branchScope) && sb.branchId !== 'all' && !blockedSets.blockedUids.has(sb.ownerUid))
        .map((sb) => sb.branchKey),
    ]),
  ).slice(0, 20);

  const latestPostAtByBranchKey = new Map<string, string>();
  if (activeBranchKeysToProbe.length > 0) {
    await Promise.all(
      activeBranchKeysToProbe.map(async (bk) => {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'sharedBranches', bk, 'wallPosts'),
              orderBy('createdAt', 'desc'),
              limit(1),
            ),
          );
          const firstDoc = snap.docs[0]?.data() as BranchWallPostDoc | undefined;
          if (firstDoc?.createdAt) {
            latestPostAtByBranchKey.set(bk, tsToIso(firstDoc.createdAt));
          }
        } catch {
          // Ignore probe errors on individual branches; fallback to branch updatedAt
        }
      }),
    );
  }

  const results: AccessibleWallBranch[] = [];
  const ownOptions = buildBranchOptions(members);
  for (const opt of ownOptions) {
    if (!isSingleBranchScope(opt.branchScope) || opt.branchId === 'all') continue;
    if (opt.branchScope === 'person' && minorPersonIds.has(opt.branchRootPersonId)) continue;
    const branchKey = `${uid}__${opt.branchId}`;
    const ownedMeta = ownedSharedMap.get(branchKey);
    const latestPostAt = latestPostAtByBranchKey.get(branchKey) || null;
    const lastActivityAt = latestPostAt || ownedMeta?.updatedAt || null;
    const invitedCount = ownedMeta?.invitedCount || 0;
    const isSharedOrActive = Boolean(latestPostAt || invitedCount > 0 || ownedMeta);
    results.push({
      branchKey,
      branchOwnerUid: uid,
      branchOwnerName: ownerName,
      branchId: opt.branchId,
      branchScope: opt.branchScope,
      branchRootPersonId: opt.branchRootPersonId,
      branchLabel: opt.branchLabel,
      accessRole: 'owner',
      description: opt.description,
      memberCount: opt.memberCount,
      isSharedOrActive,
      invitedCount,
      lastActivityAt,
      taggableCandidates: buildWallTaggableCandidatesForOwner(
        uid,
        ownerName,
        members,
        opt.branchScope,
        opt.branchRootPersonId,
        blockedSets.blockedUids,
        blockedSets.blockedMemberIds,
      ),
    });
  }

  for (const sb of sharedWithMe) {
    if (!isSingleBranchScope(sb.branchScope) || sb.branchId === 'all') continue;
    if (blockedSets.blockedUids.has(sb.ownerUid)) continue;
    const latestPostAt = latestPostAtByBranchKey.get(sb.branchKey) || null;
    const lastActivityAt = latestPostAt || sb.updatedAt || null;
    results.push({
      branchKey: sb.branchKey,
      branchOwnerUid: sb.ownerUid,
      branchOwnerName: sb.ownerName,
      branchId: sb.branchId,
      branchScope: sb.branchScope,
      branchRootPersonId: sb.branchRootPersonId,
      branchLabel: `${sb.ownerName} — ${sb.branchLabel}`,
      accessRole: sb.myPermission,
      description: `Shared by ${sb.ownerName} (${sb.myPermission} access)`,
      memberCount: sb.members.length,
      isSharedOrActive: true,
      invitedCount: sb.viewerUids?.length || 0,
      lastActivityAt,
      taggableCandidates: buildWallTaggableCandidatesForSharedBranch(
        uid,
        ownerName,
        sb,
        blockedSets.blockedUids,
      ),
    });
  }

  // Sort cleanly:
  // 1) Active / shared branches ordered by most recent activity (newest first), then A-Z
  // 2) Main structural family groups with members (A-Z)
  // 3) Individual / empty branches (A-Z)
  const getTier = (b: AccessibleWallBranch): number => {
    if (b.isSharedOrActive) return 0;
    if (b.branchScope !== 'person' && b.memberCount > 0) return 1;
    if (b.memberCount > 0) return 2;
    return 3;
  };
  results.sort((a, b) => {
    const tierDiff = getTier(a) - getTier(b);
    if (tierDiff !== 0) return tierDiff;
    if (getTier(a) === 0) {
      const aMs = a.lastActivityAt ? Date.parse(a.lastActivityAt) || 0 : 0;
      const bMs = b.lastActivityAt ? Date.parse(b.lastActivityAt) || 0 : 0;
      if (aMs !== bMs) return bMs - aMs;
    }
    return a.branchLabel.localeCompare(b.branchLabel);
  });

  return results;
}

export async function listBranchWallPostsFs(uid: string, branchKey: string): Promise<BranchWallPost[]> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey)) return [];

  const [blockedSets, branchSnap] = await Promise.all([
    getBlockedLookupSetsFs(uid),
    getDoc(doc(db, 'sharedBranches', branchKey)).catch((err) => {
      if (isPermissionDeniedError(err)) return null;
      throw err;
    }),
  ]);

  if (!branchSnap || !branchSnap.exists()) {
    return [];
  }
  const sb = branchSnap.data() as SharedBranchDoc;
  if (!isSingleBranchScope(sb.branchScope) || sb.branchId === 'all') {
    return [];
  }
  if (sb.ownerUid !== uid && blockedSets.blockedUids.has(sb.ownerUid)) {
    return [];
  }

  const isOwner = sb.ownerUid === uid;
  const postsPath = `sharedBranches/${branchKey}/wallPosts`;
  let postDocs: BranchWallPostDoc[] = [];
  try {
    const snap = await getDocs(collection(db, postsPath));
    postDocs = snap.docs.map((d) => d.data() as BranchWallPostDoc);
  } catch (error) {
    if (isPermissionDeniedError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, postsPath);
  }

  // Bidirectional block check pass 1: immediately drop posts from users the viewer blocked.
  const candidatePosts = postDocs.filter(
    (p) => p.authorUid === uid || !blockedSets.blockedUids.has(p.authorUid),
  );

  // Bidirectional block check pass 2: silently verify no remaining author has blocked the viewer.
  const authorBlockVerdict = new Map<string, boolean>([[uid, true]]);
  const firstPostIdByAuthor = new Map<string, string>();
  for (const p of candidatePosts) {
    if (p.authorUid !== uid && !firstPostIdByAuthor.has(p.authorUid)) {
      firstPostIdByAuthor.set(p.authorUid, p.id);
    }
  }
  await Promise.all(
    Array.from(firstPostIdByAuthor.entries()).map(async ([authorUid, samplePostId]) => {
      const verdict = await probeReadableDoc(
        doc(db, 'sharedBranches', branchKey, 'wallPosts', samplePostId),
      );
      authorBlockVerdict.set(authorUid, verdict !== 'denied');
    }),
  );

  const visiblePosts = candidatePosts
    .filter((p) => authorBlockVerdict.get(p.authorUid) !== false)
    .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

  if (visiblePosts.length === 0) return [];

  // Load comments, reactions, and authorized reports per visible post
  const rawSubData = await Promise.all(
    visiblePosts.map(async (post) => {
      const [commentsSnap, reactionsSnap, reportsSnap, myReportSnap] = await Promise.all([
        getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', post.id, 'comments')).catch(() => null),
        getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', post.id, 'reactions')).catch(() => null),
        isOwner
          ? getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', post.id, 'reports')).catch(() => null)
          : Promise.resolve(null),
        !isOwner
          ? getDoc(doc(db, 'sharedBranches', branchKey, 'wallPosts', post.id, 'reports', uid)).catch(() => null)
          : Promise.resolve(null),
      ]);

      const comments = commentsSnap
        ? commentsSnap.docs.map((d) => d.data() as BranchWallCommentDoc)
        : [];
      const reactions = reactionsSnap
        ? reactionsSnap.docs.map((d) => d.data() as BranchWallReactionDoc)
        : [];
      const reports: BranchWallReportDoc[] = reportsSnap
        ? reportsSnap.docs.map((d) => d.data() as BranchWallReportDoc)
        : myReportSnap && myReportSnap.exists()
          ? [myReportSnap.data() as BranchWallReportDoc]
          : [];

      return { post, comments, reactions, reports };
    }),
  );

  // Probe any commenter/reactor whose block verdict hasn't been checked yet
  const unprobedSecondary = new Map<string, ReturnType<typeof doc>>();
  for (const row of rawSubData) {
    for (const c of row.comments) {
      if (
        c.authorUid !== uid &&
        !blockedSets.blockedUids.has(c.authorUid) &&
        !authorBlockVerdict.has(c.authorUid) &&
        !unprobedSecondary.has(c.authorUid)
      ) {
        unprobedSecondary.set(
          c.authorUid,
          doc(db, 'sharedBranches', branchKey, 'wallPosts', row.post.id, 'comments', c.id),
        );
      }
    }
    for (const r of row.reactions) {
      if (
        r.uid !== uid &&
        !blockedSets.blockedUids.has(r.uid) &&
        !authorBlockVerdict.has(r.uid) &&
        !unprobedSecondary.has(r.uid)
      ) {
        unprobedSecondary.set(
          r.uid,
          doc(db, 'sharedBranches', branchKey, 'wallPosts', row.post.id, 'reactions', r.uid),
        );
      }
    }
  }

  if (unprobedSecondary.size > 0) {
    await Promise.all(
      Array.from(unprobedSecondary.entries()).map(async ([otherUid, sampleRef]) => {
        const verdict = await probeReadableDoc(sampleRef);
        authorBlockVerdict.set(otherUid, verdict !== 'denied');
      }),
    );
  }

  return rawSubData.map(({ post, comments, reactions, reports }) => {
    const visibleComments: BranchWallComment[] = comments
      .filter(
        (c) =>
          c.authorUid === uid ||
          (!blockedSets.blockedUids.has(c.authorUid) && authorBlockVerdict.get(c.authorUid) !== false),
      )
      .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt))
      .map((c) => ({
        id: c.id,
        numericId: c.numericId,
        branchKey: c.branchKey,
        postId: c.postId,
        authorUid: c.authorUid,
        authorName: c.authorName,
        body: c.body,
        canDelete: isOwner || c.authorUid === uid,
        createdAt: tsToIso(c.createdAt),
      }));

    const visibleReactions: BranchWallReaction[] = reactions
      .filter(
        (r) =>
          r.uid === uid ||
          (!blockedSets.blockedUids.has(r.uid) && authorBlockVerdict.get(r.uid) !== false),
      )
      .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt))
      .map((r) => ({
        uid: r.uid,
        numericId: r.numericId,
        branchKey: r.branchKey,
        postId: r.postId,
        responderName: r.responderName,
        reactionType: r.reactionType,
        createdAt: tsToIso(r.createdAt),
        updatedAt: tsToIso(r.updatedAt),
      }));

    const reactionCounts: Record<BranchWallReactionType, number> = {
      heart: 0,
      celebrate: 0,
      warmth: 0,
      amen: 0,
    };
    let myReaction: BranchWallReactionType | null = null;
    for (const r of visibleReactions) {
      reactionCounts[r.reactionType] = (reactionCounts[r.reactionType] || 0) + 1;
      if (r.uid === uid) myReaction = r.reactionType;
    }

    const mappedReports: BranchWallReport[] = reports
      .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt))
      .map((rep) => ({
        id: rep.id,
        numericId: rep.numericId,
        branchKey: rep.branchKey,
        postId: rep.postId,
        reporterUid: rep.reporterUid,
        reporterName: rep.reporterName,
        reason: rep.reason,
        details: rep.details,
        status: 'open',
        createdAt: tsToIso(rep.createdAt),
      }));

    const safeTagged = Array.isArray(post.taggedPeople)
      ? post.taggedPeople.filter(
          (tp) =>
            tp &&
            typeof tp.label === 'string' &&
            (!tp.isLiving || (Boolean(tp.linkedUid) && !blockedSets.blockedUids.has(tp.linkedUid) && authorBlockVerdict.get(tp.linkedUid) !== false)),
        )
      : [];

    return {
      id: post.id,
      numericId: post.numericId,
      branchKey: post.branchKey,
      branchOwnerUid: post.branchOwnerUid,
      branchOwnerName: post.branchOwnerName,
      branchId: post.branchId,
      branchScope: post.branchScope,
      branchRootPersonId: post.branchRootPersonId || 0,
      branchLabel: post.branchLabel,
      authorUid: post.authorUid,
      authorName: post.authorName,
      postType: post.postType,
      mediaType: post.mediaType,
      contentType: post.contentType,
      fileSize: post.fileSize || 0,
      storagePath: post.storagePath || '',
      body: post.body || '',
      taggedPeople: safeTagged,
      comments: visibleComments,
      reactions: visibleReactions,
      myReaction,
      reactionCounts,
      totalReactions: visibleReactions.length,
      reports: isOwner ? mappedReports : [],
      myReport: mappedReports.find((r) => r.reporterUid === uid) || null,
      canDelete: isOwner || post.authorUid === uid,
      createdAt: tsToIso(post.createdAt),
      updatedAt: tsToIso(post.updatedAt),
    };
  });
}

export async function saveBranchWallPhotoFallbackFs(
  uid: string,
  branchKey: string,
  payload: {
    dataUrl: string;
    contentType: 'image/jpeg' | 'image/png' | 'image/webp';
    fileSize: number;
  },
): Promise<{ storagePath: string; contentType: string; fileSize: number }> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey)) {
    throw new Error('Select a valid single family branch.');
  }
  if (!INLINE_PHOTO_MIME_SET.has(payload.contentType)) {
    throw new Error('Photos must be JPEG, PNG, or WebP.');
  }
  if (
    typeof payload.dataUrl !== 'string' ||
    payload.dataUrl.length < 30 ||
    payload.dataUrl.length > 750000 ||
    !INLINE_PHOTO_DATA_URL_RE.test(payload.dataUrl)
  ) {
    throw new Error('Photo is too large to save directly.');
  }

  const branches = await getAccessibleWallBranchesFs(uid);
  const selectedBranch = branches.find((b) => b.branchKey === branchKey);
  if (!selectedBranch || selectedBranch.branchId === 'all') {
    throw new Error('You must select a single family branch you have access to.');
  }

  if (selectedBranch.branchOwnerUid === uid) {
    const sbSnap = await getDoc(doc(db, 'sharedBranches', selectedBranch.branchKey)).catch(() => null);
    if (!sbSnap || !sbSnap.exists()) {
      await syncOwnerSharedBranchFs(
        uid,
        selectedBranch.branchOwnerName,
        selectedBranch.branchId,
        selectedBranch.branchScope,
        selectedBranch.branchRootPersonId,
        selectedBranch.branchLabel,
      );
    }
  }

  const cleanSize = Math.max(1, Math.min(524288, Math.floor(payload.fileSize || 1)));
  const mediaId = generateSafeId('wmedia');
  const mediaPath = `sharedBranches/${branchKey}/wallMedia/${mediaId}`;
  try {
    await setDoc(doc(db, 'sharedBranches', branchKey, 'wallMedia', mediaId), {
      id: mediaId,
      branchKey,
      ownerUid: uid,
      contentType: payload.contentType,
      fileSize: cleanSize,
      dataUrl: payload.dataUrl,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, mediaPath);
  }

  return {
    storagePath: `${uid}/${mediaId}`,
    contentType: payload.contentType,
    fileSize: cleanSize,
  };
}

export async function getBranchWallPhotoFallbackFs(
  branchKey: string,
  storagePath: string,
): Promise<string | null> {
  if (!isValidSafeDocId(branchKey)) return null;
  const mediaId = extractMediaIdFromStoragePath(storagePath);
  if (!mediaId) return null;
  const snap = await getDoc(doc(db, 'sharedBranches', branchKey, 'wallMedia', mediaId)).catch(() => null);
  if (!snap || !snap.exists()) return null;
  const dataUrl = snap.data()?.dataUrl;
  return typeof dataUrl === 'string' && INLINE_PHOTO_DATA_URL_RE.test(dataUrl) ? dataUrl : null;
}

export async function deleteBranchWallPhotoFallbackFs(
  branchKey: string,
  storagePath: string,
): Promise<void> {
  if (!isValidSafeDocId(branchKey)) return;
  const mediaId = extractMediaIdFromStoragePath(storagePath);
  if (!mediaId) return;
  await deleteDoc(doc(db, 'sharedBranches', branchKey, 'wallMedia', mediaId)).catch(() => {});
}

export async function createBranchWallPostFs(
  uid: string,
  input: {
    branchKey: string;
    postType: BranchWallPostType;
    mediaType: BranchWallMediaType;
    contentType?: string;
    fileSize?: number;
    storagePath?: string;
    body?: string;
    taggedPeople?: BranchWallTaggedPerson[];
  },
): Promise<string> {
  const user = requireVerifiedCurrentUser();
  if (!isValidSafeDocId(input.branchKey)) {
    throw new Error('Select a valid single family branch.');
  }
  if ((input.contentType || '').toLowerCase().startsWith('video/')) {
    throw new Error('Videos are not supported on the Family Wall yet.');
  }

  const branches = await getAccessibleWallBranchesFs(uid);
  const selectedBranch = branches.find((b) => b.branchKey === input.branchKey);
  if (!selectedBranch || selectedBranch.branchId === 'all') {
    throw new Error('You must select a single family branch you have access to.');
  }

  const cleanBody = clamp(input.body, 4000);
  let postType: BranchWallPostType = input.postType;
  let mediaType: BranchWallMediaType = input.mediaType;
  let contentType = (input.contentType || 'text/plain').split(';')[0].trim().toLowerCase();
  let fileSize = Number.isFinite(input.fileSize) ? Math.max(0, Math.trunc(input.fileSize!)) : 0;
  let storagePath = (input.storagePath || '').trim();

  if (postType === 'text') {
    if (!cleanBody) throw new Error('Write a message before posting to this branch wall.');
    mediaType = 'none';
    contentType = 'text/plain';
    fileSize = 0;
    storagePath = '';
  } else if (postType === 'photo') {
    mediaType = 'photo';
    if (!WALL_PHOTO_MIME_SET.has(contentType)) {
      throw new Error('Photos must be JPEG, PNG, or WebP.');
    }
    if (!SAFE_WALL_STORAGE_PATH_RE.test(storagePath) || !storagePath.startsWith(`${uid}/`) || fileSize <= 0) {
      throw new Error('Photo upload did not complete. Please try again.');
    }
  } else if (postType === 'voice_note') {
    mediaType = 'audio';
    if (!WALL_AUDIO_MIME_SET.has(contentType)) {
      throw new Error('Voice notes must use a supported audio format.');
    }
    if (!SAFE_WALL_STORAGE_PATH_RE.test(storagePath) || !storagePath.startsWith(`${uid}/`) || fileSize <= 0) {
      throw new Error('Voice note upload did not complete. Please try again.');
    }
  } else {
    throw new Error('Only text updates, photos, and voice notes are supported on the Family Wall.');
  }

  const { blockedUids } = await getBlockedLookupSetsFs(uid);
  const safeTags: BranchWallTaggedPerson[] = [];
  for (const tag of (input.taggedPeople || []).slice(0, 5)) {
    const label = clamp(tag.label, 80);
    if (!label) continue;
    const isLiving = Boolean(tag.isLiving);
    const linkedUid = clamp(tag.linkedUid, 128);
    if (isLiving && (!linkedUid || !isValidSafeDocId(linkedUid))) {
      throw new Error(`${label} is a living relative who has not joined GeoSmart yet and cannot be tagged.`);
    }
    if (linkedUid && blockedUids.has(linkedUid)) continue;
    const memberId = tag.memberId && isValidSafeDocId(tag.memberId) ? tag.memberId : '';
    safeTags.push({
      label,
      isLiving,
      linkedUid: isLiving ? linkedUid : '',
      personNumericId: Math.max(0, Math.trunc(tag.personNumericId || 0)),
      memberId,
    });
  }

  // Ensure parent sharedBranches/{branchKey} exists if owner opens an unshared single branch
  if (selectedBranch.branchOwnerUid === uid) {
    const sbSnap = await getDoc(doc(db, 'sharedBranches', selectedBranch.branchKey)).catch(() => null);
    if (!sbSnap || !sbSnap.exists()) {
      await syncOwnerSharedBranchFs(
        uid,
        selectedBranch.branchOwnerName,
        selectedBranch.branchId,
        selectedBranch.branchScope,
        selectedBranch.branchRootPersonId,
        selectedBranch.branchLabel,
      );
    }
  }

  const userSnap = await getUserDocFresh(uid);
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const authorName =
    clamp(
      userDoc?.displayName ||
        `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` ||
        user.displayName ||
        'Family member',
      120,
    ) || 'Family member';

  const postId = generateSafeId('wpost');
  const docPath = `sharedBranches/${selectedBranch.branchKey}/wallPosts/${postId}`;
  const payload = {
    id: postId,
    numericId: toNumericId(postId),
    branchKey: selectedBranch.branchKey,
    branchOwnerUid: selectedBranch.branchOwnerUid,
    branchOwnerName: clamp(selectedBranch.branchOwnerName, 120) || 'Branch Owner',
    branchId: selectedBranch.branchId,
    branchScope: selectedBranch.branchScope,
    branchRootPersonId: Math.max(0, selectedBranch.branchRootPersonId || 0),
    branchLabel: clamp(selectedBranch.branchLabel, 120) || 'Family Branch',
    authorUid: uid,
    authorName,
    postType,
    mediaType,
    contentType,
    fileSize,
    storagePath,
    body: cleanBody,
    taggedPeople: safeTags,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, docPath), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  void recordEngagementMetricFs({ wallPosts: 1 }, { wallPosts: 1 });
  void recordActivityEventFs(
    uid,
    'BRANCH_WALL_POST_CREATED',
    `Posted ${postType === 'photo' ? 'a photo' : postType === 'voice_note' ? 'a voice note' : 'an update'} on ${selectedBranch.branchLabel}`,
    'branch',
  ).catch(() => undefined);

  return postId;
}

export async function updateBranchWallPostFs(
  uid: string,
  branchKey: string,
  postId: string,
  body: string,
): Promise<{ body: string }> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId)) {
    throw new Error('Invalid family wall post reference.');
  }

  const postPath = `sharedBranches/${branchKey}/wallPosts/${postId}`;
  const postRef = doc(db, 'sharedBranches', branchKey, 'wallPosts', postId);
  let existingData: { authorUid?: string; postType?: string } | null = null;
  try {
    const snap = await getDoc(postRef);
    if (!snap.exists()) {
      throw new Error('Post not found.');
    }
    existingData = snap.data() as { authorUid?: string; postType?: string };
  } catch (error) {
    if (error instanceof Error && error.message === 'Post not found.') throw error;
    handleFirestoreError(error, OperationType.GET, postPath);
  }

  if (existingData?.authorUid !== uid) {
    throw new Error('Only the author can edit this post.');
  }

  const cleanedBody = clamp(body, 4000);
  if (existingData?.postType === 'text' && !cleanedBody) {
    throw new Error('Please write something before saving your post.');
  }

  try {
    await updateDoc(postRef, {
      body: cleanedBody,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, postPath);
  }

  return { body: cleanedBody };
}

async function deleteWallPostCascadeFs(
  branchKey: string,
  postId: string,
  isBranchOwner: boolean,
  storagePath?: string | null,
): Promise<void> {
  const uid = auth.currentUser?.uid || '';
  const mediaId = extractMediaIdFromStoragePath(storagePath);
  const [commentsSnap, reactionsSnap, reportsSnap, wallMediaSnap] = await Promise.all([
    getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'comments')).catch(() => null),
    getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'reactions')).catch(() => null),
    isBranchOwner
      ? getDocs(collection(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'reports')).catch(() => null)
      : uid
        ? getDoc(doc(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'reports', uid)).catch(() => null)
        : Promise.resolve(null),
    mediaId
      ? getDoc(doc(db, 'sharedBranches', branchKey, 'wallMedia', mediaId)).catch(() => null)
      : Promise.resolve(null),
  ]);

  const refs: Array<ReturnType<typeof doc>> = [];
  if (commentsSnap) {
    for (const d of commentsSnap.docs) refs.push(d.ref);
  }
  if (reactionsSnap) {
    for (const d of reactionsSnap.docs) refs.push(d.ref);
  }
  if (isBranchOwner && reportsSnap && 'docs' in reportsSnap) {
    for (const d of reportsSnap.docs) refs.push(d.ref);
  } else if (!isBranchOwner && reportsSnap && 'exists' in reportsSnap && reportsSnap.exists()) {
    refs.push(reportsSnap.ref);
  }
  if (wallMediaSnap && wallMediaSnap.exists()) {
    refs.push(wallMediaSnap.ref);
  }
  refs.push(doc(db, 'sharedBranches', branchKey, 'wallPosts', postId));

  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + 400)) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

export async function removeBranchWallPostFs(
  uid: string,
  branchKey: string,
  postId: string,
): Promise<{ storagePath: string | null }> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId)) {
    throw new Error('Invalid family wall post reference.');
  }

  const postPath = `sharedBranches/${branchKey}/wallPosts/${postId}`;
  const [branchSnap, postSnap] = await Promise.all([
    getDoc(doc(db, 'sharedBranches', branchKey)),
    getDoc(doc(db, postPath)),
  ]);
  if (!postSnap.exists()) return { storagePath: null };

  const sb = branchSnap.exists() ? (branchSnap.data() as SharedBranchDoc) : null;
  const post = postSnap.data() as BranchWallPostDoc;
  const isOwner = Boolean(sb && sb.ownerUid === uid) || post.branchOwnerUid === uid;
  if (!isOwner && post.authorUid !== uid) {
    throw new Error('Only the branch owner or the person who posted can remove this post.');
  }

  try {
    await deleteWallPostCascadeFs(branchKey, postId, isOwner, post.storagePath);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, postPath);
  }

  await recordActivityEventFs(
    uid,
    'BRANCH_WALL_POST_REMOVED',
    isOwner && post.authorUid !== uid
      ? `Removed a wall post from ${post.branchLabel}`
      : `Deleted wall post from ${post.branchLabel}`,
    'branch',
  );

  return { storagePath: post.storagePath || null };
}

export async function toggleBranchWallReactionFs(
  uid: string,
  branchKey: string,
  postId: string,
  reactionType: BranchWallReactionType,
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId)) {
    throw new Error('Invalid family wall post reference.');
  }
  const ref = doc(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'reactions', uid);
  const existing = await getDoc(ref).catch(() => null);

  if (existing && existing.exists()) {
    const data = existing.data() as BranchWallReactionDoc;
    if (data.reactionType === reactionType) {
      try {
        await deleteDoc(ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, ref.path);
      }
      return;
    }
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
    try {
      await updateDoc(ref, {
        responderName,
        reactionType,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, ref.path);
    }
    return;
  }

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

  try {
    await setDoc(ref, {
      uid,
      numericId: toNumericId(`${postId}_${uid}`),
      branchKey,
      postId,
      responderName,
      reactionType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }
}

export async function addBranchWallCommentFs(
  uid: string,
  branchKey: string,
  postId: string,
  body: string,
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId)) {
    throw new Error('Invalid family wall post reference.');
  }
  const cleanBody = clamp(body, 2000);
  if (!cleanBody) throw new Error('Write a reply before posting.');

  const userSnap = await getUserDocFresh(uid);
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const authorName =
    clamp(
      userDoc?.displayName ||
        `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` ||
        user.displayName ||
        'Family member',
      120,
    ) || 'Family member';

  const commentId = generateSafeId('wcmt');
  const ref = doc(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'comments', commentId);
  try {
    await setDoc(ref, {
      id: commentId,
      numericId: toNumericId(commentId),
      branchKey,
      postId,
      authorUid: uid,
      authorName,
      body: cleanBody,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }
}

export async function deleteBranchWallCommentFs(
  _uid: string,
  branchKey: string,
  postId: string,
  commentId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId) || !isValidSafeDocId(commentId)) {
    throw new Error('Invalid comment reference.');
  }
  const ref = doc(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'comments', commentId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, ref.path);
  }
}

export async function reportBranchWallPostFs(
  uid: string,
  branchKey: string,
  postId: string,
  reason: BranchWallReportReason,
  details?: string,
): Promise<void> {
  const user = requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey) || !isValidSafeDocId(postId)) {
    throw new Error('Invalid family wall post reference.');
  }
  const ref = doc(db, 'sharedBranches', branchKey, 'wallPosts', postId, 'reports', uid);
  const existing = await getDoc(ref).catch(() => null);
  if (existing && existing.exists()) {
    throw new Error('You have already reported this post. The branch owner can review it.');
  }

  const userSnap = await getUserDocFresh(uid);
  const userDoc = userSnap.exists() ? (userSnap.data() as UserAccountDoc) : null;
  const reporterName =
    clamp(
      userDoc?.displayName ||
        `${userDoc?.firstName || ''} ${userDoc?.lastName || ''}` ||
        user.displayName ||
        'Family member',
      120,
    ) || 'Family member';

  try {
    await setDoc(ref, {
      id: uid,
      numericId: toNumericId(`${postId}_rep_${uid}`),
      branchKey,
      postId,
      reporterUid: uid,
      reporterName,
      reason,
      details: clamp(details, 600),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }
  void recordModerationTicketFs({
    targetKind: 'wall_post',
    targetId: postId,
    scopeCode: `BRANCH-${toNumericId(branchKey) % 100000}`,
    scopeName: '',
    reason,
    reporterNote: clamp(details, 400),
    reporterUid: uid,
  });
}

export async function listBranchWallEventsFs(uid: string, branchKey: string): Promise<FamilyEventRecord[]> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(branchKey)) return [];
  const allEvents = await listFamilyEventsFs(uid);
  return allEvents.filter((ev) => ev.branchKey === branchKey && ev.branchScope !== 'all' && ev.branchId !== 'all');
}

async function exportUserWallPostsFs(uid: string): Promise<BranchWallPost[]> {
  const branches = await getAccessibleWallBranchesFs(uid).catch(() => [] as AccessibleWallBranch[]);
  const allPosts: BranchWallPost[] = [];
  const seenPostIds = new Set<string>();
  for (const branch of branches) {
    const posts = await listBranchWallPostsFs(uid, branch.branchKey).catch(() => [] as BranchWallPost[]);
    for (const p of posts) {
      if (p.authorUid === uid || p.branchOwnerUid === uid) {
        if (!seenPostIds.has(p.id)) {
          seenPostIds.add(p.id);
          allPosts.push(p);
        }
      }
    }
  }
  return allPosts;
}

export async function collectUserWallMediaPathsFs(uid: string): Promise<string[]> {
  const posts = await exportUserWallPostsFs(uid).catch(() => [] as BranchWallPost[]);
  return Array.from(
    new Set(
      posts
        .filter((p) => p.authorUid === uid && Boolean(p.storagePath) && p.storagePath.startsWith(`${uid}/`))
        .map((p) => p.storagePath),
    ),
  );
}

// ============================================================================
// Release 2: Community Discovery, Proposal, Joining & Voluntary Withdrawal
// ============================================================================

function mapDiscoveryDoc(raw: Record<string, unknown>, id: string): CommunityDiscovery {
  const kind = raw.communityKind;
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' && raw.communityId ? raw.communityId : id,
    name: typeof raw.name === 'string' ? raw.name : '',
    communityKind:
      kind === 'clan' || kind === 'association' || kind === 'other' ? kind : 'village',
    country: typeof raw.country === 'string' ? raw.country : '',
    region: typeof raw.region === 'string' ? raw.region : '',
    district: typeof raw.district === 'string' ? raw.district : '',
    village: typeof raw.village === 'string' ? raw.village : '',
    photoUrl: typeof raw.photoUrl === 'string' ? raw.photoUrl : '',
    joinMode: raw.joinMode === 'invite_only' ? 'invite_only' : 'request',
    status: raw.status === 'active' ? 'active' : 'forming',
    hasVettedSteward: raw.hasVettedSteward === true,
    searchTerms: Array.isArray(raw.searchTerms)
      ? raw.searchTerms.filter((t): t is string => typeof t === 'string')
      : [],
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export const DEFAULT_COMMUNITY_MIN_GROUP_SIZE = 5;
export const DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD = 20;

export function computeActivationProgressPercent(
  residentConfirmedCount: number,
  extendedConfirmedCount: number,
  minGroupSize: number,
  activationThreshold: number,
): number {
  const total = Math.max(0, residentConfirmedCount) + Math.max(0, extendedConfirmedCount);
  const safeMin = Math.max(
    DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
    Math.round(minGroupSize || DEFAULT_COMMUNITY_MIN_GROUP_SIZE),
  );
  const safeThreshold = Math.max(
    safeMin,
    Math.round(activationThreshold || DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD),
  );
  if (total < safeMin) return 0;
  if (total >= safeThreshold) return 100;
  return Math.min(100, Math.max(0, Math.floor((total * 100) / safeThreshold)));
}

export const DEFAULT_COMMUNITY_PUBLIC_VISIBILITY: CommunityPublicVisibilitySettings = {
  visibleToNonMembers: false,
  showName: false,
  showLocation: false,
  showDescription: false,
  showRules: false,
  showNamedStewards: false,
  showMemberCounts: false,
  showHeritageMap: false,
};

export function normalizePublicVisibilitySettings(raw: unknown): CommunityPublicVisibilitySettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_COMMUNITY_PUBLIC_VISIBILITY };
  }
  const m = raw as Record<string, unknown>;
  const visibleToNonMembers = m.visibleToNonMembers === true;
  return {
    visibleToNonMembers,
    showName: m.showName === true,
    showLocation: m.showLocation === true,
    showDescription: m.showDescription === true,
    showRules: m.showRules === true,
    showNamedStewards: m.showNamedStewards === true,
    showMemberCounts: m.showMemberCounts === true,
    showHeritageMap: m.showHeritageMap === true,
  };
}

function mapRelease2CommunityDoc(raw: Record<string, unknown>, id: string): Release2Community {
  const kind = raw.communityKind;
  const status = raw.status === 'active' ? 'active' : 'forming';
  const activationProgressPercent =
    typeof raw.activationProgressPercent === 'number' && Number.isFinite(raw.activationProgressPercent)
      ? Math.min(100, Math.max(0, Math.floor(raw.activationProgressPercent)))
      : status === 'active'
        ? 100
        : 0;
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    name: typeof raw.name === 'string' ? raw.name : '',
    communityKind:
      kind === 'clan' || kind === 'association' || kind === 'other' ? kind : 'village',
    country: typeof raw.country === 'string' ? raw.country : '',
    region: typeof raw.region === 'string' ? raw.region : '',
    district: typeof raw.district === 'string' ? raw.district : '',
    village: typeof raw.village === 'string' ? raw.village : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    photoUrl: typeof raw.photoUrl === 'string' ? raw.photoUrl : '',
    joinMode: raw.joinMode === 'invite_only' ? 'invite_only' : 'request',
    status,
    minGroupSize:
      typeof raw.minGroupSize === 'number' ? raw.minGroupSize : DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
    activationThreshold:
      typeof raw.activationThreshold === 'number'
        ? raw.activationThreshold
        : DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD,
    activationProgressPercent,
    residentDisplayCount: typeof raw.residentDisplayCount === 'number' ? raw.residentDisplayCount : null,
    extendedDisplayCount: typeof raw.extendedDisplayCount === 'number' ? raw.extendedDisplayCount : null,
    stewardCount: typeof raw.stewardCount === 'number' ? raw.stewardCount : 0,
    hasVettedSteward: raw.hasVettedSteward === true,
    rulesText: typeof raw.rulesText === 'string' ? raw.rulesText : '',
    creatorUid: typeof raw.creatorUid === 'string' ? raw.creatorUid : '',
    lastGovernanceActionId: typeof raw.lastGovernanceActionId === 'string' ? raw.lastGovernanceActionId : '',
    publicProfileSettings: normalizePublicVisibilitySettings(raw.publicProfileSettings),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function normalizeVerificationTier(raw: unknown): CommunityVerificationTier {
  if (raw === 'verified') return 'verified';
  if (raw === 'community-confirmed') return 'community-confirmed';
  return 'self-reported';
}

function normalizeStewardRoleOrEmpty(raw: unknown): '' | CommunityStewardRole {
  if (
    raw === 'founding_steward' ||
    raw === 'steward' ||
    raw === 'elder_advisor' ||
    raw === 'field_agent'
  ) {
    return raw;
  }
  return '';
}

function mapVouchSignals(raw: unknown): CommunityVouchSignal[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    )
    .map((item) => ({
      uid: typeof item.uid === 'string' ? item.uid : '',
      vouchedAtIso: typeof item.vouchedAtIso === 'string' ? item.vouchedAtIso : '',
      isNewAccount: item.isNewAccount === true,
      accountAgeDays:
        typeof item.accountAgeDays === 'number' && Number.isFinite(item.accountAgeDays)
          ? Math.max(0, Math.floor(item.accountAgeDays))
          : 0,
    }))
    .filter((item) => Boolean(item.uid));
}

function mapCommunityMembershipDoc(raw: Record<string, unknown>, id: string): CommunityMembership {
  const vouchers = Array.isArray(raw.vouchers)
    ? raw.vouchers.filter((v): v is string => typeof v === 'string')
    : [];
  const rawTier = raw.verificationTier;
  const verificationTier: CommunityVerificationTier =
    typeof rawTier === 'string' && rawTier
      ? normalizeVerificationTier(rawTier)
      : vouchers.length >= 2
        ? 'community-confirmed'
        : 'self-reported';
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    personUid: typeof raw.personUid === 'string' ? raw.personUid : '',
    personDisplayName: typeof raw.personDisplayName === 'string' ? raw.personDisplayName : 'Member',
    memberType: raw.memberType === 'extended' ? 'extended' : 'resident',
    status:
      raw.status === 'confirmed'
        ? 'confirmed'
        : raw.status === 'left'
          ? 'left'
          : raw.status === 'declined'
            ? 'declined'
            : 'pending',
    declaredOrigin: typeof raw.declaredOrigin === 'string' ? raw.declaredOrigin : '',
    inviteId: typeof raw.inviteId === 'string' ? raw.inviteId : '',
    vouchers,
    vouchSignals: mapVouchSignals(raw.vouchSignals),
    verificationTier,
    verificationEvidenceNote:
      typeof raw.verificationEvidenceNote === 'string' ? raw.verificationEvidenceNote : '',
    verifiedByUid: typeof raw.verifiedByUid === 'string' ? raw.verifiedByUid : '',
    verifiedByRole: normalizeStewardRoleOrEmpty(raw.verifiedByRole),
    verifiedAtIso: typeof raw.verifiedAtIso === 'string' ? raw.verifiedAtIso : '',
    consentRecordId: typeof raw.consentRecordId === 'string' ? raw.consentRecordId : '',
    consentGranted: raw.consentGranted === true,
    consentedAtIso: typeof raw.consentedAtIso === 'string' ? raw.consentedAtIso : '',
    revokedAtIso: typeof raw.revokedAtIso === 'string' ? raw.revokedAtIso : '',
    approvedByStewardUids: Array.isArray(raw.approvedByStewardUids)
      ? raw.approvedByStewardUids.filter((u): u is string => typeof u === 'string')
      : [],
    stewardActionId: typeof raw.stewardActionId === 'string' ? raw.stewardActionId : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export async function searchCommunityDiscoveriesFs(): Promise<CommunityDiscovery[]> {
  requireVerifiedCurrentUser();
  try {
    const snap = await getDocs(query(collection(db, 'communityDiscoveries'), limit(150)));
    return snap.docs
      .map((d) => mapDiscoveryDoc(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communityDiscoveries');
  }
}

export async function listMyCommunityMembershipsFs(uid: string): Promise<CommunityMembershipSummary[]> {
  requireVerifiedCurrentUser();
  let memberships: CommunityMembership[] = [];
  try {
    const snap = await getDocs(
      query(collectionGroup(db, 'memberships'), where('personUid', '==', uid), limit(50)),
    );
    memberships = snap.docs
      .map((d) => mapCommunityMembershipDoc(d.data() as Record<string, unknown>, d.id))
      .filter((m) => isValidSafeDocId(m.communityId));
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    const isMissingIndex =
      code === 'failed-precondition' ||
      code === 'permission-denied' ||
      msg.includes('index') ||
      msg.includes('collection_group');
    if (!isMissingIndex) {
      handleFirestoreError(error, OperationType.LIST, `collectionGroup:memberships(${uid})`);
    }

    const consentDocs = await listOwnerSubcollection<ConsentRecordDoc>(uid, 'consentRecords').catch(
      () => [] as ConsentRecordDoc[],
    );

    const candidateCids = new Set<string>();
    for (const c of consentDocs) {
      if (c.scope === 'community_membership' && c.storyId && isValidSafeDocId(c.storyId)) {
        candidateCids.add(c.storyId);
      }
    }

    const fetched = await Promise.all(
      Array.from(candidateCids).map(async (cid) => {
        const memSnap = await getDoc(doc(db, 'communities', cid, 'memberships', uid)).catch(() => null);
        if (!memSnap || !memSnap.exists()) return null;
        return mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
      }),
    );
    memberships = fetched.filter(
      (m): m is CommunityMembership => m !== null && isValidSafeDocId(m.communityId),
    );
  }

  // Keep sharedProfiles/{uid}.allowedCommunityIds synchronized with confirmed communities when public
  const confirmedCids = memberships
    .filter((m) => m.status === 'confirmed')
    .map((m) => m.communityId)
    .slice(0, 10);
  void getSharedProfileDocFresh(uid)
    .then((spSnap) => {
      if (!spSnap || !spSnap.exists()) return undefined;
      const spRaw = spSnap.data() as Partial<SharedProfileDoc>;
      if (spRaw.visibility !== 'public') return undefined;
      const current = Array.isArray(spRaw.allowedCommunityIds) ? spRaw.allowedCommunityIds : [];
      const changed =
        current.length !== confirmedCids.length ||
        confirmedCids.some((id, idx) => current[idx] !== id);
      if (changed) {
        return syncSharedProfileFs(uid);
      }
      return undefined;
    })
    .catch(() => undefined);

  const summaries = await Promise.all(
    memberships.map(async (membership) => {
      const cid = membership.communityId;
      const discSnap = await getDoc(doc(db, 'communityDiscoveries', cid)).catch(() => null);
      const discovery: CommunityDiscovery =
        discSnap && discSnap.exists()
          ? mapDiscoveryDoc(discSnap.data() as Record<string, unknown>, discSnap.id)
          : {
              id: cid,
              numericId: toNumericId(cid),
              communityId: cid,
              name: 'Community',
              communityKind: 'village',
              country: '',
              region: '',
              district: '',
              village: '',
              status: 'forming',
              searchTerms: ['community'],
              createdAt: membership.createdAt,
              updatedAt: membership.updatedAt,
            };

      let community: Release2Community | null = null;
      let isSteward = false;
      let stewardRole: CommunityStewardRole | null = null;
      let mySteward: CommunitySteward | null = null;
      let myDirectoryEntry: CommunityDirectoryEntry | null = null;
      let publicProfile: CommunityPublicProfile | null = null;

      if (membership.status === 'confirmed') {
        const [commSnap, stewSnap, dirSnap, pubSnap] = await Promise.all([
          getDoc(doc(db, 'communities', cid)).catch(() => null),
          getDoc(doc(db, 'communities', cid, 'stewards', uid)).catch(() => null),
          getDoc(doc(db, 'communities', cid, 'directoryEntries', uid)).catch(() => null),
          getDoc(doc(db, 'communityPublicProfiles', cid)).catch(() => null),
        ]);
        if (commSnap && commSnap.exists()) {
          community = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
        }
        if (stewSnap && stewSnap.exists()) {
          const stData = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
          mySteward = stData;
          if (stData.status === 'active') {
            stewardRole = stData.role;
            isSteward = stData.role !== 'field_agent';
          }
        }
        if (dirSnap && dirSnap.exists()) {
          myDirectoryEntry = mapDirectoryEntryDoc(dirSnap.data() as Record<string, unknown>, dirSnap.id);
        }
        if (pubSnap && pubSnap.exists()) {
          publicProfile = mapCommunityPublicProfileDoc(pubSnap.data() as Record<string, unknown>, pubSnap.id);
        }
      }

      return {
        communityId: cid,
        discovery,
        community,
        membership,
        isSteward,
        stewardRole,
        mySteward,
        myDirectoryEntry,
        publicProfile,
      };
    }),
  );

  const visibleSummaries = summaries.filter((s) => s.membership.status !== 'declined');
  const statusOrder: Record<CommunityMembership['status'], number> = {
    confirmed: 1,
    pending: 2,
    left: 3,
    declined: 4,
  };
  return visibleSummaries.sort(
    (a, b) =>
      statusOrder[a.membership.status] - statusOrder[b.membership.status] ||
      a.discovery.name.localeCompare(b.discovery.name),
  );
}

async function resolvePersonDisplayAndHomePlaceFs(uid: string): Promise<{
  displayName: string;
  userNumericId: number;
  homePlace: ReturnType<typeof resolvePrimaryHomePlace>;
}> {
  const [userSnap, places] = await Promise.all([
    getUserDocFresh(uid).catch((err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)),
    getUserPlacesFs(uid),
  ]);
  if (!userSnap.exists()) {
    throw new Error('Your account profile is still loading. Try again in a moment.');
  }
  const userDoc = userSnap.data() as UserAccountDoc;
  const displayName =
    clamp(
      userDoc.displayName || `${userDoc.firstName || ''} ${userDoc.lastName || ''}`.trim() || 'Member',
      120,
    ) || 'Member';
  const homePlace = resolvePrimaryHomePlace(places, userDoc.primaryHomePlaceId || null);
  return {
    displayName,
    userNumericId: typeof userDoc.numericId === 'number' && userDoc.numericId >= 1 ? userDoc.numericId : 1,
    homePlace,
  };
}

export async function proposeCommunityFs(
  uid: string,
  input: {
    name: string;
    communityKind: Release2CommunityKind;
    country: string;
    region?: string;
    district?: string;
    village?: string;
    description?: string;
    rulesText?: string;
    activationThreshold?: number;
    memberType?: CommunityMemberType;
    stewardGroup?: CommunityStewardGroup;
  },
): Promise<{ communityId: string }> {
  requireVerifiedCurrentUser();

  const cleanName = clamp(input.name, 120);
  const cleanCountry = clamp(input.country, 100);
  const cleanRegion = clamp(input.region, 120);
  const cleanDistrict = clamp(input.district, 120);
  const cleanVillage = clamp(input.village, 120);
  const cleanDesc = clamp(input.description, 1500);
  const cleanRules =
    clamp(input.rulesText, 5000) ||
    'All members keep ownership of their own family and personal records. Residents and extended members are counted separately. Stewards act fairly under published community rules.';
  const cleanKind: Release2CommunityKind =
    input.communityKind === 'clan' || input.communityKind === 'association'
      ? input.communityKind
      : 'village';
  const memberType: CommunityMemberType = input.memberType === 'extended' ? 'extended' : 'resident';
  const stewardGroup: CommunityStewardGroup =
    input.stewardGroup === 'elders' ||
    input.stewardGroup === 'women' ||
    input.stewardGroup === 'youth'
      ? input.stewardGroup
      : 'general';
  const minGroupSize = DEFAULT_COMMUNITY_MIN_GROUP_SIZE;
  const activationThreshold = DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD;

  if (!cleanName || !cleanCountry) {
    throw new Error('Community name and country are required.');
  }
  if (!cleanRegion && !cleanDistrict && !cleanVillage) {
    throw new Error('Enter at least a region, district, or village/town for this community.');
  }

  const { displayName, userNumericId, homePlace } = await resolvePersonDisplayAndHomePlaceFs(uid);
  const matchCheck = doesPrimaryHomePlaceMatchCommunity(homePlace, {
    name: cleanName,
    communityKind: cleanKind,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
  });
  if (!matchCheck.matches) {
    throw new Error(matchCheck.reason);
  }

  const communityId = generateSafeId('comm');
  const numericId = toNumericId(communityId);
  const consentId = generateSafeId('consent');
  const nowIso = new Date().toISOString();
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
  const memRef = doc(db, 'communities', communityId, 'memberships', uid);
  const stewRef = doc(db, 'communities', communityId, 'stewards', uid);
  const consentRef = doc(db, 'users', uid, 'consentRecords', consentId);

  const batch = writeBatch(db);
  batch.set(commRef, {
    id: communityId,
    numericId,
    name: cleanName,
    communityKind: cleanKind,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
    description: cleanDesc,
    photoUrl: '',
    joinMode: 'request' as CommunityJoinMode,
    status: 'forming',
    minGroupSize,
    activationThreshold,
    activationProgressPercent: 0,
    residentDisplayCount: null,
    extendedDisplayCount: null,
    stewardCount: 1,
    rulesText: cleanRules,
    creatorUid: uid,
    lastGovernanceActionId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(discRef, {
    id: communityId,
    numericId,
    communityId,
    name: cleanName,
    communityKind: cleanKind,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
    photoUrl: '',
    joinMode: 'request' as CommunityJoinMode,
    status: 'forming',
    searchTerms,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(cntRef, {
    id: 'summary',
    communityId,
    residentConfirmedCount: memberType === 'resident' ? 1 : 0,
    extendedConfirmedCount: memberType === 'extended' ? 1 : 0,
    updatedAt: serverTimestamp(),
  });
  batch.set(memRef, {
    id: uid,
    numericId: toNumericId(`${communityId}_${uid}`),
    communityId,
    personUid: uid,
    personDisplayName: displayName,
    memberType,
    status: 'confirmed',
    declaredOrigin: homePlace ? clamp(formatHomePlaceSummary(homePlace), 160) : '',
    inviteId: '',
    vouchers: [] as string[],
    vouchSignals: [] as CommunityVouchSignal[],
    verificationTier: 'self-reported' as CommunityVerificationTier,
    verificationEvidenceNote: '',
    verifiedByUid: '',
    verifiedByRole: '',
    verifiedAtIso: '',
    consentRecordId: consentId,
    consentGranted: true,
    consentedAtIso: nowIso,
    revokedAtIso: '',
    approvedByStewardUids: [uid],
    stewardActionId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(stewRef, {
    id: uid,
    numericId: toNumericId(`${communityId}_stew_${uid}`),
    communityId,
    personUid: uid,
    personDisplayName: displayName,
    role: 'founding_steward',
    roleTitle: '',
    stewardGroup,
    showNameOnProfile: false,
    status: 'active',
    appointedByUid: uid,
    coApprovedByUid: '',
    stewardActionId: '',
    appointedAtIso: nowIso,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(consentRef, {
    id: consentId,
    numericId: toNumericId(consentId),
    ownerUid: uid,
    subjectName: displayName,
    personNumericId: userNumericId,
    scope: 'community_membership',
    purpose: `Voluntary founding ${memberType === 'extended' ? 'extended' : 'resident'} link to ${cleanName}`,
    method: 'in_app_opt_in',
    storyId: communityId,
    status: 'active',
    note: homePlace ? `Matched primary home place: ${formatHomePlaceSummary(homePlace)}` : '',
    consentedAtIso: nowIso,
    revokedAtIso: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `communities/${communityId}`);
  }

  void syncSharedProfileFs(uid).catch(() => undefined);
  void recordCommunityProposedMetricFs();

  await recordActivityEventFs(
    uid,
    'COMMUNITY_PROPOSED',
    `Proposed new community "${cleanName}" (${cleanCountry}) — status: forming`,
    'community',
  );

  return { communityId };
}

export async function requestJoinCommunityFs(
  uid: string,
  communityId: string,
  memberType: CommunityMemberType,
  options?: { inviteId?: string; declaredOrigin?: string },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }

  const cleanMemberType: CommunityMemberType = memberType === 'extended' ? 'extended' : 'resident';
  const cleanInviteId = clamp(options?.inviteId || '', 128);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);

  const [discSnap, memSnap, personInfo] = await Promise.all([
    getDoc(discRef).catch((err) => handleFirestoreError(err, OperationType.GET, discRef.path)),
    getDoc(memRef).catch(() => null),
    resolvePersonDisplayAndHomePlaceFs(uid),
  ]);

  if (!discSnap.exists()) {
    throw new Error('This community could not be found.');
  }
  const discovery = mapDiscoveryDoc(discSnap.data() as Record<string, unknown>, discSnap.id);

  if (discovery.joinMode === 'invite_only') {
    if (!cleanInviteId || !isValidSafeDocId(cleanInviteId)) {
      throw new Error('This community is by invitation only. Ask an administrator for an invite link.');
    }
    const invSnap = await getDoc(doc(db, 'communities', cleanCid, 'invites', cleanInviteId)).catch(
      () => null,
    );
    if (!invSnap || !invSnap.exists() || (invSnap.data() as { active?: boolean }).active !== true) {
      throw new Error('This invitation link is no longer active. Ask an administrator for a new one.');
    }
  }

  const matchCheck = doesPrimaryHomePlaceMatchCommunity(personInfo.homePlace, discovery);
  if (!matchCheck.matches) {
    throw new Error(matchCheck.reason);
  }

  if (memSnap && memSnap.exists()) {
    const existingMem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
    if (existingMem.status === 'confirmed') {
      throw new Error(`You are already a confirmed member of ${discovery.name}.`);
    }
    if (existingMem.status === 'pending') {
      throw new Error(`Your request to join ${discovery.name} is already waiting for approval.`);
    }
  }

  const cleanDeclaredOrigin = clamp(
    options?.declaredOrigin || (personInfo.homePlace ? formatHomePlaceSummary(personInfo.homePlace) : ''),
    160,
  );
  const consentId = generateSafeId('consent');
  const nowIso = new Date().toISOString();
  const consentRef = doc(db, 'users', uid, 'consentRecords', consentId);

  const batch = writeBatch(db);
  batch.set(consentRef, {
    id: consentId,
    numericId: toNumericId(consentId),
    ownerUid: uid,
    subjectName: personInfo.displayName,
    personNumericId: personInfo.userNumericId,
    scope: 'community_membership',
    purpose: `Request to join ${discovery.name} as ${cleanMemberType === 'extended' ? 'extended member' : 'resident'}`,
    method: 'in_app_opt_in',
    storyId: cleanCid,
    status: 'active',
    note: personInfo.homePlace
      ? `Matched primary home place: ${formatHomePlaceSummary(personInfo.homePlace)}`
      : '',
    consentedAtIso: nowIso,
    revokedAtIso: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (memSnap && memSnap.exists()) {
    batch.update(memRef, {
      memberType: cleanMemberType,
      status: 'pending',
      declaredOrigin: cleanDeclaredOrigin,
      inviteId: cleanInviteId,
      vouchers: [] as string[],
      vouchSignals: [] as CommunityVouchSignal[],
      verificationTier: 'self-reported' as CommunityVerificationTier,
      verificationEvidenceNote: '',
      verifiedByUid: '',
      verifiedByRole: '',
      verifiedAtIso: '',
      consentRecordId: consentId,
      consentGranted: true,
      consentedAtIso: nowIso,
      revokedAtIso: '',
      approvedByStewardUids: [] as string[],
      stewardActionId: '',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(memRef, {
      id: uid,
      numericId: toNumericId(`${cleanCid}_${uid}`),
      communityId: cleanCid,
      personUid: uid,
      personDisplayName: personInfo.displayName,
      memberType: cleanMemberType,
      status: 'pending',
      declaredOrigin: cleanDeclaredOrigin,
      inviteId: cleanInviteId,
      vouchers: [] as string[],
      vouchSignals: [] as CommunityVouchSignal[],
      verificationTier: 'self-reported' as CommunityVerificationTier,
      verificationEvidenceNote: '',
      verifiedByUid: '',
      verifiedByRole: '',
      verifiedAtIso: '',
      consentRecordId: consentId,
      consentGranted: true,
      consentedAtIso: nowIso,
      revokedAtIso: '',
      approvedByStewardUids: [] as string[],
      stewardActionId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memRef.path);
  }

  await recordActivityEventFs(
    uid,
    'COMMUNITY_JOIN_REQUESTED',
    `Requested to join "${discovery.name}" as ${cleanMemberType === 'extended' ? 'extended member' : 'resident'} (waiting for steward approval)`,
    'community',
  );
}

export async function withdrawOrLeaveCommunityFs(uid: string, communityId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', uid);
  const pubRef = doc(db, 'communityPublicProfiles', cleanCid);

  let communityName = 'this community';
  let wasConfirmed = false;
  let changed = false;
  let dirWasListed = false;

  try {
    const [discSnap, preMemSnap] = await Promise.all([
      getDoc(discRef).catch(() => null),
      getDoc(memRef).catch(() => null),
    ]);
    if (discSnap && discSnap.exists()) {
      const d = discSnap.data() as { name?: string };
      if (typeof d.name === 'string' && d.name) communityName = d.name;
    }

    let preCounts: { res: number; ext: number } | null = null;
    let pubPreExists = false;

    if (preMemSnap && preMemSnap.exists()) {
      const preMem = mapCommunityMembershipDoc(preMemSnap.data() as Record<string, unknown>, preMemSnap.id);
      if (preMem.status === 'confirmed') {
        const [preCommSnap, preStewSnap, prePubSnap] = await Promise.all([
          getDoc(commRef).catch(() => null),
          getDoc(stewRef).catch(() => null),
          getDoc(pubRef).catch(() => null),
        ]);
        if (prePubSnap && prePubSnap.exists()) {
          pubPreExists = true;
        }
        const preComm =
          preCommSnap && preCommSnap.exists()
            ? mapRelease2CommunityDoc(preCommSnap.data() as Record<string, unknown>, preCommSnap.id)
            : null;
        if (preComm && preComm.name) {
          communityName = preComm.name;
        }
        const preStew =
          preStewSnap && preStewSnap.exists()
            ? mapCommunityStewardDoc(preStewSnap.data() as Record<string, unknown>, preStewSnap.id)
            : null;

        if (preStew && preStew.status === 'active') {
          if (preStew.role !== 'field_agent') {
            const preCntSnap = await getDoc(cntRef).catch(() => null);
            if (preCntSnap && preCntSnap.exists()) {
              const cnt = preCntSnap.data() as {
                residentConfirmedCount?: number;
                extendedConfirmedCount?: number;
              };
              preCounts = {
                res: typeof cnt.residentConfirmedCount === 'number' ? cnt.residentConfirmedCount : 0,
                ext: typeof cnt.extendedConfirmedCount === 'number' ? cnt.extendedConfirmedCount : 0,
              };
            }
          }

          const canStepDown =
            preStew.role === 'field_agent' ||
            (preComm !== null &&
              (preComm.status === 'active'
                ? preComm.stewardCount >= 3
                : preComm.stewardCount >= 2));

          if (canStepDown) {
            await stepDownAsStewardFs(uid, cleanCid, 'Left community').catch(() => undefined);
          } else if (preStew.showNameOnProfile && preStew.role !== 'field_agent') {
            await updateMyStewardProfileNameOptInFs(uid, cleanCid, false).catch(() => undefined);
          }
        }
      }
    }

    await runTransaction(db, async (tx) => {
      const memSnap = await tx.get(memRef);
      if (!memSnap.exists()) {
        return;
      }
      const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
      if (mem.status === 'left') {
        return;
      }

      wasConfirmed = mem.status === 'confirmed';
      const consentRef =
        mem.consentRecordId && isValidSafeDocId(mem.consentRecordId)
          ? doc(db, 'users', uid, 'consentRecords', mem.consentRecordId)
          : null;

      const [consentSnap, dirSnap, commSnap, pubSnap] = await Promise.all([
        consentRef ? tx.get(consentRef).catch(() => null) : Promise.resolve(null),
        wasConfirmed ? tx.get(dirRef).catch(() => null) : Promise.resolve(null),
        wasConfirmed ? tx.get(commRef).catch(() => null) : Promise.resolve(null),
        wasConfirmed && pubPreExists ? tx.get(pubRef).catch(() => null) : Promise.resolve(null),
      ]);

      const nowIso = new Date().toISOString();
      changed = true;

      if (wasConfirmed) {
        if (dirSnap && dirSnap.exists()) {
          dirWasListed = (dirSnap.data() as { listed?: boolean }).listed === true;
          tx.delete(dirRef);
        }

        tx.update(cntRef, {
          ...(mem.memberType === 'resident'
            ? { residentConfirmedCount: increment(-1) }
            : { extendedConfirmedCount: increment(-1) }),
          updatedAt: serverTimestamp(),
        });

        if (commSnap && commSnap.exists()) {
          const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
          const knownRes =
            preCounts !== null
              ? preCounts.res
              : comm.residentDisplayCount !== null && comm.extendedDisplayCount !== null
                ? comm.residentDisplayCount
                : null;
          const knownExt =
            preCounts !== null
              ? preCounts.ext
              : comm.residentDisplayCount !== null && comm.extendedDisplayCount !== null
                ? comm.extendedDisplayCount
                : null;

          if (knownRes !== null && knownExt !== null) {
            const nextRes = mem.memberType === 'resident' ? Math.max(0, knownRes - 1) : knownRes;
            const nextExt = mem.memberType === 'extended' ? Math.max(0, knownExt - 1) : knownExt;
            const displayCounts = computeDisplayCountsForCommunity(comm, nextRes, nextExt);
            const nextProgress = computeActivationProgressPercent(
              nextRes,
              nextExt,
              comm.minGroupSize,
              comm.activationThreshold,
            );
            tx.update(commRef, {
              residentDisplayCount: displayCounts.residentDisplayCount,
              extendedDisplayCount: displayCounts.extendedDisplayCount,
              activationProgressPercent: nextProgress,
              updatedAt: serverTimestamp(),
            });
            if (pubSnap && pubSnap.exists()) {
              const pub = mapCommunityPublicProfileDoc(
                pubSnap.data() as Record<string, unknown>,
                pubSnap.id,
              );
              const showCounts =
                pub.enabled &&
                pub.visibility.showMemberCounts &&
                displayCounts.residentDisplayCount !== null &&
                displayCounts.extendedDisplayCount !== null;
              tx.update(pubRef, {
                residentDisplayCount: showCounts ? displayCounts.residentDisplayCount : null,
                extendedDisplayCount: showCounts ? displayCounts.extendedDisplayCount : null,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }
      }

      tx.update(memRef, {
        status: 'left',
        consentGranted: false,
        revokedAtIso: nowIso,
        updatedAt: serverTimestamp(),
      });

      if (consentRef && consentSnap && consentSnap.exists()) {
        const cData = consentSnap.data() as { status?: string };
        if (cData.status === 'active') {
          tx.update(consentRef, {
            status: 'revoked',
            revokedAtIso: nowIso,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, memRef.path);
  }

  if (changed) {
    if (wasConfirmed) {
      await syncSharedProfileFs(uid).catch(() => undefined);
    }
    if (dirWasListed) {
      void recordDirectoryListingDeltaMetricFs(-1);
    }
    await recordActivityEventFs(
      uid,
      wasConfirmed ? 'COMMUNITY_LEFT' : 'COMMUNITY_REQUEST_WITHDRAWN',
      wasConfirmed
        ? `Left "${communityName}" — removed from member register, directory, and counts while keeping personal and family records`
        : `Withdrew request to join "${communityName}"`,
      'community',
    );
  }
}

// ============================================================================
// Release 2: Steward Tools, Dual-Steward Governance, Action Log & Rules
// ============================================================================

export interface CommunityWorkspaceData {
  community: Release2Community;
  myMembership: CommunityMembership;
  mySteward: CommunitySteward | null;
  stewards: CommunitySteward[];
  memberships: CommunityMembership[];
  counters: CommunityCounterLedger | null;
  actions: CommunityStewardAction[];
  verifications: CommunityVerification[];
  vouchAnomalies: CommunityVouchAnomaly[];
  myDirectoryEntry: CommunityDirectoryEntry | null;
  directoryEntries: CommunityDirectoryEntry[];
  notices: CommunityNotice[];
  disputes: CommunityDispute[];
  heritageLinks: CommunityHeritageLink[];
  publicProfile: CommunityPublicProfile | null;
  resources: CommunityResource[];
  polls: CommunityPoll[];
  myPollVotes: Record<string, CommunityPollVote>;
  invites: CommunityInvite[];
  isPlaceApprover: boolean;
}

function normalizeStewardGroup(raw: unknown): CommunityStewardGroup {
  if (raw === 'elders' || raw === 'women' || raw === 'youth') return raw;
  return 'general';
}

function normalizeStewardRole(raw: unknown): CommunityStewardRole {
  if (raw === 'founding_steward' || raw === 'elder_advisor' || raw === 'field_agent') return raw;
  return 'steward';
}

function normalizeStewardStatus(raw: unknown): CommunityStewardStatus {
  if (raw === 'stepped_down' || raw === 'removed') return raw;
  return 'active';
}

function mapCommunityStewardDoc(raw: Record<string, unknown>, id: string): CommunitySteward {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    personUid: typeof raw.personUid === 'string' ? raw.personUid : id,
    personDisplayName: typeof raw.personDisplayName === 'string' ? raw.personDisplayName : 'Steward',
    role: normalizeStewardRole(raw.role),
    roleTitle: typeof raw.roleTitle === 'string' ? raw.roleTitle : '',
    stewardGroup: normalizeStewardGroup(raw.stewardGroup),
    showNameOnProfile: raw.showNameOnProfile === true,
    status: normalizeStewardStatus(raw.status),
    appointedByUid: typeof raw.appointedByUid === 'string' ? raw.appointedByUid : '',
    coApprovedByUid: typeof raw.coApprovedByUid === 'string' ? raw.coApprovedByUid : '',
    stewardActionId: typeof raw.stewardActionId === 'string' ? raw.stewardActionId : '',
    appointedAtIso: typeof raw.appointedAtIso === 'string' ? raw.appointedAtIso : '',
    vettedByAdminUid: typeof raw.vettedByAdminUid === 'string' ? raw.vettedByAdminUid : '',
    vettedAtIso: typeof raw.vettedAtIso === 'string' ? raw.vettedAtIso : '',
    inviteId: typeof raw.inviteId === 'string' ? raw.inviteId : '',
    requestId: typeof raw.requestId === 'string' ? raw.requestId : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapStewardActionProposedData(raw: unknown): CommunityStewardActionProposedData | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const m = raw as Record<string, unknown>;
  const out: CommunityStewardActionProposedData = {};
  if (typeof m.rulesText === 'string') out.rulesText = m.rulesText;
  if (typeof m.description === 'string') out.description = m.description;
  if (m.role === 'steward' || m.role === 'elder_advisor' || m.role === 'field_agent') out.role = m.role;
  if (typeof m.roleTitle === 'string') out.roleTitle = m.roleTitle;
  if (
    m.stewardGroup === 'elders' ||
    m.stewardGroup === 'women' ||
    m.stewardGroup === 'youth' ||
    m.stewardGroup === 'general'
  ) {
    out.stewardGroup = m.stewardGroup;
  }
  if (typeof m.targetName === 'string') out.targetName = m.targetName;
  if (typeof m.reason === 'string') out.reason = m.reason;
  if (typeof m.evidenceNote === 'string') out.evidenceNote = m.evidenceNote;
  if (
    m.moderationState === 'pending' ||
    m.moderationState === 'approved' ||
    m.moderationState === 'flagged' ||
    m.moderationState === 'removed'
  ) {
    out.moderationState = m.moderationState;
  }
  if (typeof m.moderationNote === 'string') out.moderationNote = m.moderationNote;
  if (m.publicProfileSettings && typeof m.publicProfileSettings === 'object' && !Array.isArray(m.publicProfileSettings)) {
    out.publicProfileSettings = normalizePublicVisibilitySettings(m.publicProfileSettings);
  }
  if (
    m.disputeStatus === 'contested' ||
    m.disputeStatus === 'resolved' ||
    m.disputeStatus === 'dismissed'
  ) {
    out.disputeStatus = m.disputeStatus;
  }
  if (
    m.disputeOutcome === 'remains_contested' ||
    m.disputeOutcome === 'dual_accounts_published' ||
    m.disputeOutcome === 'record_amended' ||
    m.disputeOutcome === 'dismissed'
  ) {
    out.disputeOutcome = m.disputeOutcome;
  }
  if (typeof m.stewardDecision === 'string') out.stewardDecision = m.stewardDecision;
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeStewardActionType(raw: unknown): CommunityStewardActionType {
  const valid: CommunityStewardActionType[] = [
    'activate_community',
    'confirm_member',
    'remove_member',
    'appoint_steward',
    'grant_steward',
    'remove_steward',
    'handover_steward',
    'approve_opportunity',
    'publish_leader',
    'approve_verification',
    'moderate_notice',
    'resolve_dispute',
    'update_rules',
    'cross_community_share',
  ];
  return typeof raw === 'string' && valid.includes(raw as CommunityStewardActionType)
    ? (raw as CommunityStewardActionType)
    : 'update_rules';
}

function normalizeStewardActionStatus(raw: unknown): CommunityStewardActionStatus {
  if (raw === 'approved' || raw === 'rejected' || raw === 'executed') return raw;
  return 'proposed';
}

function mapStewardActionDoc(raw: Record<string, unknown>, id: string): CommunityStewardAction {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    actionType: normalizeStewardActionType(raw.actionType),
    initiatorStewardUid: typeof raw.initiatorStewardUid === 'string' ? raw.initiatorStewardUid : '',
    approverStewardUids: Array.isArray(raw.approverStewardUids)
      ? raw.approverStewardUids.filter((u): u is string => typeof u === 'string')
      : [],
    targetCollection: typeof raw.targetCollection === 'string' ? raw.targetCollection : '',
    targetId: typeof raw.targetId === 'string' ? raw.targetId : '',
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    rulesClause: typeof raw.rulesClause === 'string' ? raw.rulesClause : '',
    status: normalizeStewardActionStatus(raw.status),
    rejectedByUid: typeof raw.rejectedByUid === 'string' ? raw.rejectedByUid : '',
    proposedData: mapStewardActionProposedData(raw.proposedData),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapVerificationDoc(raw: Record<string, unknown>, id: string): CommunityVerification {
  const validTypes: CommunityVerificationRecordType[] = [
    'membership',
    'lineage',
    'place_heritage',
    'directory_entry',
    'organisation',
    'custom_claim',
  ];
  const recType: CommunityVerificationRecordType =
    typeof raw.recordType === 'string' && validTypes.includes(raw.recordType as CommunityVerificationRecordType)
      ? (raw.recordType as CommunityVerificationRecordType)
      : 'custom_claim';
  const confirmedByUids = Array.isArray(raw.confirmedByUids)
    ? raw.confirmedByUids.filter((u): u is string => typeof u === 'string')
    : [];
  const tier = normalizeVerificationTier(raw.tier);

  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    recordType: recType,
    recordId: typeof raw.recordId === 'string' ? raw.recordId : id,
    subjectUid: typeof raw.subjectUid === 'string' ? raw.subjectUid : '',
    tier,
    confirmedByUids,
    vouchSignals: mapVouchSignals(raw.vouchSignals),
    stewardActionId: typeof raw.stewardActionId === 'string' ? raw.stewardActionId : '',
    evidenceNote: typeof raw.evidenceNote === 'string' ? raw.evidenceNote : '',
    verifiedByUid: typeof raw.verifiedByUid === 'string' ? raw.verifiedByUid : '',
    verifiedByRole: normalizeStewardRoleOrEmpty(raw.verifiedByRole),
    verifiedAtIso: typeof raw.verifiedAtIso === 'string' ? raw.verifiedAtIso : '',
    createdByUid: typeof raw.createdByUid === 'string' ? raw.createdByUid : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export function detectCommunityVouchAnomalies(
  memberships: CommunityMembership[],
  verifications: CommunityVerification[],
): CommunityVouchAnomaly[] {
  const anomalies: CommunityVouchAnomaly[] = [];
  const nameByUid = new Map<string, string>();
  for (const m of memberships) {
    if (m.personUid && m.personDisplayName) {
      nameByUid.set(m.personUid, m.personDisplayName);
    }
  }
  const labelFor = (uid: string) => nameByUid.get(uid) || 'A member';

  const voucherActivity = new Map<string, Array<{ tsMs: number; targetLabel: string }>>();
  const memberVouches = new Map<string, Set<string>>();

  const inspectSignals = (
    targetCollection: 'memberships' | 'verifications',
    targetId: string,
    targetLabel: string,
    signals: CommunityVouchSignal[],
  ) => {
    if (!signals || signals.length === 0) return;

    const newAccountSignals = signals.filter((s) => s.isNewAccount);
    if (newAccountSignals.length > 0) {
      const names = newAccountSignals.map((s) => labelFor(s.uid));
      const uniqueNames = Array.from(new Set(names));
      const sev: 'notice' | 'warning' = newAccountSignals.length >= 2 ? 'warning' : 'notice';
      anomalies.push({
        id: `anom_new_${targetCollection}_${targetId}`,
        targetCollection,
        targetId,
        targetLabel,
        kind: 'new_account_vouches',
        severity: sev,
        message:
          newAccountSignals.length >= 2
            ? `${newAccountSignals.length} vouches for ${targetLabel} came from accounts created within the last 14 days (${uniqueNames.join(', ')}).`
            : `1 vouch for ${targetLabel} came from an account created within the last 14 days (${uniqueNames[0]}).`,
      });
    }

    const dated = signals
      .map((s) => ({ ...s, tsMs: Date.parse(s.vouchedAtIso) }))
      .filter((s) => Number.isFinite(s.tsMs))
      .sort((a, b) => a.tsMs - b.tsMs);

    if (dated.length >= 2) {
      let hasBurst = false;
      for (let i = 1; i < dated.length; i += 1) {
        if (dated[i].tsMs - dated[i - 1].tsMs <= 15 * 60 * 1000) {
          hasBurst = true;
          break;
        }
      }
      if (hasBurst) {
        anomalies.push({
          id: `anom_burst_${targetCollection}_${targetId}`,
          targetCollection,
          targetId,
          targetLabel,
          kind: 'rapid_vouch_burst',
          severity: 'warning',
          message: `Multiple vouches for ${targetLabel} happened within 15 minutes of each other. Check before confirming.`,
        });
      }
    }

    for (const s of signals) {
      const tsMs = Date.parse(s.vouchedAtIso);
      const list = voucherActivity.get(s.uid) || [];
      list.push({ tsMs: Number.isFinite(tsMs) ? tsMs : 0, targetLabel });
      voucherActivity.set(s.uid, list);

      if (targetCollection === 'memberships') {
        const targets = memberVouches.get(s.uid) || new Set<string>();
        targets.add(targetId);
        memberVouches.set(s.uid, targets);
      }
    }
  };

  for (const m of memberships) {
    inspectSignals('memberships', m.personUid, m.personDisplayName || 'Member', m.vouchSignals);
  }
  for (const v of verifications) {
    const typeLabel = v.recordType.replace(/_/g, ' ');
    const snippet = clamp(v.evidenceNote, 48);
    const label = snippet ? `${typeLabel}: "${snippet}"` : `${typeLabel} record`;
    inspectSignals('verifications', v.id, label, v.vouchSignals);
  }

  for (const [voucherUid, entries] of voucherActivity.entries()) {
    const validTimes = entries.filter((e) => e.tsMs > 0).sort((a, b) => a.tsMs - b.tsMs);
    let maxIn24h = 0;
    let left = 0;
    for (let right = 0; right < validTimes.length; right += 1) {
      while (validTimes[right].tsMs - validTimes[left].tsMs > 24 * 60 * 60 * 1000) {
        left += 1;
      }
      maxIn24h = Math.max(maxIn24h, right - left + 1);
    }
    if (maxIn24h >= 4) {
      anomalies.push({
        id: `anom_vol_${voucherUid}`,
        targetCollection: 'memberships',
        targetId: voucherUid,
        targetLabel: labelFor(voucherUid),
        kind: 'high_volume_voucher',
        severity: 'warning',
        message: `${labelFor(voucherUid)} cast ${maxIn24h} vouches within 24 hours across members and records.`,
      });
    }
  }

  const seenPairs = new Set<string>();
  for (const [uidA, targetsA] of memberVouches.entries()) {
    for (const uidB of targetsA) {
      if (uidA === uidB) continue;
      const targetsB = memberVouches.get(uidB);
      if (targetsB && targetsB.has(uidA)) {
        const pairKey = uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          anomalies.push({
            id: `anom_mutual_${pairKey}`,
            targetCollection: 'memberships',
            targetId: uidA < uidB ? uidA : uidB,
            targetLabel: `${labelFor(uidA)} & ${labelFor(uidB)}`,
            kind: 'mutual_vouch_pair',
            severity: 'notice',
            message: `${labelFor(uidA)} and ${labelFor(uidB)} vouched for each other's memberships.`,
          });
        }
      }
    }
  }

  return anomalies.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1));
}

function computeDisplayCountsForCommunity(
  comm: Pick<Release2Community, 'status' | 'minGroupSize'>,
  residentCount: number,
  extendedCount: number,
): { residentDisplayCount: number | null; extendedDisplayCount: number | null } {
  if (
    comm.status !== 'active' ||
    residentCount < comm.minGroupSize ||
    extendedCount < comm.minGroupSize
  ) {
    return { residentDisplayCount: null, extendedDisplayCount: null };
  }
  return {
    residentDisplayCount: residentCount,
    extendedDisplayCount: extendedCount,
  };
}

function normalizeDirectoryListingFields(raw: unknown): CommunityDirectoryListingFields {
  const m =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    showDisplayName: m.showDisplayName === true,
    showMemberType: m.showMemberType === true,
    showRoleOrCraft: m.showRoleOrCraft === true,
    showSkills: m.showSkills === true,
    showLocality: m.showLocality === true,
    showHeritageOrigin: m.showHeritageOrigin === true,
    showBio: m.showBio === true,
    showLanguages: m.showLanguages === true,
    showContactNote: m.showContactNote === true,
  };
}

function mapDirectoryEntryDoc(raw: Record<string, unknown>, id: string): CommunityDirectoryEntry {
  const lf = normalizeDirectoryListingFields(raw.listingFields);
  const memberTypeLabel =
    raw.memberTypeLabel === 'resident' || raw.memberTypeLabel === 'extended'
      ? raw.memberTypeLabel
      : '';
  const entryKind: CommunityDirectoryEntryKind =
    raw.entryKind === 'enterprise' || raw.entryKind === 'organisation' ? raw.entryKind : 'person';
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    ownerUid: typeof raw.ownerUid === 'string' ? raw.ownerUid : id,
    entryKind,
    listed: raw.listed === true,
    listingFields: lf,
    displayName: typeof raw.displayName === 'string' ? raw.displayName : '',
    memberTypeLabel,
    roleOrCraft: typeof raw.roleOrCraft === 'string' ? raw.roleOrCraft : '',
    skills: typeof raw.skills === 'string' ? raw.skills : '',
    locality: typeof raw.locality === 'string' ? raw.locality : '',
    heritageOrigin: typeof raw.heritageOrigin === 'string' ? raw.heritageOrigin : '',
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    languages: Array.isArray(raw.languages)
      ? raw.languages.filter((l): l is string => typeof l === 'string' && Boolean(l.trim()))
      : [],
    contactNote: typeof raw.contactNote === 'string' ? raw.contactNote : '',
    verificationTier: normalizeVerificationTier(raw.verificationTier),
    verificationId: typeof raw.verificationId === 'string' ? raw.verificationId : '',
    consentGrantedAtIso: typeof raw.consentGrantedAtIso === 'string' ? raw.consentGrantedAtIso : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function normalizeNoticeCategory(raw: unknown): CommunityNoticeCategory {
  if (raw === 'event' || raw === 'request') return raw;
  return 'announcement';
}

function normalizeNoticeReportReason(raw: unknown): CommunityNoticeReportReason {
  if (
    raw === 'harassment' ||
    raw === 'privacy_concern' ||
    raw === 'inaccurate' ||
    raw === 'spam'
  ) {
    return raw;
  }
  return 'inappropriate';
}

function mapCommunityNoticeReportDoc(
  raw: Record<string, unknown>,
  id: string,
): CommunityNoticeReport {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    noticeId: typeof raw.noticeId === 'string' ? raw.noticeId : '',
    reporterUid: typeof raw.reporterUid === 'string' ? raw.reporterUid : id,
    reporterName: typeof raw.reporterName === 'string' ? raw.reporterName : 'Member',
    reporterMemberType: raw.reporterMemberType === 'extended' ? 'extended' : 'resident',
    reason: normalizeNoticeReportReason(raw.reason),
    details: typeof raw.details === 'string' ? raw.details : '',
    status: 'open',
    createdAt: tsToIso(raw.createdAt),
  };
}

function mapCommunityNoticeDoc(raw: Record<string, unknown>, id: string): CommunityNotice {
  const status: CommunityNoticeStatus =
    raw.status === 'published' || raw.status === 'archived' ? raw.status : 'draft';
  const moderationState: CommunityNoticeModerationState =
    raw.moderationState === 'approved' ||
    raw.moderationState === 'flagged' ||
    raw.moderationState === 'removed'
      ? raw.moderationState
      : 'pending';
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    authorUid: typeof raw.authorUid === 'string' ? raw.authorUid : '',
    authorName: typeof raw.authorName === 'string' ? raw.authorName : 'Member',
    authorMemberType: raw.authorMemberType === 'extended' ? 'extended' : 'resident',
    category: normalizeNoticeCategory(raw.category),
    eventDate: typeof raw.eventDate === 'string' ? raw.eventDate : '',
    eventLocation: typeof raw.eventLocation === 'string' ? raw.eventLocation : '',
    title: typeof raw.title === 'string' ? raw.title : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    pinned: raw.pinned === true,
    pinnedAtIso: typeof raw.pinnedAtIso === 'string' ? raw.pinnedAtIso : '',
    status,
    moderationState,
    moderatedByStewardUids: Array.isArray(raw.moderatedByStewardUids)
      ? raw.moderatedByStewardUids.filter((u): u is string => typeof u === 'string')
      : [],
    moderationActionId: typeof raw.moderationActionId === 'string' ? raw.moderationActionId : '',
    moderationNote: typeof raw.moderationNote === 'string' ? raw.moderationNote : '',
    rulesClause: typeof raw.rulesClause === 'string' ? raw.rulesClause : '',
    reportCount: typeof raw.reportCount === 'number' && raw.reportCount >= 0 ? raw.reportCount : 0,
    reports: [],
    myReport: null,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapCommunityInviteDoc(raw: Record<string, unknown>, id: string): CommunityInvite {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    memberTypeDefault: raw.memberTypeDefault === 'extended' ? 'extended' : 'resident',
    createdByUid: typeof raw.createdByUid === 'string' ? raw.createdByUid : '',
    createdByName: typeof raw.createdByName === 'string' ? raw.createdByName : 'Admin',
    active: raw.active === true,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function normalizeResourceKind(raw: unknown): CommunityResourceKind {
  if (raw === 'contact' || raw === 'opportunity') return raw;
  return 'document';
}

function normalizeResourceAskType(raw: unknown): CommunityResourceAskType {
  if (
    raw === 'needs_support' ||
    raw === 'open_to_investment' ||
    raw === 'skills_wanted' ||
    raw === 'partnership'
  ) {
    return raw;
  }
  return '';
}

function normalizeTrustLabel(raw: unknown): CommunityTrustLabel {
  if (raw === 'official_record' || raw === 'open_data' || raw === 'estimated') return raw;
  return 'community_verified';
}

function normalizeResourceStatus(raw: unknown): CommunityResourceStatus {
  if (raw === 'waiting_approval' || raw === 'returned') return raw;
  return 'published';
}

function mapCommunityResourceDoc(raw: Record<string, unknown>, id: string): CommunityResource {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    resourceKind: normalizeResourceKind(raw.resourceKind),
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    documentUrl: typeof raw.documentUrl === 'string' ? raw.documentUrl : '',
    contactName: typeof raw.contactName === 'string' ? raw.contactName : '',
    contactDetails: typeof raw.contactDetails === 'string' ? raw.contactDetails : '',
    contactUid: typeof raw.contactUid === 'string' ? raw.contactUid : '',
    askType: normalizeResourceAskType(raw.askType),
    trustLabel: normalizeTrustLabel(raw.trustLabel),
    involvesLandOrLeaders: raw.involvesLandOrLeaders === true,
    status: normalizeResourceStatus(raw.status),
    reviewNote: typeof raw.reviewNote === 'string' ? raw.reviewNote : '',
    createdByUid: typeof raw.createdByUid === 'string' ? raw.createdByUid : '',
    createdByName: typeof raw.createdByName === 'string' ? raw.createdByName : 'Admin',
    approvedByUid: typeof raw.approvedByUid === 'string' ? raw.approvedByUid : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapCommunityPollDoc(raw: Record<string, unknown>, id: string): CommunityPoll {
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options: CommunityPollOption[] = rawOptions
    .filter((o): o is Record<string, unknown> => Boolean(o) && typeof o === 'object' && !Array.isArray(o))
    .map((o, idx) => ({
      id: typeof o.id === 'string' && o.id ? o.id : `opt_${idx + 1}`,
      label: typeof o.label === 'string' ? o.label : '',
      votes: typeof o.votes === 'number' && Number.isFinite(o.votes) ? Math.max(0, Math.floor(o.votes)) : 0,
    }))
    .filter((o) => Boolean(o.label));
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    question: typeof raw.question === 'string' ? raw.question : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    closesNote: typeof raw.closesNote === 'string' ? raw.closesNote : '',
    status: raw.status === 'closed' ? 'closed' : 'open',
    options,
    totalVotes:
      typeof raw.totalVotes === 'number' && Number.isFinite(raw.totalVotes)
        ? Math.max(0, Math.floor(raw.totalVotes))
        : options.reduce((acc, o) => acc + o.votes, 0),
    createdByUid: typeof raw.createdByUid === 'string' ? raw.createdByUid : '',
    createdByName: typeof raw.createdByName === 'string' ? raw.createdByName : 'Admin',
    closedByUid: typeof raw.closedByUid === 'string' ? raw.closedByUid : '',
    closedAtIso: typeof raw.closedAtIso === 'string' ? raw.closedAtIso : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapCommunityPollVoteDoc(raw: Record<string, unknown>, id: string): CommunityPollVote {
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    pollId: typeof raw.pollId === 'string' ? raw.pollId : '',
    voterUid: typeof raw.voterUid === 'string' ? raw.voterUid : id,
    optionId: typeof raw.optionId === 'string' ? raw.optionId : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function normalizeDisputeTargetType(raw: unknown): CommunityDisputeTargetType {
  const valid: CommunityDisputeTargetType[] = [
    'lineage',
    'clan',
    'land',
    'membership',
    'directory_entry',
    'verification',
    'notice',
    'other',
  ];
  return typeof raw === 'string' && valid.includes(raw as CommunityDisputeTargetType)
    ? (raw as CommunityDisputeTargetType)
    : 'other';
}

function normalizeDisputeStatus(raw: unknown): CommunityDisputeStatus {
  if (raw === 'contested' || raw === 'under_review' || raw === 'resolved' || raw === 'dismissed') {
    return raw;
  }
  return 'open';
}

function normalizeDisputeOutcome(raw: unknown): CommunityDisputeOutcome {
  if (
    raw === 'remains_contested' ||
    raw === 'dual_accounts_published' ||
    raw === 'record_amended' ||
    raw === 'dismissed'
  ) {
    return raw;
  }
  return 'pending';
}

function mapCommunityDisputeDoc(raw: Record<string, unknown>, id: string): CommunityDispute {
  const alternativeAccounts: CommunityDisputeAlternativeAccount[] = Array.isArray(raw.alternativeAccounts)
    ? raw.alternativeAccounts
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
        .map((item) => ({
          id: typeof item.id === 'string' ? item.id : '',
          authorUid: typeof item.authorUid === 'string' ? item.authorUid : '',
          authorName: typeof item.authorName === 'string' ? item.authorName : 'Member',
          accountText: typeof item.accountText === 'string' ? item.accountText : '',
          recordedAtIso: typeof item.recordedAtIso === 'string' ? item.recordedAtIso : '',
        }))
        .filter((item) => Boolean(item.id && item.accountText))
    : [];

  const auditTrail: CommunityDisputeAuditEntry[] = Array.isArray(raw.auditTrail)
    ? raw.auditTrail
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
        .map((item) => ({
          id: typeof item.id === 'string' ? item.id : '',
          actorUid: typeof item.actorUid === 'string' ? item.actorUid : '',
          action: typeof item.action === 'string' ? item.action : 'updated',
          note: typeof item.note === 'string' ? item.note : '',
          recordedAtIso: typeof item.recordedAtIso === 'string' ? item.recordedAtIso : '',
        }))
        .filter((item) => Boolean(item.id && item.action))
    : [];

  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    raisedByUid: typeof raw.raisedByUid === 'string' ? raw.raisedByUid : '',
    raisedByName: typeof raw.raisedByName === 'string' ? raw.raisedByName : 'Member',
    targetRecordType: normalizeDisputeTargetType(raw.targetRecordType),
    targetRecordId: typeof raw.targetRecordId === 'string' ? raw.targetRecordId : '',
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    status: normalizeDisputeStatus(raw.status),
    stewardDecision: typeof raw.stewardDecision === 'string' ? raw.stewardDecision : '',
    outcome: normalizeDisputeOutcome(raw.outcome),
    stewardActionId: typeof raw.stewardActionId === 'string' ? raw.stewardActionId : '',
    stewardApproverUids: Array.isArray(raw.stewardApproverUids)
      ? raw.stewardApproverUids.filter((u): u is string => typeof u === 'string')
      : [],
    alternativeAccounts,
    auditTrail,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export async function getCommunityWorkspaceFs(
  uid: string,
  communityId: string,
): Promise<CommunityWorkspaceData> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);

  const [commSnap, memSnap, stewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(stewRef).catch(() => null),
  ]);

  if (!commSnap.exists()) {
    throw new Error('This community could not be found.');
  }
  if (!memSnap.exists()) {
    throw new Error('You must be a confirmed member to open this community.');
  }
  const myMembership = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (myMembership.status !== 'confirmed') {
    throw new Error('Wait for steward approval before opening this community.');
  }

  const community = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mySteward =
    stewSnap && stewSnap.exists()
      ? mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id)
      : null;
  const isActiveVerifier = mySteward !== null && mySteward.status === 'active';
  const isActiveGovSteward = isActiveVerifier && mySteward.role !== 'field_agent';

  const stewardsPromise = getDocs(query(collection(db, 'communities', cleanCid, 'stewards'), limit(50)))
    .then((s) => s.docs.map((d) => mapCommunityStewardDoc(d.data() as Record<string, unknown>, d.id)))
    .catch((err) => handleFirestoreError(err, OperationType.LIST, `communities/${cleanCid}/stewards`));

  const verificationsPromise = getDocs(
    community.status === 'active' || isActiveVerifier
      ? query(collection(db, 'communities', cleanCid, 'verifications'), limit(80))
      : query(collection(db, 'communities', cleanCid, 'verifications'), where('subjectUid', '==', uid), limit(50)),
  )
    .then((s) =>
      s.docs
        .map((d) => mapVerificationDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    )
    .catch(() => [] as CommunityVerification[]);

  const membershipsPromise: Promise<CommunityMembership[]> = isActiveVerifier
    ? getDocs(query(collection(db, 'communities', cleanCid, 'memberships'), limit(150)))
        .then((s) => s.docs.map((d) => mapCommunityMembershipDoc(d.data() as Record<string, unknown>, d.id)))
        .catch((err) => handleFirestoreError(err, OperationType.LIST, `communities/${cleanCid}/memberships`))
    : Promise.resolve([myMembership]);

  const countersPromise: Promise<CommunityCounterLedger | null> = isActiveGovSteward
    ? getDoc(doc(db, 'communities', cleanCid, 'stewardCounters', 'summary'))
        .then((snap) => {
          if (!snap.exists()) return null;
          const d = snap.data() as Record<string, unknown>;
          return {
            id: 'summary' as const,
            communityId: cleanCid,
            residentConfirmedCount:
              typeof d.residentConfirmedCount === 'number' ? d.residentConfirmedCount : 0,
            extendedConfirmedCount:
              typeof d.extendedConfirmedCount === 'number' ? d.extendedConfirmedCount : 0,
            updatedAt: tsToIso(d.updatedAt),
          };
        })
        .catch(() => null)
    : Promise.resolve(null);

  const isPlaceApprover = await isCurrentUserPlaceApproverFs(uid);

  const actionsPromise: Promise<CommunityStewardAction[]> =
    isActiveGovSteward || isPlaceApprover
      ? getDocs(query(collection(db, 'communities', cleanCid, 'stewardActions'), limit(100)))
          .then((s) =>
            s.docs
              .map((d) => mapStewardActionDoc(d.data() as Record<string, unknown>, d.id))
              .sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt)),
          )
          .catch(() => [] as CommunityStewardAction[])
      : getDocs(
          query(
            collection(db, 'communities', cleanCid, 'stewardActions'),
            where('actionType', '==', 'appoint_steward'),
            where('targetId', '==', uid),
            limit(10),
          ),
        )
          .then((s) =>
            s.docs
              .map((d) => mapStewardActionDoc(d.data() as Record<string, unknown>, d.id))
              .sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt)),
          )
          .catch(() => [] as CommunityStewardAction[]);

  const myDirectoryPromise: Promise<CommunityDirectoryEntry | null> = getDoc(
    doc(db, 'communities', cleanCid, 'directoryEntries', uid),
  )
    .then((snap) =>
      snap.exists() ? mapDirectoryEntryDoc(snap.data() as Record<string, unknown>, snap.id) : null,
    )
    .catch(() => null);

  const directoryEntriesPromise: Promise<CommunityDirectoryEntry[]> =
    community.status === 'active'
      ? (isActiveGovSteward
          ? Promise.all([
              getDocs(
                query(
                  collection(db, 'communities', cleanCid, 'directoryEntries'),
                  where('listed', '==', true),
                  limit(150),
                ),
              ).catch(() => null),
              getDocs(
                query(
                  collection(db, 'communities', cleanCid, 'directoryEntries'),
                  where('entryKind', 'in', ['organisation', 'enterprise']),
                  limit(100),
                ),
              ).catch(() => null),
            ]).then(([listedSnap, orgSnap]) => {
              const merged = new Map<string, CommunityDirectoryEntry>();
              if (listedSnap) {
                for (const d of listedSnap.docs) {
                  merged.set(d.id, mapDirectoryEntryDoc(d.data() as Record<string, unknown>, d.id));
                }
              }
              if (orgSnap) {
                for (const d of orgSnap.docs) {
                  merged.set(d.id, mapDirectoryEntryDoc(d.data() as Record<string, unknown>, d.id));
                }
              }
              return Array.from(merged.values()).sort((a, b) =>
                (a.displayName || 'Confirmed member').localeCompare(
                  b.displayName || 'Confirmed member',
                ),
              );
            })
          : getDocs(
              query(
                collection(db, 'communities', cleanCid, 'directoryEntries'),
                where('listed', '==', true),
                limit(150),
              ),
            )
              .then((s) =>
                s.docs
                  .map((d) => mapDirectoryEntryDoc(d.data() as Record<string, unknown>, d.id))
                  .sort((a, b) =>
                    (a.displayName || 'Confirmed member').localeCompare(
                      b.displayName || 'Confirmed member',
                    ),
                  ),
              )
              .catch(() => []))
      : Promise.resolve([]);

  const sortNoticesPinnedFirst = (arr: CommunityNotice[]): CommunityNotice[] =>
    arr.sort((a, b) => {
      const aPinned = a.pinned === true && a.moderationState !== 'removed' ? 1 : 0;
      const bPinned = b.pinned === true && b.moderationState !== 'removed' ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      if (aPinned === 1) {
        const pinCmp = (b.pinnedAtIso || b.updatedAt).localeCompare(a.pinnedAtIso || a.updatedAt);
        if (pinCmp !== 0) return pinCmp;
      }
      return (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt);
    });

  const noticesPromise: Promise<CommunityNotice[]> = (
    isActiveGovSteward
      ? getDocs(query(collection(db, 'communities', cleanCid, 'notices'), limit(100)))
          .then((s) =>
            sortNoticesPinnedFirst(
              s.docs.map((d) => mapCommunityNoticeDoc(d.data() as Record<string, unknown>, d.id)),
            ),
          )
          .catch(() => [] as CommunityNotice[])
      : Promise.all([
          getDocs(
            query(
              collection(db, 'communities', cleanCid, 'notices'),
              where('status', '==', 'published'),
              where('moderationState', '==', 'approved'),
              limit(80),
            ),
          ).catch(() => null),
          getDocs(
            query(
              collection(db, 'communities', cleanCid, 'notices'),
              where('authorUid', '==', uid),
              limit(30),
            ),
          ).catch(() => null),
        ]).then(([pubSnap, mineSnap]) => {
          const merged = new Map<string, CommunityNotice>();
          if (pubSnap) {
            for (const d of pubSnap.docs) {
              merged.set(d.id, mapCommunityNoticeDoc(d.data() as Record<string, unknown>, d.id));
            }
          }
          if (mineSnap) {
            for (const d of mineSnap.docs) {
              merged.set(d.id, mapCommunityNoticeDoc(d.data() as Record<string, unknown>, d.id));
            }
          }
          return sortNoticesPinnedFirst(Array.from(merged.values()));
        })
  ).then(async (list) => {
    const reportedList = list.filter((n) => n.reportCount > 0);
    if (reportedList.length === 0) return list;
    await Promise.all(
      reportedList.map(async (n) => {
        if (isActiveGovSteward) {
          const repSnap = await getDocs(
            query(
              collection(db, 'communities', cleanCid, 'notices', n.id, 'reports'),
              limit(30),
            ),
          ).catch(() => null);
          if (repSnap) {
            n.reports = repSnap.docs
              .map((r) => mapCommunityNoticeReportDoc(r.data() as Record<string, unknown>, r.id))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            n.myReport = n.reports.find((r) => r.reporterUid === uid) || null;
          }
        } else {
          const myRepSnap = await getDoc(
            doc(db, 'communities', cleanCid, 'notices', n.id, 'reports', uid),
          ).catch(() => null);
          if (myRepSnap && myRepSnap.exists()) {
            n.myReport = mapCommunityNoticeReportDoc(
              myRepSnap.data() as Record<string, unknown>,
              myRepSnap.id,
            );
          }
        }
      }),
    );
    return list;
  });

  const disputesPromise: Promise<CommunityDispute[]> = getDocs(
    query(collection(db, 'communities', cleanCid, 'disputes'), limit(80)),
  )
    .then((s) =>
      s.docs
        .map((d) => mapCommunityDisputeDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    )
    .catch(() => [] as CommunityDispute[]);

  const heritageLinksPromise: Promise<CommunityHeritageLink[]> = getDocs(
    query(collection(db, 'communities', cleanCid, 'heritageLinks'), limit(60)),
  )
    .then((s) =>
      s.docs
        .map((d) => mapCommunityHeritageLinkDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    )
    .catch(() => [] as CommunityHeritageLink[]);

  const publicProfilePromise: Promise<CommunityPublicProfile | null> = getDoc(
    doc(db, 'communityPublicProfiles', cleanCid),
  )
    .then((snap) =>
      snap.exists() ? mapCommunityPublicProfileDoc(snap.data() as Record<string, unknown>, snap.id) : null,
    )
    .catch(() => null);

  const resourcesPromise: Promise<CommunityResource[]> = getDocs(
    isActiveGovSteward || isPlaceApprover
      ? query(collection(db, 'communities', cleanCid, 'resources'), limit(100))
      : query(
          collection(db, 'communities', cleanCid, 'resources'),
          where('status', '==', 'published'),
          limit(100),
        ),
  )
    .then((s) =>
      s.docs
        .map((d) => mapCommunityResourceDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    )
    .catch(() => [] as CommunityResource[]);

  const pollsAndVotesPromise: Promise<{
    polls: CommunityPoll[];
    myPollVotes: Record<string, CommunityPollVote>;
  }> = getDocs(query(collection(db, 'communities', cleanCid, 'polls'), limit(40)))
    .then(async (s) => {
      const polls = s.docs
        .map((d) => mapCommunityPollDoc(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
          return (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt);
        });
      const myPollVotes: Record<string, CommunityPollVote> = {};
      await Promise.all(
        polls.map(async (p) => {
          const vSnap = await getDoc(
            doc(db, 'communities', cleanCid, 'polls', p.id, 'votes', uid),
          ).catch(() => null);
          if (vSnap && vSnap.exists()) {
            myPollVotes[p.id] = mapCommunityPollVoteDoc(
              vSnap.data() as Record<string, unknown>,
              vSnap.id,
            );
          }
        }),
      );
      return { polls, myPollVotes };
    })
    .catch(() => ({ polls: [] as CommunityPoll[], myPollVotes: {} as Record<string, CommunityPollVote> }));

  const invitesPromise: Promise<CommunityInvite[]> = isActiveGovSteward
    ? getDocs(query(collection(db, 'communities', cleanCid, 'invites'), limit(30)))
        .then((s) =>
          s.docs
            .map((d) => mapCommunityInviteDoc(d.data() as Record<string, unknown>, d.id))
            .sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt)),
        )
        .catch(() => [] as CommunityInvite[])
    : Promise.resolve([]);

  const [
    stewards,
    verifications,
    memberships,
    counters,
    actions,
    myDirectoryEntry,
    directoryEntries,
    notices,
    disputes,
    heritageLinks,
    publicProfile,
    resources,
    pollsBundle,
    invites,
  ] = await Promise.all([
    stewardsPromise,
    verificationsPromise,
    membershipsPromise,
    countersPromise,
    actionsPromise,
    myDirectoryPromise,
    directoryEntriesPromise,
    noticesPromise,
    disputesPromise,
    heritageLinksPromise,
    publicProfilePromise,
    resourcesPromise,
    pollsAndVotesPromise,
    invitesPromise,
  ]);

  const sortedMemberships = memberships.sort((a, b) =>
    a.personDisplayName.localeCompare(b.personDisplayName),
  );
  const vouchAnomalies = isActiveGovSteward
    ? detectCommunityVouchAnomalies(sortedMemberships, verifications)
    : [];

  return {
    community,
    myMembership,
    mySteward,
    stewards: stewards.sort((a, b) => a.personDisplayName.localeCompare(b.personDisplayName)),
    memberships: sortedMemberships,
    counters,
    actions,
    verifications,
    vouchAnomalies,
    myDirectoryEntry,
    directoryEntries,
    notices,
    disputes,
    heritageLinks,
    publicProfile,
    resources,
    polls: pollsBundle.polls,
    myPollVotes: pollsBundle.myPollVotes,
    invites,
    isPlaceApprover,
  };
}

export async function updateMyStewardGroupFs(
  uid: string,
  communityId: string,
  stewardGroup: CommunityStewardGroup,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const cleanGroup: CommunityStewardGroup = normalizeStewardGroup(stewardGroup);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  try {
    await updateDoc(stewRef, {
      stewardGroup: cleanGroup,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, stewRef.path);
  }
}

export async function updateMyStewardProfileNameOptInFs(
  uid: string,
  communityId: string,
  showNameOnProfile: boolean,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const commRef = doc(db, 'communities', cleanCid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const pubRef = doc(db, 'communityPublicProfiles', cleanCid);
  const [commSnap, stewSnap, stewsSnap, heritSnap, pubSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
    getDocs(query(collection(db, 'communities', cleanCid, 'stewards'), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'communities', cleanCid, 'heritageLinks'), limit(40))).catch(() => null),
    getDoc(pubRef).catch(() => null),
  ]);
  if (!commSnap.exists() || !stewSnap.exists()) {
    throw new Error('Steward record could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const myStew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (myStew.status !== 'active') {
    throw new Error('Only active stewards can change profile name opt-in.');
  }

  const batch = writeBatch(db);
  batch.update(stewRef, {
    showNameOnProfile,
    updatedAt: serverTimestamp(),
  });

  if (pubSnap && pubSnap.exists() && myStew.role !== 'field_agent') {
    const stewardsList = stewsSnap
      ? stewsSnap.docs.map((d) =>
          d.id === uid
            ? { ...myStew, showNameOnProfile }
            : mapCommunityStewardDoc(d.data() as Record<string, unknown>, d.id),
        )
      : [{ ...myStew, showNameOnProfile }];
    const linksList = heritSnap
      ? heritSnap.docs.map((d) => mapCommunityHeritageLinkDoc(d.data() as Record<string, unknown>, d.id))
      : [];
    const existingPub = mapCommunityPublicProfileDoc(pubSnap.data() as Record<string, unknown>, pubSnap.id);
    batch.set(
      pubRef,
      buildCommunityPublicProfilePayload(
        comm,
        stewardsList,
        linksList,
        existingPub.stewardActionId || comm.lastGovernanceActionId,
      ),
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, stewRef.path);
  }

  await recordActivityEventFs(
    uid,
    'COMMUNITY_STEWARD_NAME_OPTIN_UPDATED',
    `${showNameOnProfile ? 'Showed' : 'Hid'} your steward name on "${comm.name}" community profile`,
    'community',
    {
      scope: 'community_steward_name',
      previous: showNameOnProfile ? 'private' : 'community',
      selected: showNameOnProfile ? 'community' : 'private',
    },
  );
}

export async function stepDownAsStewardFs(
  uid: string,
  communityId: string,
  reason?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const commRef = doc(db, 'communities', cleanCid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const [commSnap, stewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
  ]);
  if (!commSnap.exists() || !stewSnap.exists()) {
    throw new Error('Steward record could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const stew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (stew.status !== 'active') {
    throw new Error('You are not currently active in this role.');
  }

  if (stew.role === 'field_agent') {
    const batch = writeBatch(db);
    batch.update(stewRef, {
      status: 'stepped_down',
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, stewRef.path);
    }
    return;
  }

  if (comm.status === 'active' && comm.stewardCount < 3) {
    throw new Error('An active community needs at least two stewards. Appoint another steward before stepping down.');
  }
  if (comm.stewardCount < 2) {
    throw new Error('You are the only steward right now. Appoint another steward before stepping down.');
  }

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const cleanReason = clamp(reason, 200);
  const summary = clamp(
    `${stew.personDisplayName} stepped down as steward${cleanReason ? ` (${cleanReason})` : ''}`,
    500,
  );

  const pubRef = doc(db, 'communityPublicProfiles', cleanCid);
  const pubSnap = await getDoc(pubRef).catch(() => null);
  let nextPubPayload: Record<string, unknown> | null = null;
  if (pubSnap && pubSnap.exists()) {
    const [stewsSnap, heritSnap] = await Promise.all([
      getDocs(query(collection(db, 'communities', cleanCid, 'stewards'), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'communities', cleanCid, 'heritageLinks'), limit(40))).catch(() => null),
    ]);
    const stewardsList = (stewsSnap
      ? stewsSnap.docs.map((d) => mapCommunityStewardDoc(d.data() as Record<string, unknown>, d.id))
      : []
    ).map((item) =>
      item.personUid === uid ? { ...item, status: 'stepped_down' as const } : item,
    );
    const linksList = heritSnap
      ? heritSnap.docs.map((d) => mapCommunityHeritageLinkDoc(d.data() as Record<string, unknown>, d.id))
      : [];
    const existingPub = mapCommunityPublicProfileDoc(
      pubSnap.data() as Record<string, unknown>,
      pubSnap.id,
    );
    nextPubPayload = buildCommunityPublicProfilePayload(
      { ...comm, stewardCount: Math.max(0, comm.stewardCount - 1) },
      stewardsList,
      linksList,
      existingPub.stewardActionId || comm.lastGovernanceActionId,
    );
  }

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'remove_steward',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'stewards',
    targetId: uid,
    summary,
    rulesClause: 'Voluntary steward step-down',
    status: 'executed',
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(stewRef, {
    status: 'stepped_down',
    updatedAt: serverTimestamp(),
  });
  batch.update(commRef, {
    stewardCount: comm.stewardCount - 1,
    updatedAt: serverTimestamp(),
  });
  if (nextPubPayload) {
    batch.set(pubRef, nextPubPayload);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, stewRef.path);
  }
}

export async function executeFormingSingleStewardActionFs(
  uid: string,
  communityId: string,
  input: {
    actionType: 'confirm_member' | 'appoint_steward';
    targetUid: string;
    role?: 'steward' | 'elder_advisor' | 'field_agent';
    stewardGroup?: CommunityStewardGroup;
    rulesClause?: string;
  },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTargetUid = clamp(input.targetUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetUid)) {
    throw new Error('Invalid community or member identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanTargetUid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const stewTargetRef = doc(db, 'communities', cleanCid, 'stewards', cleanTargetUid);

  const [commSnap, memSnap, cntSnap, stewTargetSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    getDoc(stewTargetRef).catch(() => null),
  ]);

  if (!commSnap.exists()) throw new Error('Community not found.');
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  if (comm.status !== 'forming' || comm.stewardCount >= 2) {
    throw new Error('Two stewards must agree now that this community has multiple stewards.');
  }
  if (!memSnap.exists()) throw new Error('Member record not found.');
  const targetMem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const batch = writeBatch(db);
  const cleanClause = clamp(input.rulesClause, 200) || 'Founding steward forming action';

  if (input.actionType === 'confirm_member') {
    if (targetMem.status !== 'pending' || !targetMem.consentGranted) {
      throw new Error('Only pending requests with active consent can be approved.');
    }
    if (!cntSnap.exists()) throw new Error('Community counter summary is missing.');
    const cntData = cntSnap.data() as {
      residentConfirmedCount?: number;
      extendedConfirmedCount?: number;
    };
    const resCur = typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0;
    const extCur = typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0;
    const nextRes = targetMem.memberType === 'resident' ? resCur + 1 : resCur;
    const nextExt = targetMem.memberType === 'extended' ? extCur + 1 : extCur;
    const nextProgress = computeActivationProgressPercent(
      nextRes,
      nextExt,
      comm.minGroupSize,
      comm.activationThreshold,
    );

    batch.set(actRef, {
      id: actionId,
      numericId: toNumericId(actionId),
      communityId: cleanCid,
      actionType: 'confirm_member',
      initiatorStewardUid: uid,
      approverStewardUids: [uid],
      targetCollection: 'memberships',
      targetId: cleanTargetUid,
      summary: clamp(
        `Approved ${targetMem.personDisplayName} as ${targetMem.memberType === 'extended' ? 'extended member' : 'resident'}`,
        500,
      ),
      rulesClause: cleanClause,
      status: 'executed',
      rejectedByUid: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(memRef, {
      status: 'confirmed',
      approvedByStewardUids: [uid],
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
    batch.update(cntRef, {
      residentConfirmedCount: nextRes,
      extendedConfirmedCount: nextExt,
      updatedAt: serverTimestamp(),
    });
    batch.update(commRef, {
      residentDisplayCount: null,
      extendedDisplayCount: null,
      activationProgressPercent: nextProgress,
      updatedAt: serverTimestamp(),
    });
  } else {
    if (targetMem.status !== 'confirmed') {
      throw new Error('Only confirmed members can be appointed as stewards.');
    }
    if (stewTargetSnap && stewTargetSnap.exists()) {
      const existingStew = mapCommunityStewardDoc(
        stewTargetSnap.data() as Record<string, unknown>,
        stewTargetSnap.id,
      );
      if (existingStew.status === 'active') {
        throw new Error(`${targetMem.personDisplayName} is already an active steward.`);
      }
      throw new Error(`${targetMem.personDisplayName} previously served as a steward on this community.`);
    }
    const cleanRole: 'steward' | 'elder_advisor' | 'field_agent' =
      input.role === 'field_agent'
        ? 'field_agent'
        : input.role === 'elder_advisor'
          ? 'elder_advisor'
          : 'steward';
    const cleanGroup: CommunityStewardGroup = normalizeStewardGroup(input.stewardGroup);
    const nowIso = new Date().toISOString();
    const roleText =
      cleanRole === 'field_agent'
        ? 'approved field agent'
        : cleanRole === 'elder_advisor'
          ? 'elder advisor'
          : 'steward';

    batch.set(actRef, {
      id: actionId,
      numericId: toNumericId(actionId),
      communityId: cleanCid,
      actionType: 'appoint_steward',
      initiatorStewardUid: uid,
      approverStewardUids: [uid],
      targetCollection: 'stewards',
      targetId: cleanTargetUid,
      summary: clamp(
        `Appointed ${targetMem.personDisplayName} as ${roleText} (${cleanGroup})`,
        500,
      ),
      rulesClause: cleanClause,
      status: 'executed',
      rejectedByUid: '',
      proposedData: {
        role: cleanRole,
        stewardGroup: cleanGroup,
        targetName: targetMem.personDisplayName,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(stewTargetRef, {
      id: cleanTargetUid,
      numericId: toNumericId(`${cleanCid}_stew_${cleanTargetUid}`),
      communityId: cleanCid,
      personUid: cleanTargetUid,
      personDisplayName: targetMem.personDisplayName,
      role: cleanRole,
      stewardGroup: cleanGroup,
      status: 'active',
      appointedByUid: uid,
      coApprovedByUid: '',
      stewardActionId: actionId,
      appointedAtIso: nowIso,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (cleanRole !== 'field_agent') {
      batch.update(commRef, {
        stewardCount: comm.stewardCount + 1,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, actRef.path);
  }

  if (input.actionType === 'confirm_member') {
    void recordJoinRequestApprovedMetricFs();
  } else {
    void recordStewardAppointedMetricFs();
  }

  return { actionId };
}

export async function proposeStewardActionFs(
  uid: string,
  communityId: string,
  input: {
    actionType:
      | 'confirm_member'
      | 'remove_member'
      | 'appoint_steward'
      | 'remove_steward'
      | 'handover_steward'
      | 'approve_opportunity'
      | 'publish_leader'
      | 'update_rules'
      | 'activate_community'
      | 'approve_verification'
      | 'moderate_notice'
      | 'resolve_dispute'
      | 'cross_community_share';
    targetCollection:
      | 'memberships'
      | 'stewards'
      | 'communities'
      | 'verifications'
      | 'notices'
      | 'disputes'
      | 'resources';
    targetId: string;
    summary: string;
    rulesClause?: string;
    proposedData?: CommunityStewardActionProposedData;
  },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTargetId = clamp(input.targetId, 128);
  const cleanSummary = clamp(input.summary, 500);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetId) || !cleanSummary) {
    throw new Error('Action details are incomplete.');
  }

  if (input.actionType === 'appoint_steward') {
    const stewSnap = await getDoc(doc(db, 'communities', cleanCid, 'stewards', cleanTargetId)).catch(() => null);
    if (stewSnap && stewSnap.exists()) {
      const existing = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
      if (existing.status === 'active') {
        throw new Error('This member is already an active steward.');
      }
      throw new Error('This member already has a past steward record for this community.');
    }
  }
  if (input.actionType === 'remove_member') {
    const stewSnap = await getDoc(doc(db, 'communities', cleanCid, 'stewards', cleanTargetId)).catch(() => null);
    if (stewSnap && stewSnap.exists() && (stewSnap.data() as { status?: string }).status === 'active') {
      throw new Error('Remove their steward role first before removing them from the community.');
    }
  }

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);

  const payload: Record<string, unknown> = {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: input.actionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: input.targetCollection,
    targetId: cleanTargetId,
    summary: cleanSummary,
    rulesClause: clamp(input.rulesClause, 200) || 'Community governance rule',
    status: 'proposed',
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.proposedData) {
    const sanitized: CommunityStewardActionProposedData = {};
    if (typeof input.proposedData.rulesText === 'string') {
      sanitized.rulesText = clamp(input.proposedData.rulesText, 5000);
    }
    if (typeof input.proposedData.description === 'string') {
      sanitized.description = clamp(input.proposedData.description, 1500);
    }
    if (
      input.proposedData.role === 'steward' ||
      input.proposedData.role === 'elder_advisor' ||
      input.proposedData.role === 'field_agent'
    ) {
      sanitized.role = input.proposedData.role;
    }
    if (typeof input.proposedData.roleTitle === 'string') {
      sanitized.roleTitle = clamp(input.proposedData.roleTitle, 60);
    }
    if (input.proposedData.stewardGroup) {
      sanitized.stewardGroup = normalizeStewardGroup(input.proposedData.stewardGroup);
    }
    if (typeof input.proposedData.targetName === 'string') {
      sanitized.targetName = clamp(input.proposedData.targetName, 120);
    }
    if (typeof input.proposedData.reason === 'string') {
      sanitized.reason = clamp(input.proposedData.reason, 500);
    }
    if (typeof input.proposedData.evidenceNote === 'string') {
      sanitized.evidenceNote = clamp(input.proposedData.evidenceNote, 800);
    }
    if (
      input.proposedData.moderationState === 'pending' ||
      input.proposedData.moderationState === 'approved' ||
      input.proposedData.moderationState === 'flagged' ||
      input.proposedData.moderationState === 'removed'
    ) {
      sanitized.moderationState = input.proposedData.moderationState;
    }
    if (typeof input.proposedData.moderationNote === 'string') {
      sanitized.moderationNote = clamp(input.proposedData.moderationNote, 500);
    }
    if (input.proposedData.publicProfileSettings) {
      sanitized.publicProfileSettings = normalizePublicVisibilitySettings(
        input.proposedData.publicProfileSettings,
      );
    }
    if (
      input.proposedData.disputeStatus === 'contested' ||
      input.proposedData.disputeStatus === 'resolved' ||
      input.proposedData.disputeStatus === 'dismissed'
    ) {
      sanitized.disputeStatus = input.proposedData.disputeStatus;
    }
    if (
      input.proposedData.disputeOutcome === 'remains_contested' ||
      input.proposedData.disputeOutcome === 'dual_accounts_published' ||
      input.proposedData.disputeOutcome === 'record_amended' ||
      input.proposedData.disputeOutcome === 'dismissed'
    ) {
      sanitized.disputeOutcome = input.proposedData.disputeOutcome;
    }
    if (typeof input.proposedData.stewardDecision === 'string') {
      sanitized.stewardDecision = clamp(input.proposedData.stewardDecision, 1500);
    }
    if (Object.keys(sanitized).length > 0) {
      payload.proposedData = sanitized;
    }
  }

  try {
    await setDoc(actRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, actRef.path);
  }
  return { actionId };
}

export async function rejectStewardActionFs(
  uid: string,
  communityId: string,
  actionId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanAid = clamp(actionId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanAid)) {
    throw new Error('Invalid steward action reference.');
  }

  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', cleanAid);
  const actSnap = await getDoc(actRef).catch((err) => handleFirestoreError(err, OperationType.GET, actRef.path));
  if (!actSnap.exists()) throw new Error('Proposal not found.');
  const action = mapStewardActionDoc(actSnap.data() as Record<string, unknown>, actSnap.id);
  if (action.status !== 'proposed') {
    throw new Error('Only pending proposals can be rejected.');
  }
  if (action.initiatorStewardUid === uid) {
    throw new Error('You proposed this item. Another steward must review it.');
  }

  try {
    await updateDoc(actRef, {
      status: 'rejected',
      rejectedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, actRef.path);
  }
}

export async function approveAndExecuteStewardActionFs(
  uid: string,
  communityId: string,
  actionId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanAid = clamp(actionId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanAid)) {
    throw new Error('Invalid steward action reference.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', cleanAid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');

  const [commSnap, actSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(actRef).catch((err) => handleFirestoreError(err, OperationType.GET, actRef.path)),
  ]);

  if (!commSnap.exists()) throw new Error('Community not found.');
  if (!actSnap.exists()) throw new Error('Proposal not found.');

  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const action = mapStewardActionDoc(actSnap.data() as Record<string, unknown>, actSnap.id);

  if (action.status === 'executed') return;
  if (action.status === 'rejected') {
    throw new Error('This proposal was already rejected.');
  }

  let approvers = [...action.approverStewardUids];
  if (action.status === 'proposed') {
    if (approvers.includes(uid)) {
      throw new Error('A second steward must agree to this action.');
    }
    approvers = [...approvers, uid];
    try {
      await updateDoc(actRef, {
        approverStewardUids: approvers,
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, actRef.path);
    }
  } else if (action.status === 'approved') {
    if (approvers.length < 2 || !approvers.includes(uid)) {
      throw new Error('Only an approving steward can finalize this agreed action.');
    }
  }

  const pubRef = doc(db, 'communityPublicProfiles', cleanCid);
  const [pubSnap, stewsSnap, heritSnap] = await Promise.all([
    getDoc(pubRef).catch(() => null),
    getDocs(query(collection(db, 'communities', cleanCid, 'stewards'), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'communities', cleanCid, 'heritageLinks'), limit(40))).catch(() => null),
  ]);
  let effectiveComm: Release2Community = { ...comm };
  let effectiveStewards: CommunitySteward[] = stewsSnap
    ? stewsSnap.docs.map((d) => mapCommunityStewardDoc(d.data() as Record<string, unknown>, d.id))
    : [];
  const effectiveLinks: CommunityHeritageLink[] = heritSnap
    ? heritSnap.docs.map((d) => mapCommunityHeritageLinkDoc(d.data() as Record<string, unknown>, d.id))
    : [];
  let shouldSyncPublicProfile = Boolean(pubSnap && pubSnap.exists());

  let metricConfirmApproved = false;
  let metricAutoActivated = false;
  let metricRemovedListedDir = false;
  let metricStewardAppointed = false;
  let metricCommunityActivated = false;
  let metricDisputeClosed = false;

  const batch = writeBatch(db);
  batch.update(actRef, {
    status: 'executed',
    updatedAt: serverTimestamp(),
  });

  if (action.actionType === 'confirm_member') {
    const memRef = doc(db, 'communities', cleanCid, 'memberships', action.targetId);
    const [memSnap, cntSnap] = await Promise.all([
      getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
      getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    ]);
    if (!memSnap.exists() || !cntSnap.exists()) {
      throw new Error('Member request or community counters could not be loaded.');
    }
    const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
    if (mem.status !== 'pending' || !mem.consentGranted) {
      throw new Error('This request is no longer pending.');
    }
    const cntData = cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number };
    const nextRes =
      (typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0) +
      (mem.memberType === 'resident' ? 1 : 0);
    const nextExt =
      (typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0) +
      (mem.memberType === 'extended' ? 1 : 0);
    const nextTotal = nextRes + nextExt;
    const nextProgress = computeActivationProgressPercent(
      nextRes,
      nextExt,
      comm.minGroupSize,
      comm.activationThreshold,
    );
    // Only platform administrators can activate a community.
    const shouldAutoActivate = false;
    metricConfirmApproved = true;
    metricAutoActivated = false;

    batch.update(memRef, {
      status: 'confirmed',
      approvedByStewardUids: approvers,
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
    batch.update(cntRef, {
      residentConfirmedCount: nextRes,
      extendedConfirmedCount: nextExt,
      updatedAt: serverTimestamp(),
    });

    if (shouldAutoActivate) {
      const counts = computeDisplayCountsForCommunity(
        { status: 'active', minGroupSize: comm.minGroupSize },
        nextRes,
        nextExt,
      );
      effectiveComm = {
        ...effectiveComm,
        status: 'active',
        residentDisplayCount: counts.residentDisplayCount,
        extendedDisplayCount: counts.extendedDisplayCount,
        activationProgressPercent: nextProgress,
        lastGovernanceActionId: cleanAid,
      };
      batch.update(commRef, {
        status: 'active',
        residentDisplayCount: counts.residentDisplayCount,
        extendedDisplayCount: counts.extendedDisplayCount,
        activationProgressPercent: nextProgress,
        lastGovernanceActionId: cleanAid,
        updatedAt: serverTimestamp(),
      });
      batch.update(discRef, {
        name: comm.name,
        region: comm.region,
        district: comm.district,
        village: comm.village,
        status: 'active',
        searchTerms: buildCommunitySearchTerms({
          name: comm.name,
          country: comm.country,
          region: comm.region,
          district: comm.district,
          village: comm.village,
        }),
        creatorUid: deleteField(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const counts = computeDisplayCountsForCommunity(comm, nextRes, nextExt);
      effectiveComm = {
        ...effectiveComm,
        residentDisplayCount: counts.residentDisplayCount,
        extendedDisplayCount: counts.extendedDisplayCount,
        activationProgressPercent: nextProgress,
      };
      batch.update(commRef, {
        residentDisplayCount: counts.residentDisplayCount,
        extendedDisplayCount: counts.extendedDisplayCount,
        activationProgressPercent: nextProgress,
        updatedAt: serverTimestamp(),
      });
    }
  } else if (action.actionType === 'remove_member') {
    const targetStewSnap = await getDoc(doc(db, 'communities', cleanCid, 'stewards', action.targetId)).catch(
      () => null,
    );
    if (targetStewSnap && targetStewSnap.exists() && (targetStewSnap.data() as { status?: string }).status === 'active') {
      throw new Error('Remove their steward role first before removing them as a member.');
    }
    const memRef = doc(db, 'communities', cleanCid, 'memberships', action.targetId);
    const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', action.targetId);
    const [memSnap, cntSnap, dirSnap] = await Promise.all([
      getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
      getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
      getDoc(dirRef).catch(() => null),
    ]);
    if (!memSnap.exists() || !cntSnap.exists()) {
      throw new Error('Member record could not be loaded.');
    }
    const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
    if (mem.status !== 'confirmed') {
      throw new Error('Member is no longer confirmed.');
    }
    const cntData = cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number };
    const nextRes = Math.max(
      0,
      (typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0) -
        (mem.memberType === 'resident' ? 1 : 0),
    );
    const nextExt = Math.max(
      0,
      (typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0) -
        (mem.memberType === 'extended' ? 1 : 0),
    );

    if (dirSnap && dirSnap.exists() && (dirSnap.data() as { listed?: boolean }).listed === true) {
      metricRemovedListedDir = true;
      batch.update(dirRef, {
        listed: false,
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(memRef, {
      status: 'left',
      consentGranted: false,
      revokedAtIso: new Date().toISOString(),
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
    batch.update(cntRef, {
      residentConfirmedCount: nextRes,
      extendedConfirmedCount: nextExt,
      updatedAt: serverTimestamp(),
    });
    const counts = computeDisplayCountsForCommunity(comm, nextRes, nextExt);
    const nextProgress = computeActivationProgressPercent(
      nextRes,
      nextExt,
      comm.minGroupSize,
      comm.activationThreshold,
    );
    effectiveComm = {
      ...effectiveComm,
      residentDisplayCount: counts.residentDisplayCount,
      extendedDisplayCount: counts.extendedDisplayCount,
      activationProgressPercent: nextProgress,
    };
    batch.update(commRef, {
      residentDisplayCount: counts.residentDisplayCount,
      extendedDisplayCount: counts.extendedDisplayCount,
      activationProgressPercent: nextProgress,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'appoint_steward') {
    const memRef = doc(db, 'communities', cleanCid, 'memberships', action.targetId);
    const stewRef = doc(db, 'communities', cleanCid, 'stewards', action.targetId);
    const [memSnap, stewSnap] = await Promise.all([
      getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
      getDoc(stewRef).catch(() => null),
    ]);
    if (!memSnap.exists()) throw new Error('Confirmed member not found.');
    const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
    if (mem.status !== 'confirmed') throw new Error('Only confirmed members can become stewards.');
    if (stewSnap && stewSnap.exists()) {
      throw new Error('This member already has a steward record for this community.');
    }

    const cleanRole: 'steward' | 'elder_advisor' | 'field_agent' =
      action.proposedData?.role === 'field_agent'
        ? 'field_agent'
        : action.proposedData?.role === 'elder_advisor'
          ? 'elder_advisor'
          : 'steward';
    const cleanGroup = normalizeStewardGroup(action.proposedData?.stewardGroup);
    const coAppr = approvers.find((u) => u !== uid) || '';

    metricStewardAppointed = true;
    batch.set(stewRef, {
      id: action.targetId,
      numericId: toNumericId(`${cleanCid}_stew_${action.targetId}`),
      communityId: cleanCid,
      personUid: action.targetId,
      personDisplayName: mem.personDisplayName,
      role: cleanRole,
      stewardGroup: cleanGroup,
      status: 'active',
      appointedByUid: uid,
      coApprovedByUid: coAppr,
      stewardActionId: cleanAid,
      appointedAtIso: new Date().toISOString(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (cleanRole !== 'field_agent') {
      batch.update(commRef, {
        stewardCount: comm.stewardCount + 1,
        updatedAt: serverTimestamp(),
      });
    }
  } else if (action.actionType === 'remove_steward') {
    const stewRef = doc(db, 'communities', cleanCid, 'stewards', action.targetId);
    const stewSnap = await getDoc(stewRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, stewRef.path),
    );
    if (!stewSnap.exists()) {
      throw new Error('Target is not an active steward or field agent.');
    }
    const targetStew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
    if (targetStew.status !== 'active') {
      throw new Error('Target is not currently active in this role.');
    }
    if (targetStew.role !== 'field_agent' && comm.stewardCount < 3) {
      throw new Error('At least 3 stewards are needed before two stewards can remove a steward.');
    }
    effectiveStewards = effectiveStewards.map((s) =>
      s.id === action.targetId ? { ...s, status: 'removed' } : s,
    );
    batch.update(stewRef, {
      status: 'removed',
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
    if (targetStew.role !== 'field_agent') {
      const nextCount = Math.max(1, comm.stewardCount - 1);
      batch.update(commRef, {
        stewardCount: nextCount,
        hasVettedSteward: nextCount >= 1,
        updatedAt: serverTimestamp(),
      });
    }
  } else if (action.actionType === 'handover_steward') {
    if (comm.stewardCount < 2) {
      throw new Error('At least two stewards are needed before handing over stewardship.');
    }
    const stewRef = doc(db, 'communities', cleanCid, 'stewards', action.targetId);
    const stewSnap = await getDoc(stewRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, stewRef.path),
    );
    if (!stewSnap.exists()) {
      throw new Error('Steward record not found.');
    }
    const targetStew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
    if (targetStew.status !== 'active') {
      throw new Error('This steward is no longer active.');
    }
    effectiveStewards = effectiveStewards.map((s) =>
      s.id === action.targetId ? { ...s, status: 'stepped_down' } : s,
    );
    batch.update(stewRef, {
      status: 'stepped_down',
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
    if (targetStew.role !== 'field_agent') {
      const nextCount = Math.max(1, comm.stewardCount - 1);
      batch.update(commRef, {
        stewardCount: nextCount,
        hasVettedSteward: nextCount >= 1,
        updatedAt: serverTimestamp(),
      });
    }
  } else if (action.actionType === 'publish_leader') {
    if (comm.stewardCount < 2) {
      throw new Error('At least two stewards must agree before publishing a leader on the community page.');
    }
    const stewRef = doc(db, 'communities', cleanCid, 'stewards', action.targetId);
    const stewSnap = await getDoc(stewRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, stewRef.path),
    );
    if (!stewSnap.exists()) {
      throw new Error('Leader record not found.');
    }
    const targetStew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
    if (targetStew.status !== 'active') {
      throw new Error('Only active stewards can be published as community leaders.');
    }
    const nextRoleTitle = clamp(action.proposedData?.roleTitle ?? targetStew.roleTitle ?? '', 60);
    effectiveStewards = effectiveStewards.map((s) =>
      s.id === action.targetId ? { ...s, showNameOnProfile: true, roleTitle: nextRoleTitle } : s,
    );
    batch.update(stewRef, {
      showNameOnProfile: true,
      roleTitle: nextRoleTitle,
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'approve_opportunity') {
    if (comm.stewardCount < 2) {
      throw new Error('At least two stewards must agree before approving an opportunity.');
    }
    shouldSyncPublicProfile = false;
    const resRef = doc(db, 'communities', cleanCid, 'resources', action.targetId);
    const resSnap = await getDoc(resRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, resRef.path),
    );
    if (!resSnap.exists()) {
      throw new Error('Opportunity record not found.');
    }
    batch.update(resRef, {
      status: 'published',
      approvedByUid: uid,
      stewardActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'update_rules') {
    const draft = action.proposedData || {};
    const nextRules = clamp(draft.rulesText ?? comm.rulesText, 5000) || comm.rulesText;
    const nextDesc = clamp(draft.description ?? comm.description, 1500);
    effectiveComm = {
      ...effectiveComm,
      description: nextDesc,
      rulesText: nextRules,
      lastGovernanceActionId: cleanAid,
    };

    batch.update(commRef, {
      name: comm.name,
      description: nextDesc,
      region: comm.region,
      district: comm.district,
      village: comm.village,
      rulesText: nextRules,
      lastGovernanceActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'cross_community_share') {
    const nextVis = normalizePublicVisibilitySettings(action.proposedData?.publicProfileSettings);
    effectiveComm = {
      ...effectiveComm,
      publicProfileSettings: nextVis,
      lastGovernanceActionId: cleanAid,
    };
    shouldSyncPublicProfile = true;
    batch.update(commRef, {
      publicProfileSettings: nextVis,
      lastGovernanceActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'activate_community') {
    if (comm.status !== 'forming') throw new Error('Community is already active.');
    if (comm.stewardCount < 2) throw new Error('At least 2 stewards must be active before activation.');
    metricCommunityActivated = true;
    const cntSnap = await getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path));
    if (!cntSnap.exists()) throw new Error('Community counter summary is missing.');
    const cntData = cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number };
    const resCnt = typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0;
    const extCnt = typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0;
    if (resCnt + extCnt < comm.activationThreshold) {
      throw new Error(
        `Community needs ${comm.activationThreshold} confirmed members before activation (${resCnt + extCnt} currently).`,
      );
    }

    const displayCounts = computeDisplayCountsForCommunity(
      { status: 'active', minGroupSize: comm.minGroupSize },
      resCnt,
      extCnt,
    );
    const nextProgress = computeActivationProgressPercent(
      resCnt,
      extCnt,
      comm.minGroupSize,
      comm.activationThreshold,
    );
    effectiveComm = {
      ...effectiveComm,
      status: 'active',
      residentDisplayCount: displayCounts.residentDisplayCount,
      extendedDisplayCount: displayCounts.extendedDisplayCount,
      activationProgressPercent: nextProgress,
      lastGovernanceActionId: cleanAid,
    };

    batch.update(commRef, {
      status: 'active',
      residentDisplayCount: displayCounts.residentDisplayCount,
      extendedDisplayCount: displayCounts.extendedDisplayCount,
      activationProgressPercent: nextProgress,
      lastGovernanceActionId: cleanAid,
      updatedAt: serverTimestamp(),
    });
    batch.update(discRef, {
      name: comm.name,
      region: comm.region,
      district: comm.district,
      village: comm.village,
      status: 'active',
      searchTerms: buildCommunitySearchTerms({
        name: comm.name,
        country: comm.country,
        region: comm.region,
        district: comm.district,
        village: comm.village,
      }),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'moderate_notice') {
    shouldSyncPublicProfile = false;
    const noticeRef = doc(db, 'communities', cleanCid, 'notices', action.targetId);
    const noticeSnap = await getDoc(noticeRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, noticeRef.path),
    );
    if (!noticeSnap.exists()) {
      throw new Error('Community notice could not be found.');
    }
    const nextState: CommunityNoticeModerationState =
      action.proposedData?.moderationState === 'approved' ||
      action.proposedData?.moderationState === 'flagged' ||
      action.proposedData?.moderationState === 'removed'
        ? action.proposedData.moderationState
        : 'approved';
    const nextNote = clamp(action.proposedData?.moderationNote || action.summary, 400);
    const nextClause = clamp(
      action.rulesClause || 'Notice board moderation under community rules',
      200,
    );
    batch.update(noticeRef, {
      moderationState: nextState,
      moderatedByStewardUids: approvers,
      moderationActionId: cleanAid,
      moderationNote: nextNote,
      rulesClause: nextClause,
      updatedAt: serverTimestamp(),
    });
  } else if (action.actionType === 'approve_verification') {
    shouldSyncPublicProfile = false;
    const cleanEvidence = clamp(action.proposedData?.evidenceNote || action.summary, 800);
    if (cleanEvidence.length < 3) {
      throw new Error('An evidence note of at least 3 characters is required.');
    }
    const myStewSnap = await getDoc(doc(db, 'communities', cleanCid, 'stewards', uid)).catch(() => null);
    const verifierRole: CommunityStewardRole =
      myStewSnap && myStewSnap.exists()
        ? mapCommunityStewardDoc(myStewSnap.data() as Record<string, unknown>, myStewSnap.id).role
        : 'steward';
    const verifiedAtIso = new Date().toISOString();

    if (action.targetCollection === 'memberships') {
      const memRef = doc(db, 'communities', cleanCid, 'memberships', action.targetId);
      const memSnap = await getDoc(memRef).catch((err) =>
        handleFirestoreError(err, OperationType.GET, memRef.path),
      );
      if (!memSnap.exists()) throw new Error('Member record not found.');
      batch.update(memRef, {
        verificationTier: 'verified',
        verificationEvidenceNote: cleanEvidence,
        verifiedByUid: uid,
        verifiedByRole: verifierRole,
        verifiedAtIso,
        stewardActionId: cleanAid,
        updatedAt: serverTimestamp(),
      });
    } else {
      const verifRef = doc(db, 'communities', cleanCid, 'verifications', action.targetId);
      const verifSnap = await getDoc(verifRef).catch((err) =>
        handleFirestoreError(err, OperationType.GET, verifRef.path),
      );
      if (!verifSnap.exists()) throw new Error('Record change item not found.');
      batch.update(verifRef, {
        tier: 'verified',
        evidenceNote: cleanEvidence,
        verifiedByUid: uid,
        verifiedByRole: verifierRole,
        verifiedAtIso,
        stewardActionId: cleanAid,
        updatedAt: serverTimestamp(),
      });
    }
  } else if (action.actionType === 'resolve_dispute') {
    shouldSyncPublicProfile = false;
    const disputeRef = doc(db, 'communities', cleanCid, 'disputes', action.targetId);
    const disputeSnap = await getDoc(disputeRef).catch((err) =>
      handleFirestoreError(err, OperationType.GET, disputeRef.path),
    );
    if (!disputeSnap.exists()) {
      throw new Error('This dispute record could not be found.');
    }
    const dispute = mapCommunityDisputeDoc(disputeSnap.data() as Record<string, unknown>, disputeSnap.id);
    metricDisputeClosed = dispute.outcome === 'pending';
    if (dispute.auditTrail.length >= 25) {
      throw new Error('Dispute audit log reached its maximum length.');
    }
    const outcome: CommunityDisputeOutcome =
      action.proposedData?.disputeOutcome === 'remains_contested' ||
      action.proposedData?.disputeOutcome === 'dual_accounts_published' ||
      action.proposedData?.disputeOutcome === 'record_amended' ||
      action.proposedData?.disputeOutcome === 'dismissed'
        ? action.proposedData.disputeOutcome
        : 'remains_contested';
    const nextStatus: CommunityDisputeStatus =
      outcome === 'remains_contested' || outcome === 'dual_accounts_published'
        ? 'contested'
        : outcome === 'record_amended'
          ? 'resolved'
          : 'dismissed';
    const cleanDecision = clamp(action.proposedData?.stewardDecision || action.summary, 1500);
    if (cleanDecision.length < 3) {
      throw new Error('A steward decision note is required.');
    }
    const outcomeText =
      outcome === 'dual_accounts_published'
        ? 'Both accounts published side by side (contested)'
        : outcome === 'remains_contested'
          ? 'Marked contested with alternative accounts preserved'
          : outcome === 'record_amended'
            ? 'Record amended under community rules'
            : 'Dismissed under community rules';
    const auditEntry: CommunityDisputeAuditEntry = {
      id: generateSafeId('aud'),
      actorUid: uid,
      action: 'steward_decision_recorded',
      note: clamp(
        `Two-steward decision (${outcomeText}, Rule: ${action.rulesClause || 'Published rules'}): ${cleanDecision}`,
        500,
      ),
      recordedAtIso: new Date().toISOString(),
    };

    batch.update(disputeRef, {
      status: nextStatus,
      stewardDecision: cleanDecision,
      outcome,
      stewardActionId: cleanAid,
      stewardApproverUids: approvers,
      auditTrail: [...dispute.auditTrail, auditEntry],
      updatedAt: serverTimestamp(),
    });
  }

  if (shouldSyncPublicProfile) {
    batch.set(
      pubRef,
      buildCommunityPublicProfilePayload(
        effectiveComm,
        effectiveStewards,
        effectiveLinks,
        cleanAid,
      ),
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, actRef.path);
  }

  if (metricConfirmApproved) {
    void recordJoinRequestApprovedMetricFs();
  }
  if (metricAutoActivated || metricCommunityActivated) {
    void recordCommunityActivatedMetricFs();
  }
  if (metricRemovedListedDir) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
  if (metricStewardAppointed) {
    void recordStewardAppointedMetricFs();
  }
  if (action.actionType === 'approve_opportunity') {
    const resSnap = await getDoc(doc(db, 'communities', cleanCid, 'resources', action.targetId)).catch(
      () => null,
    );
    if (resSnap && resSnap.exists()) {
      const updatedRes = mapCommunityResourceDoc(resSnap.data() as Record<string, unknown>, resSnap.id);
      if (updatedRes.resourceKind === 'opportunity' && updatedRes.status === 'published') {
        await syncPublicOpportunityProjectionFs(uid, cleanCid, updatedRes).catch(() => undefined);
      }
    }
  }
  if (metricDisputeClosed) {
    void recordDisputeClosedMetricFs();
  }
}

async function computeMyVouchSignalFs(uid: string): Promise<CommunityVouchSignal> {
  const userSnap = await getUserDocFresh(uid).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `users/${uid}`),
  );
  let createdAtMs: number | null = null;
  if (userSnap.exists()) {
    const rawCreated = (userSnap.data() as Record<string, unknown>).createdAt;
    if (rawCreated && typeof (rawCreated as { toDate?: () => Date }).toDate === 'function') {
      createdAtMs = (rawCreated as { toDate: () => Date }).toDate().getTime();
    } else if (
      rawCreated &&
      typeof rawCreated === 'object' &&
      'seconds' in rawCreated &&
      typeof (rawCreated as { seconds?: unknown }).seconds === 'number'
    ) {
      createdAtMs = ((rawCreated as { seconds: number }).seconds || 0) * 1000;
    } else if (typeof rawCreated === 'string' && rawCreated) {
      const parsed = Date.parse(rawCreated);
      if (Number.isFinite(parsed)) createdAtMs = parsed;
    }
  }

  const nowMs = Date.now();
  const ageMs = createdAtMs !== null ? Math.max(0, nowMs - createdAtMs) : 0;
  const accountAgeDays = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  const isNewAccount = createdAtMs !== null && ageMs < 14 * 24 * 60 * 60 * 1000;

  return {
    uid,
    vouchedAtIso: new Date(nowMs).toISOString(),
    isNewAccount,
    accountAgeDays,
  };
}

export async function vouchForPendingMemberFs(
  uid: string,
  communityId: string,
  memberUid: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanMemberUid = clamp(memberUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanMemberUid)) {
    throw new Error('Invalid community or member identifier.');
  }
  if (cleanMemberUid === uid) {
    throw new Error('You cannot vouch for your own membership.');
  }

  const vouchSignal = await computeMyVouchSignalFs(uid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanMemberUid);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(memRef);
      if (!snap.exists()) {
        throw new Error('Membership record could not be found.');
      }
      const mem = mapCommunityMembershipDoc(snap.data() as Record<string, unknown>, snap.id);
      if (mem.status !== 'pending' && mem.status !== 'confirmed') {
        throw new Error('Only pending or confirmed members can be vouched for.');
      }
      if (mem.vouchers.includes(uid)) {
        throw new Error('You have already vouched for this member.');
      }
      const nextVouchers = [...mem.vouchers, uid];
      const nextSignals = [...mem.vouchSignals, vouchSignal];
      const nextTier: CommunityVerificationTier =
        mem.verificationTier === 'verified'
          ? 'verified'
          : nextVouchers.length >= 2
            ? 'community-confirmed'
            : 'self-reported';

      tx.update(memRef, {
        vouchers: nextVouchers,
        vouchSignals: nextSignals,
        verificationTier: nextTier,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, memRef.path);
  }
}

export const vouchForMemberFs = vouchForPendingMemberFs;

export async function submitCommunityVerificationFs(
  uid: string,
  communityId: string,
  input: {
    recordType: CommunityVerificationRecordType;
    evidenceNote: string;
    recordId?: string;
    subjectUid?: string;
  },
): Promise<{ verificationId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNote = clamp(input.evidenceNote, 800);
  if (!isValidSafeDocId(cleanCid) || !cleanNote) {
    throw new Error('Enter details for this record change.');
  }

  const verificationId = generateSafeId('verif');
  const verifRef = doc(db, 'communities', cleanCid, 'verifications', verificationId);
  try {
    await setDoc(verifRef, {
      id: verificationId,
      numericId: toNumericId(verificationId),
      communityId: cleanCid,
      recordType: input.recordType,
      recordId: clamp(input.recordId, 128) || verificationId,
      subjectUid: input.subjectUid === '' ? '' : uid,
      tier: 'self-reported',
      confirmedByUids: [] as string[],
      vouchSignals: [] as CommunityVouchSignal[],
      stewardActionId: '',
      evidenceNote: cleanNote,
      verifiedByUid: '',
      verifiedByRole: '',
      verifiedAtIso: '',
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, verifRef.path);
  }
  return { verificationId };
}

export async function communityConfirmVerificationFs(
  uid: string,
  communityId: string,
  verificationId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanVid = clamp(verificationId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanVid)) {
    throw new Error('Invalid verification identifier.');
  }

  const vouchSignal = await computeMyVouchSignalFs(uid);
  const verifRef = doc(db, 'communities', cleanCid, 'verifications', cleanVid);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(verifRef);
      if (!snap.exists()) {
        throw new Error('Community record could not be found.');
      }
      const verif = mapVerificationDoc(snap.data() as Record<string, unknown>, snap.id);
      if (verif.createdByUid === uid || verif.subjectUid === uid) {
        throw new Error('You cannot vouch for your own record.');
      }
      if (verif.tier === 'verified') {
        throw new Error('This record is already verified with an evidence note.');
      }
      if (verif.confirmedByUids.includes(uid)) {
        throw new Error('You have already vouched for this record.');
      }
      const nextConfirmed = [...verif.confirmedByUids, uid];
      const nextSignals = [...verif.vouchSignals, vouchSignal];
      const nextTier: CommunityVerificationTier =
        nextConfirmed.length >= 2 ? 'community-confirmed' : 'self-reported';

      const linkRef =
        verif.recordType === 'place_heritage' && verif.recordId && isValidSafeDocId(verif.recordId)
          ? doc(db, 'communities', cleanCid, 'heritageLinks', verif.recordId)
          : null;
      const linkSnap = linkRef ? await tx.get(linkRef).catch(() => null) : null;

      tx.update(verifRef, {
        confirmedByUids: nextConfirmed,
        vouchSignals: nextSignals,
        tier: nextTier,
        updatedAt: serverTimestamp(),
      });
      if (linkRef && linkSnap && linkSnap.exists()) {
        tx.update(linkRef, {
          tier: nextTier,
          verificationId: cleanVid,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, verifRef.path);
  }
}

export async function verifyWithEvidenceNoteFs(
  uid: string,
  communityId: string,
  input: {
    targetCollection: 'memberships' | 'verifications';
    targetId: string;
    evidenceNote: string;
  },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTargetId = clamp(input.targetId, 128);
  const cleanNote = clamp(input.evidenceNote, 800);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetId)) {
    throw new Error('Invalid community or record identifier.');
  }
  if (cleanNote.length < 3) {
    throw new Error('Enter an evidence note (at least 3 characters) explaining how this was verified.');
  }

  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const targetRef =
    input.targetCollection === 'memberships'
      ? doc(db, 'communities', cleanCid, 'memberships', cleanTargetId)
      : doc(db, 'communities', cleanCid, 'verifications', cleanTargetId);

  const [stewSnap, targetSnap] = await Promise.all([
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
    getDoc(targetRef).catch((err) => handleFirestoreError(err, OperationType.GET, targetRef.path)),
  ]);

  if (!stewSnap.exists()) {
    throw new Error('Only active stewards or approved field agents can verify records.');
  }
  const verifier = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (verifier.status !== 'active') {
    throw new Error('Only active stewards or approved field agents can verify records.');
  }
  if (!targetSnap.exists()) {
    throw new Error('The record to verify could not be found.');
  }

  let targetLabel = 'community record';
  let linkedHeritageId: string | null = null;
  if (input.targetCollection === 'memberships') {
    const mem = mapCommunityMembershipDoc(targetSnap.data() as Record<string, unknown>, targetSnap.id);
    if (mem.personUid === uid) {
      throw new Error('You cannot verify your own membership. Ask another steward or field agent.');
    }
    if (mem.status !== 'pending' && mem.status !== 'confirmed') {
      throw new Error('Only pending or confirmed memberships can be verified.');
    }
    targetLabel = mem.personDisplayName || 'member';
  } else {
    const verif = mapVerificationDoc(targetSnap.data() as Record<string, unknown>, targetSnap.id);
    if (verif.createdByUid === uid || verif.subjectUid === uid) {
      throw new Error('You cannot verify your own record. Ask another steward or field agent.');
    }
    targetLabel = verif.recordType.replace(/_/g, ' ');
    if (verif.recordType === 'place_heritage' && verif.recordId && isValidSafeDocId(verif.recordId)) {
      linkedHeritageId = verif.recordId;
    }
  }

  const heritageLinkSnap = linkedHeritageId
    ? await getDoc(doc(db, 'communities', cleanCid, 'heritageLinks', linkedHeritageId)).catch(() => null)
    : null;

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const nowIso = new Date().toISOString();
  const roleLabel = verifier.role === 'field_agent' ? 'approved field agent' : 'steward';

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'approve_verification',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: input.targetCollection,
    targetId: cleanTargetId,
    summary: clamp(`Verified ${targetLabel} (${roleLabel}): ${cleanNote}`, 500),
    rulesClause:
      verifier.role === 'field_agent'
        ? 'Approved field agent verification with evidence note'
        : 'Steward verification with evidence note',
    status: 'executed',
    rejectedByUid: '',
    proposedData: {
      targetName: clamp(targetLabel, 120),
      evidenceNote: cleanNote,
      role:
        verifier.role === 'field_agent'
          ? 'field_agent'
          : verifier.role === 'elder_advisor'
            ? 'elder_advisor'
            : 'steward',
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (input.targetCollection === 'memberships') {
    batch.update(targetRef, {
      verificationTier: 'verified',
      verificationEvidenceNote: cleanNote,
      verifiedByUid: uid,
      verifiedByRole: verifier.role,
      verifiedAtIso: nowIso,
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(targetRef, {
      tier: 'verified',
      evidenceNote: cleanNote,
      verifiedByUid: uid,
      verifiedByRole: verifier.role,
      verifiedAtIso: nowIso,
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
    if (linkedHeritageId && heritageLinkSnap && heritageLinkSnap.exists()) {
      batch.update(doc(db, 'communities', cleanCid, 'heritageLinks', linkedHeritageId), {
        tier: 'verified',
        verificationId: cleanTargetId,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, targetRef.path);
  }
  if (linkedHeritageId && verifier.role !== 'field_agent') {
    await refreshPublicProfileProjectionBestEffortFs(cleanCid);
  }
  return { actionId };
}

// ============================================================================
// Release 2: Admin Activation Threshold Governance, Directory & Notice Board
// ============================================================================

export async function adminListCommunitiesFs(): Promise<
  Array<{ community: Release2Community; counters: CommunityCounterLedger | null }>
> {
  requireVerifiedCurrentUser();
  let commDocs: Release2Community[] = [];
  try {
    const snap = await getDocs(query(collection(db, 'communities'), limit(200)));
    commDocs = snap.docs
      .map((d) => mapRelease2CommunityDoc(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communities');
  }

  return Promise.all(
    commDocs.map(async (community) => {
      const cntSnap = await getDoc(
        doc(db, 'communities', community.id, 'stewardCounters', 'summary'),
      ).catch(() => null);
      const counters: CommunityCounterLedger | null =
        cntSnap && cntSnap.exists()
          ? {
              id: 'summary',
              communityId: community.id,
              residentConfirmedCount:
                typeof (cntSnap.data() as { residentConfirmedCount?: unknown }).residentConfirmedCount ===
                'number'
                  ? (cntSnap.data() as { residentConfirmedCount: number }).residentConfirmedCount
                  : 0,
              extendedConfirmedCount:
                typeof (cntSnap.data() as { extendedConfirmedCount?: unknown }).extendedConfirmedCount ===
                'number'
                  ? (cntSnap.data() as { extendedConfirmedCount: number }).extendedConfirmedCount
                  : 0,
              updatedAt: tsToIso((cntSnap.data() as { updatedAt?: unknown }).updatedAt),
            }
          : null;
      return { community, counters };
    }),
  );
}

export async function adminUpdateCommunityThresholdFs(
  communityId: string,
  nextThresholdInput: number,
  reason: string,
): Promise<Release2Community> {
  const adminUser = requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanReason = clamp(reason, 400);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  if (cleanReason.length < 3) {
    throw new Error('Enter a clear operational reason (at least 3 characters) for the audit log.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const discRef = doc(db, 'communityDiscoveries', cleanCid);

  const [commSnap, cntSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
  ]);

  if (!commSnap.exists()) {
    throw new Error('Community could not be found.');
  }
  if (!cntSnap.exists()) {
    throw new Error('Community counter ledger could not be loaded.');
  }

  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  if (!Number.isFinite(nextThresholdInput)) {
    throw new Error('Enter a valid whole number for the activation threshold.');
  }
  const nextThreshold = Math.round(nextThresholdInput);
  if (nextThreshold < comm.minGroupSize || nextThreshold > 10000) {
    throw new Error(
      `Activation threshold must stay between ${comm.minGroupSize} (minimum group size) and 10,000.`,
    );
  }

  const cntData = cntSnap.data() as {
    residentConfirmedCount?: number;
    extendedConfirmedCount?: number;
  };
  const resCnt = typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0;
  const extCnt = typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0;
  const totalConfirmed = resCnt + extCnt;

  const shouldActivate =
    comm.status === 'forming' &&
    comm.stewardCount >= 2 &&
    totalConfirmed >= nextThreshold;
  const nextStatus: Release2CommunityStatus = shouldActivate ? 'active' : comm.status;
  const nextProgress = computeActivationProgressPercent(
    resCnt,
    extCnt,
    comm.minGroupSize,
    nextThreshold,
  );
  const nextDisplay = computeDisplayCountsForCommunity(
    { status: nextStatus, minGroupSize: comm.minGroupSize },
    resCnt,
    extCnt,
  );

  const logId = generateSafeId('log');
  const batch = writeBatch(db);
  batch.update(commRef, {
    activationThreshold: nextThreshold,
    activationProgressPercent: nextProgress,
    status: nextStatus,
    residentDisplayCount: nextDisplay.residentDisplayCount,
    extendedDisplayCount: nextDisplay.extendedDisplayCount,
    updatedAt: serverTimestamp(),
  });
  if (shouldActivate) {
    batch.update(discRef, {
      name: comm.name,
      region: comm.region,
      district: comm.district,
      village: comm.village,
      status: 'active',
      searchTerms: buildCommunitySearchTerms({
        name: comm.name,
        country: comm.country,
        region: comm.region,
        district: comm.district,
        village: comm.village,
      }),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'adminLogs', logId), {
    id: logId,
    numericId: toNumericId(logId),
    adminUid: adminUser.uid,
    adminNumericId: toNumericId(adminUser.uid),
    adminEmail: clamp((adminUser.email || '').toLowerCase(), 254),
    action: 'ADMIN_UPDATE_COMMUNITY_THRESHOLD',
    targetUid: cleanCid,
    targetNumericId: comm.numericId,
    targetAccountCode: `COM-${10000 + (comm.numericId % 90000)}`,
    reason: clamp(
      `${comm.name}: threshold ${comm.activationThreshold} -> ${nextThreshold}. ${cleanReason}`,
      400,
    ),
    result: 'SUCCESS',
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, commRef.path);
  }

  if (shouldActivate) {
    void recordCommunityActivatedMetricFs();
  }

  return {
    ...comm,
    activationThreshold: nextThreshold,
    activationProgressPercent: nextProgress,
    status: nextStatus,
    residentDisplayCount: nextDisplay.residentDisplayCount,
    extendedDisplayCount: nextDisplay.extendedDisplayCount,
    updatedAt: new Date().toISOString(),
  };
}

export async function saveMyCommunityDirectoryEntryFs(
  uid: string,
  communityId: string,
  input: {
    entryKind?: CommunityDirectoryEntryKind;
    listed: boolean;
    listingFields: CommunityDirectoryListingFields;
    displayName: string;
    skills: string;
    roleOrCraft: string;
    locality: string;
    heritageOrigin: string;
    bio: string;
    languages: string[];
    contactNote: string;
  },
): Promise<CommunityDirectoryEntry> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', uid);

  const [commSnap, memSnap, existingDoc] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(dirRef).catch(() => null),
  ]);

  if (!commSnap.exists() || !memSnap.exists()) {
    throw new Error('Only confirmed members of this community can update a directory entry.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('Only confirmed members can manage a community directory entry.');
  }
  if (comm.status !== 'active' && input.listed) {
    throw new Error('The community directory stays locked until the community reaches its activation threshold.');
  }

  const lf: CommunityDirectoryListingFields = {
    showDisplayName: input.listingFields.showDisplayName === true,
    showMemberType: input.listingFields.showMemberType === true,
    showRoleOrCraft: input.listingFields.showRoleOrCraft === true,
    showSkills: input.listingFields.showSkills === true,
    showLocality: input.listingFields.showLocality === true,
    showHeritageOrigin: input.listingFields.showHeritageOrigin === true,
    showBio: input.listingFields.showBio === true,
    showLanguages: input.listingFields.showLanguages === true,
    showContactNote: input.listingFields.showContactNote === true,
  };

  const cleanDisplayName = lf.showDisplayName
    ? clamp(input.displayName || mem.personDisplayName, 120) || mem.personDisplayName
    : '';
  const cleanMemberTypeLabel: '' | CommunityMemberType = lf.showMemberType ? mem.memberType : '';
  const cleanRoleOrCraft = lf.showRoleOrCraft ? clamp(input.roleOrCraft, 120) : '';
  const cleanSkills = lf.showSkills ? clamp(input.skills, 240) : '';
  const cleanLocality = lf.showLocality ? clamp(input.locality, 120) : '';
  const cleanHeritageOrigin = lf.showHeritageOrigin ? clamp(input.heritageOrigin, 160) : '';
  const cleanBio = lf.showBio ? clamp(input.bio, 500) : '';
  const cleanLanguages = lf.showLanguages
    ? input.languages
        .map((l) => clamp(l, 60))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const cleanContactNote = lf.showContactNote ? clamp(input.contactNote, 200) : '';

  const consentGrantedAtIso = new Date().toISOString();

  if (!existingDoc || !existingDoc.exists()) {
    const createPayload = {
      id: uid,
      numericId: toNumericId(`${cleanCid}_dir_${uid}`),
      communityId: cleanCid,
      ownerUid: uid,
      entryKind: 'person' as CommunityDirectoryEntryKind,
      listed: false,
      listingFields: lf,
      displayName: cleanDisplayName,
      memberTypeLabel: cleanMemberTypeLabel,
      roleOrCraft: cleanRoleOrCraft,
      skills: cleanSkills,
      locality: cleanLocality,
      heritageOrigin: cleanHeritageOrigin,
      bio: cleanBio,
      languages: cleanLanguages,
      contactNote: cleanContactNote,
      verificationTier: 'self-reported' as CommunityVerificationTier,
      verificationId: '',
      consentGrantedAtIso: input.listed ? consentGrantedAtIso : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(dirRef, createPayload);
      if (input.listed && comm.status === 'active') {
        await updateDoc(dirRef, {
          listed: true,
          listingFields: lf,
          displayName: cleanDisplayName,
          memberTypeLabel: cleanMemberTypeLabel,
          roleOrCraft: cleanRoleOrCraft,
          skills: cleanSkills,
          locality: cleanLocality,
          heritageOrigin: cleanHeritageOrigin,
          bio: cleanBio,
          languages: cleanLanguages,
          contactNote: cleanContactNote,
          consentGrantedAtIso,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, dirRef.path);
    }
    const finalListed = input.listed && comm.status === 'active';
    if (finalListed) {
      void recordDirectoryListingDeltaMetricFs(1);
    }
    await recordActivityEventFs(
      uid,
      'COMMUNITY_DIRECTORY_UPDATED',
      `${finalListed ? 'Listed' : 'Updated hidden'} directory entry in "${comm.name}"`,
      'community',
      {
        scope: 'community_directory',
        previous: 'private',
        selected: finalListed ? 'community' : 'private',
      },
    );
    return {
      ...createPayload,
      listed: finalListed,
      createdAt: consentGrantedAtIso,
      updatedAt: consentGrantedAtIso,
    };
  }

  const prev = mapDirectoryEntryDoc(existingDoc.data() as Record<string, unknown>, existingDoc.id);
  const nextListed = input.listed && comm.status === 'active';
  try {
    await updateDoc(dirRef, {
      listed: nextListed,
      listingFields: lf,
      displayName: cleanDisplayName,
      memberTypeLabel: cleanMemberTypeLabel,
      roleOrCraft: cleanRoleOrCraft,
      skills: cleanSkills,
      locality: cleanLocality,
      heritageOrigin: cleanHeritageOrigin,
      bio: cleanBio,
      languages: cleanLanguages,
      contactNote: cleanContactNote,
      consentGrantedAtIso: input.listed ? consentGrantedAtIso : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, dirRef.path);
  }

  if (!prev.listed && nextListed) {
    void recordDirectoryListingDeltaMetricFs(1);
  } else if (prev.listed && !nextListed) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }

  await recordActivityEventFs(
    uid,
    'COMMUNITY_DIRECTORY_UPDATED',
    `${nextListed ? 'Updated directory listing' : 'Saved hidden directory draft'} in "${comm.name}"`,
    'community',
    {
      scope: 'community_directory',
      previous: prev.listed ? 'community' : 'private',
      selected: nextListed ? 'community' : 'private',
    },
  );

  return {
    ...prev,
    listed: nextListed,
    listingFields: lf,
    displayName: cleanDisplayName,
    memberTypeLabel: cleanMemberTypeLabel,
    roleOrCraft: cleanRoleOrCraft,
    skills: cleanSkills,
    locality: cleanLocality,
    heritageOrigin: cleanHeritageOrigin,
    bio: cleanBio,
    languages: cleanLanguages,
    contactNote: cleanContactNote,
    consentGrantedAtIso: input.listed ? consentGrantedAtIso : '',
    updatedAt: consentGrantedAtIso,
  };
}

export async function hideMyCommunityDirectoryListingFs(
  uid: string,
  communityId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', uid);
  const commRef = doc(db, 'communities', cleanCid);
  const [snap, commSnap] = await Promise.all([
    getDoc(dirRef).catch(() => null),
    getDoc(commRef).catch(() => null),
  ]);
  if (!snap || !snap.exists()) return;
  const wasListed = (snap.data() as { listed?: boolean }).listed === true;
  try {
    await updateDoc(dirRef, {
      listed: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, dirRef.path);
  }
  if (wasListed) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
  const commName =
    commSnap && commSnap.exists() && typeof (commSnap.data() as { name?: unknown }).name === 'string'
      ? String((commSnap.data() as { name: string }).name)
      : 'community';
  await recordActivityEventFs(
    uid,
    'COMMUNITY_DIRECTORY_HIDDEN',
    `Hid your directory listing in "${commName}" (only you can see your saved draft)`,
    'community',
    {
      scope: 'community_directory',
      previous: 'community',
      selected: 'private',
    },
  );
}

export async function withdrawMyCommunityDirectoryListingFs(
  uid: string,
  communityId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', uid);
  const commRef = doc(db, 'communities', cleanCid);
  const [snap, commSnap] = await Promise.all([
    getDoc(dirRef).catch(() => null),
    getDoc(commRef).catch(() => null),
  ]);
  if (!snap || !snap.exists()) return;
  const wasListed = (snap.data() as { listed?: boolean }).listed === true;
  try {
    await deleteDoc(dirRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, dirRef.path);
  }
  if (wasListed) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
  const commName =
    commSnap && commSnap.exists() && typeof (commSnap.data() as { name?: unknown }).name === 'string'
      ? String((commSnap.data() as { name: string }).name)
      : 'community';
  await recordActivityEventFs(
    uid,
    'COMMUNITY_DIRECTORY_WITHDRAWN',
    `Withdrew and removed your directory listing from "${commName}"`,
    'community',
    {
      scope: 'community_directory',
      previous: 'community',
      selected: 'private',
    },
  );
}

export async function createStewardDirectoryOrgFs(
  uid: string,
  communityId: string,
  input: {
    entryKind: 'organisation' | 'enterprise';
    listed: boolean;
    listingFields: CommunityDirectoryListingFields;
    displayName: string;
    skills: string;
    roleOrCraft: string;
    locality: string;
    heritageOrigin: string;
    bio: string;
    languages: string[];
    contactNote: string;
    verificationTier: CommunityVerificationTier;
    evidenceNote?: string;
  },
): Promise<CommunityDirectoryEntry> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanDisplayName = clamp(input.displayName, 120);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  if (!cleanDisplayName) {
    throw new Error('Enter the organisation or enterprise name.');
  }

  const cleanTier = normalizeVerificationTier(input.verificationTier);
  const cleanEvidence = clamp(input.evidenceNote || '', 300);
  if (cleanTier === 'verified' && cleanEvidence.length < 3) {
    throw new Error('Add a short verification evidence note for Verified organisations or enterprises.');
  }

  const [commSnap, memSnap, stewSnap] = await Promise.all([
    getDoc(doc(db, 'communities', cleanCid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}`),
    ),
    getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}/memberships/${uid}`),
    ),
    getDoc(doc(db, 'communities', cleanCid, 'stewards', uid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}/stewards/${uid}`),
    ),
  ]);

  if (!commSnap.exists() || !memSnap.exists() || !stewSnap.exists()) {
    throw new Error('Only active community stewards can add organisations or enterprises.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  const stew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (mem.status !== 'confirmed' || stew.status !== 'active' || stew.role === 'field_agent') {
    throw new Error('Only confirmed governance stewards can add organisations or enterprises.');
  }
  if (comm.status !== 'active') {
    throw new Error('Organisations and enterprises can be added after the community reaches its activation threshold.');
  }

  const cleanKind: 'organisation' | 'enterprise' =
    input.entryKind === 'enterprise' ? 'enterprise' : 'organisation';

  const lf: CommunityDirectoryListingFields = {
    showDisplayName: true,
    showMemberType: false,
    showRoleOrCraft: input.listingFields.showRoleOrCraft === true,
    showSkills: input.listingFields.showSkills === true,
    showLocality: input.listingFields.showLocality === true,
    showHeritageOrigin: input.listingFields.showHeritageOrigin === true,
    showBio: input.listingFields.showBio === true,
    showLanguages: input.listingFields.showLanguages === true,
    showContactNote: input.listingFields.showContactNote === true,
  };

  const cleanRoleOrCraft = lf.showRoleOrCraft ? clamp(input.roleOrCraft, 120) : '';
  const cleanSkills = lf.showSkills ? clamp(input.skills, 240) : '';
  const cleanLocality = lf.showLocality ? clamp(input.locality, 120) : '';
  const cleanHeritageOrigin = lf.showHeritageOrigin ? clamp(input.heritageOrigin, 160) : '';
  const cleanBio = lf.showBio ? clamp(input.bio, 500) : '';
  const cleanLanguages = lf.showLanguages
    ? input.languages
        .map((l) => clamp(l, 60))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const cleanContactNote = lf.showContactNote ? clamp(input.contactNote, 200) : '';

  const entryId = generateSafeId(cleanKind === 'enterprise' ? 'dir_ent' : 'dir_org');
  const actionId = generateSafeId('act');
  const nowIso = new Date().toISOString();

  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', entryId);
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);

  const entryPayload = {
    id: entryId,
    numericId: toNumericId(entryId),
    communityId: cleanCid,
    ownerUid: uid,
    entryKind: cleanKind,
    listed: input.listed === true,
    listingFields: lf,
    displayName: cleanDisplayName,
    memberTypeLabel: '' as const,
    roleOrCraft: cleanRoleOrCraft,
    skills: cleanSkills,
    locality: cleanLocality,
    heritageOrigin: cleanHeritageOrigin,
    bio: cleanBio,
    languages: cleanLanguages,
    contactNote: cleanContactNote,
    verificationTier: cleanTier,
    verificationId: cleanTier === 'verified' ? actionId : '',
    consentGrantedAtIso: input.listed ? nowIso : '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(dirRef, entryPayload);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'approve_verification',
    targetCollection: 'directoryEntries',
    targetId: entryId,
    summary: clamp(
      `Added ${cleanKind} "${cleanDisplayName}" (${cleanTier})${cleanEvidence ? `: ${cleanEvidence}` : ''}`,
      500,
    ),
    rulesClause: 'Community directory & member register stewardship',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    rejectedByUid: '',
    status: 'executed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirRef.path);
  }

  if (input.listed === true) {
    void recordDirectoryListingDeltaMetricFs(1);
  }

  return {
    ...entryPayload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function toggleStewardOrgVisibilityFs(
  uid: string,
  communityId: string,
  entryId: string,
  nextListed: boolean,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanEid = clamp(entryId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanEid)) {
    throw new Error('Invalid directory entry reference.');
  }

  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', cleanEid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const [dirSnap, stewSnap] = await Promise.all([
    getDoc(dirRef).catch((err) => handleFirestoreError(err, OperationType.GET, dirRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
  ]);
  if (!dirSnap.exists()) {
    throw new Error('Directory listing not found.');
  }
  const entry = mapDirectoryEntryDoc(dirSnap.data() as Record<string, unknown>, dirSnap.id);
  if (entry.entryKind === 'person') {
    throw new Error('Only the member can change visibility on a personal directory listing.');
  }
  if (!stewSnap.exists() || (stewSnap.data() as { status?: string; role?: string }).status !== 'active' || (stewSnap.data() as { role?: string }).role === 'field_agent') {
    throw new Error('Only active governance stewards can hide or show organisation listings.');
  }

  const actionId = generateSafeId('act');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const nowIso = new Date().toISOString();

  const batch = writeBatch(db);
  batch.update(dirRef, {
    listed: nextListed,
    consentGrantedAtIso: nextListed ? entry.consentGrantedAtIso || nowIso : '',
    updatedAt: serverTimestamp(),
  });
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'approve_verification',
    targetCollection: 'directoryEntries',
    targetId: cleanEid,
    summary: clamp(
      `${nextListed ? 'Restored' : 'Hid'} ${entry.entryKind} listing "${entry.displayName}"`,
      500,
    ),
    rulesClause: 'Instant directory hide / restore by steward',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    rejectedByUid: '',
    status: 'executed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirRef.path);
  }

  if (!entry.listed && nextListed) {
    void recordDirectoryListingDeltaMetricFs(1);
  } else if (entry.listed && !nextListed) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
}

export async function updateStewardOrgVerificationFs(
  uid: string,
  communityId: string,
  entryId: string,
  nextTier: CommunityVerificationTier,
  evidenceNote: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanEid = clamp(entryId, 128);
  const cleanTier = normalizeVerificationTier(nextTier);
  const cleanNote = clamp(evidenceNote, 300);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanEid)) {
    throw new Error('Invalid directory entry reference.');
  }
  if (cleanTier === 'verified' && cleanNote.length < 3) {
    throw new Error('Add a short evidence note before setting a listing to Verified.');
  }

  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', cleanEid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const [dirSnap, stewSnap] = await Promise.all([
    getDoc(dirRef).catch((err) => handleFirestoreError(err, OperationType.GET, dirRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
  ]);
  if (!dirSnap.exists()) {
    throw new Error('Directory listing not found.');
  }
  const entry = mapDirectoryEntryDoc(dirSnap.data() as Record<string, unknown>, dirSnap.id);
  if (entry.entryKind === 'person') {
    throw new Error('Update personal verification tiers through member records.');
  }
  if (!stewSnap.exists() || (stewSnap.data() as { status?: string; role?: string }).status !== 'active' || (stewSnap.data() as { role?: string }).role === 'field_agent') {
    throw new Error('Only active governance stewards can update organisation verification tiers.');
  }

  const actionId = generateSafeId('act');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);

  const batch = writeBatch(db);
  batch.update(dirRef, {
    verificationTier: cleanTier,
    verificationId: cleanTier === 'verified' ? actionId : '',
    updatedAt: serverTimestamp(),
  });
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'approve_verification',
    targetCollection: 'directoryEntries',
    targetId: cleanEid,
    summary: clamp(
      `Set ${entry.entryKind} "${entry.displayName}" verification tier to ${cleanTier}${cleanNote ? `: ${cleanNote}` : ''}`,
      500,
    ),
    rulesClause: 'Organisation verification tier update',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    rejectedByUid: '',
    status: 'executed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirRef.path);
  }
}

export async function withdrawStewardOrgEntryFs(
  uid: string,
  communityId: string,
  entryId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanEid = clamp(entryId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanEid)) {
    throw new Error('Invalid directory entry reference.');
  }

  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', cleanEid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const [dirSnap, stewSnap] = await Promise.all([
    getDoc(dirRef).catch((err) => handleFirestoreError(err, OperationType.GET, dirRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
  ]);
  if (!dirSnap.exists()) return;
  const entry = mapDirectoryEntryDoc(dirSnap.data() as Record<string, unknown>, dirSnap.id);
  if (entry.entryKind === 'person') {
    throw new Error('Personal directory listings can only be withdrawn by the member.');
  }
  if (!stewSnap.exists() || (stewSnap.data() as { status?: string; role?: string }).status !== 'active' || (stewSnap.data() as { role?: string }).role === 'field_agent') {
    throw new Error('Only active governance stewards can withdraw organisation or enterprise listings.');
  }

  const actionId = generateSafeId('act');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);

  const batch = writeBatch(db);
  batch.delete(dirRef);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'approve_verification',
    targetCollection: 'directoryEntries',
    targetId: cleanEid,
    summary: clamp(
      `Withdrew ${entry.entryKind} listing "${entry.displayName}" from community directory`,
      500,
    ),
    rulesClause: 'Instant directory withdrawal by steward',
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    rejectedByUid: '',
    status: 'executed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dirRef.path);
  }

  if (entry.listed) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
}

export async function createCommunityNoticeFs(
  uid: string,
  communityId: string,
  input: {
    category?: CommunityNoticeCategory;
    eventDate?: string;
    eventLocation?: string;
    title: string;
    text: string;
    status?: CommunityNoticeStatus;
  },
): Promise<{ noticeId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTitle = clamp(input.title, 140);
  const cleanText = clamp(input.text, 4000);
  const cleanCategory = normalizeNoticeCategory(input.category);
  const cleanEventDate = cleanCategory === 'event' ? clamp(input.eventDate || '', 80) : '';
  const cleanEventLocation =
    cleanCategory === 'event' ? clamp(input.eventLocation || '', 140) : '';
  if (!isValidSafeDocId(cleanCid) || !cleanTitle || !cleanText) {
    throw new Error('Enter both a notice title and message.');
  }

  const [commSnap, memSnap] = await Promise.all([
    getDoc(doc(db, 'communities', cleanCid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}`),
    ),
    getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}/memberships/${uid}`),
    ),
  ]);
  if (!commSnap.exists() || !memSnap.exists()) {
    throw new Error('Only confirmed members can post to the notice board.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('Only confirmed members can post to the notice board.');
  }
  if (comm.status !== 'active') {
    throw new Error('The notice board unlocks once the community reaches its activation threshold.');
  }

  const noticeId = generateSafeId('not');
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', noticeId);
  const cleanStatus: CommunityNoticeStatus =
    input.status === 'draft' || input.status === 'archived' ? input.status : 'published';
  const moderationState: CommunityNoticeModerationState =
    cleanStatus === 'published' ? 'approved' : 'pending';

  try {
    await setDoc(noticeRef, {
      id: noticeId,
      numericId: toNumericId(noticeId),
      communityId: cleanCid,
      authorUid: uid,
      authorName: clamp(mem.personDisplayName, 120) || 'Member',
      authorMemberType: mem.memberType,
      category: cleanCategory,
      eventDate: cleanEventDate,
      eventLocation: cleanEventLocation,
      title: cleanTitle,
      text: cleanText,
      status: cleanStatus,
      moderationState,
      moderatedByStewardUids: [] as string[],
      moderationActionId: '',
      moderationNote: '',
      rulesClause: '',
      reportCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, noticeRef.path);
  }
  void recordEngagementMetricFs({ communityNotices: 1 }, { communityNotices: 1 });
  return { noticeId };
}

export async function updateOwnCommunityNoticeFs(
  communityId: string,
  noticeId: string,
  input: {
    category?: CommunityNoticeCategory;
    eventDate?: string;
    eventLocation?: string;
    title: string;
    text: string;
    status: CommunityNoticeStatus;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  const cleanTitle = clamp(input.title, 140);
  const cleanText = clamp(input.text, 4000);
  const cleanCategory = normalizeNoticeCategory(input.category);
  const cleanEventDate = cleanCategory === 'event' ? clamp(input.eventDate || '', 80) : '';
  const cleanEventLocation =
    cleanCategory === 'event' ? clamp(input.eventLocation || '', 140) : '';
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid) || !cleanTitle || !cleanText) {
    throw new Error('Enter a notice title and message.');
  }
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  const cleanStatus: CommunityNoticeStatus =
    input.status === 'draft' || input.status === 'archived' ? input.status : 'published';
  const moderationState: CommunityNoticeModerationState =
    cleanStatus === 'published' ? 'approved' : 'pending';
  try {
    await updateDoc(noticeRef, {
      category: cleanCategory,
      eventDate: cleanEventDate,
      eventLocation: cleanEventLocation,
      title: cleanTitle,
      text: cleanText,
      status: cleanStatus,
      moderationState,
      moderatedByStewardUids: [] as string[],
      moderationActionId: '',
      moderationNote: '',
      rulesClause: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, noticeRef.path);
  }
}

export async function deleteOwnCommunityNoticeFs(
  communityId: string,
  noticeId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid)) {
    throw new Error('Invalid notice reference.');
  }
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  try {
    await deleteDoc(noticeRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, noticeRef.path);
  }
}

export async function reportCommunityNoticeFs(
  uid: string,
  communityId: string,
  noticeId: string,
  reason: CommunityNoticeReportReason,
  details?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid)) {
    throw new Error('Invalid notice reference.');
  }

  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  const reportRef = doc(db, 'communities', cleanCid, 'notices', cleanNid, 'reports', uid);

  const [memSnap, noticeSnap, existingReportSnap] = await Promise.all([
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(noticeRef).catch((err) => handleFirestoreError(err, OperationType.GET, noticeRef.path)),
    getDoc(reportRef).catch(() => null),
  ]);

  if (!memSnap.exists()) {
    throw new Error('Only confirmed members can report a community notice.');
  }
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('Only confirmed members can report a community notice.');
  }
  if (!noticeSnap.exists()) {
    throw new Error('This notice could not be found.');
  }
  const notice = mapCommunityNoticeDoc(noticeSnap.data() as Record<string, unknown>, noticeSnap.id);
  if (notice.status !== 'published' || notice.moderationState === 'removed') {
    throw new Error('Only published notices on the board can be reported.');
  }
  if (existingReportSnap && existingReportSnap.exists()) {
    throw new Error('You have already reported this post.');
  }

  const batch = writeBatch(db);
  batch.set(reportRef, {
    id: uid,
    numericId: toNumericId(`${cleanCid}_${cleanNid}_${uid}`),
    communityId: cleanCid,
    noticeId: cleanNid,
    reporterUid: uid,
    reporterName: clamp(mem.personDisplayName, 120) || 'Member',
    reporterMemberType: mem.memberType,
    reason: normalizeNoticeReportReason(reason),
    details: clamp(details || '', 600),
    status: 'open',
    createdAt: serverTimestamp(),
  });
  batch.update(noticeRef, {
    reportCount: notice.reportCount + 1,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, reportRef.path);
  }
  void recordModerationTicketFs({
    targetKind: 'community_notice',
    targetId: cleanNid,
    scopeCode: `COM-${toNumericId(cleanCid) % 100000}`,
    scopeName: clamp(cleanCid, 120),
    reason: normalizeNoticeReportReason(reason),
    reporterNote: clamp(details || '', 400),
    reporterUid: uid,
  });
}

export async function stewardModerateNoticeFs(
  uid: string,
  communityId: string,
  noticeId: string,
  input: {
    decision: 'approved' | 'flagged' | 'removed';
    rulesClause: string;
    reasonNote: string;
  },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  const cleanClause = clamp(input.rulesClause, 200);
  const cleanReason = clamp(input.reasonNote, 400);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid)) {
    throw new Error('Invalid notice reference.');
  }
  if (cleanClause.length < 3) {
    throw new Error('Cite the community rule clause for this moderation action (at least 3 characters).');
  }
  if (cleanReason.length < 3) {
    throw new Error('Enter a clear moderation reason note (at least 3 characters).');
  }

  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  const [stewSnap, noticeSnap] = await Promise.all([
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
    getDoc(noticeRef).catch((err) => handleFirestoreError(err, OperationType.GET, noticeRef.path)),
  ]);

  if (!stewSnap.exists()) {
    throw new Error('Only active community stewards can moderate notice board posts.');
  }
  const stew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (stew.status !== 'active' || stew.role === 'field_agent') {
    throw new Error('Only governance stewards can remove or moderate notice board posts.');
  }
  if (!noticeSnap.exists()) {
    throw new Error('This notice could not be found.');
  }
  const notice = mapCommunityNoticeDoc(noticeSnap.data() as Record<string, unknown>, noticeSnap.id);

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const verbLabel =
    input.decision === 'removed'
      ? 'Remove notice under rules'
      : input.decision === 'flagged'
        ? 'Flag notice for revision'
        : 'Clear notice reports and approve';

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'moderate_notice' as CommunityStewardActionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'notices',
    targetId: cleanNid,
    summary: clamp(`${verbLabel}: "${notice.title}" — ${cleanReason}`, 500),
    rulesClause: cleanClause,
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    proposedData: {
      moderationState: input.decision,
      moderationNote: cleanReason,
      targetName: clamp(notice.title, 120),
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(noticeRef, {
    moderationState: input.decision,
    moderatedByStewardUids: [uid],
    moderationActionId: actionId,
    moderationNote: cleanReason,
    rulesClause: cleanClause,
    ...(input.decision === 'removed' ? { pinned: false, pinnedAtIso: '' } : {}),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, noticeRef.path);
  }
  return { actionId };
}

// ============================================================================
// Release 2: Community Heritage Map (Community/Ward Level) & Profile Projections
// ============================================================================

function normalizeHeritageLevel(raw: unknown): HeritageLinkLevel {
  return raw === 'ward' ? 'ward' : 'community';
}

function normalizeHeritageLinkKind(raw: unknown): HeritageLinkKind {
  if (raw === 'sister_community' || raw === 'diaspora_branch' || raw === 'historical_route') {
    return raw;
  }
  return 'ancestral_origin';
}

function mapCommunityHeritageLinkDoc(
  raw: Record<string, unknown>,
  id: string,
): CommunityHeritageLink {
  const originLat = typeof raw.originLat === 'number' && Number.isFinite(raw.originLat) ? roundLat(raw.originLat) : 6.5;
  const originLng = typeof raw.originLng === 'number' && Number.isFinite(raw.originLng) ? roundLng(raw.originLng) : 3.4;
  const destinationLat =
    typeof raw.destinationLat === 'number' && Number.isFinite(raw.destinationLat)
      ? roundLat(raw.destinationLat)
      : originLat;
  const destinationLng =
    typeof raw.destinationLng === 'number' && Number.isFinite(raw.destinationLng)
      ? roundLng(raw.destinationLng)
      : originLng;

  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    originLevel: normalizeHeritageLevel(raw.originLevel),
    originPlaceName: typeof raw.originPlaceName === 'string' ? raw.originPlaceName : '',
    originWardOrArea: typeof raw.originWardOrArea === 'string' ? raw.originWardOrArea : '',
    originDistrict: typeof raw.originDistrict === 'string' ? raw.originDistrict : '',
    originRegion: typeof raw.originRegion === 'string' ? raw.originRegion : '',
    originCountry: typeof raw.originCountry === 'string' ? raw.originCountry : '',
    communityWard: typeof raw.communityWard === 'string' ? raw.communityWard : '',
    linkKind: normalizeHeritageLinkKind(raw.linkKind),
    eraOrPeriod: typeof raw.eraOrPeriod === 'string' ? raw.eraOrPeriod : '',
    storyNote: typeof raw.storyNote === 'string' ? raw.storyNote : '',
    originLat,
    originLng,
    destinationLat,
    destinationLng,
    tier: normalizeVerificationTier(raw.tier),
    verificationId: typeof raw.verificationId === 'string' ? raw.verificationId : '',
    createdByUid: typeof raw.createdByUid === 'string' ? raw.createdByUid : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapCommunityPublicProfileDoc(
  raw: Record<string, unknown>,
  id: string,
): CommunityPublicProfile {
  const vis = normalizePublicVisibilitySettings(raw.visibility);
  const namedStewards: CommunityNamedStewardCard[] = Array.isArray(raw.namedStewards)
    ? raw.namedStewards
        .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object' && !Array.isArray(s))
        .map((s) => ({
          uid: typeof s.uid === 'string' ? s.uid : '',
          displayName: typeof s.displayName === 'string' ? s.displayName : 'Steward',
          role: normalizeStewardRole(s.role),
          stewardGroup: normalizeStewardGroup(s.stewardGroup),
        }))
        .filter((s) => Boolean(s.uid))
    : [];
  const heritageLinks: CommunityPublicHeritageLink[] = Array.isArray(raw.heritageLinks)
    ? raw.heritageLinks
        .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === 'object' && !Array.isArray(l))
        .map((l) => ({
          id: typeof l.id === 'string' ? l.id : '',
          originLevel: normalizeHeritageLevel(l.originLevel),
          originPlaceName: typeof l.originPlaceName === 'string' ? l.originPlaceName : '',
          originWardOrArea: typeof l.originWardOrArea === 'string' ? l.originWardOrArea : '',
          originDistrict: typeof l.originDistrict === 'string' ? l.originDistrict : '',
          originRegion: typeof l.originRegion === 'string' ? l.originRegion : '',
          originCountry: typeof l.originCountry === 'string' ? l.originCountry : '',
          communityWard: typeof l.communityWard === 'string' ? l.communityWard : '',
          linkKind: normalizeHeritageLinkKind(l.linkKind),
          eraOrPeriod: typeof l.eraOrPeriod === 'string' ? l.eraOrPeriod : '',
          storyNote: typeof l.storyNote === 'string' ? l.storyNote : '',
          originLat: typeof l.originLat === 'number' ? roundLat(l.originLat) : 6.5,
          originLng: typeof l.originLng === 'number' ? roundLng(l.originLng) : 3.4,
          destinationLat: typeof l.destinationLat === 'number' ? roundLat(l.destinationLat) : 6.5,
          destinationLng: typeof l.destinationLng === 'number' ? roundLng(l.destinationLng) : 3.4,
          tier: normalizeVerificationTier(l.tier),
        }))
        .filter((l) => Boolean(l.originPlaceName))
    : [];

  const kind = raw.communityKind;
  return {
    id,
    numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(id),
    communityId: typeof raw.communityId === 'string' ? raw.communityId : id,
    enabled: raw.enabled === true && vis.visibleToNonMembers,
    visibility: vis,
    name: typeof raw.name === 'string' ? raw.name : '',
    communityKind: kind === 'village' || kind === 'clan' || kind === 'association' ? kind : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    region: typeof raw.region === 'string' ? raw.region : '',
    district: typeof raw.district === 'string' ? raw.district : '',
    village: typeof raw.village === 'string' ? raw.village : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    rulesText: typeof raw.rulesText === 'string' ? raw.rulesText : '',
    communityStatus: raw.communityStatus === 'active' ? 'active' : 'forming',
    minGroupSize:
      typeof raw.minGroupSize === 'number' ? raw.minGroupSize : DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
    residentDisplayCount: typeof raw.residentDisplayCount === 'number' ? raw.residentDisplayCount : null,
    extendedDisplayCount: typeof raw.extendedDisplayCount === 'number' ? raw.extendedDisplayCount : null,
    namedStewards,
    heritageLinks,
    stewardActionId: typeof raw.stewardActionId === 'string' ? raw.stewardActionId : '',
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function buildCommunityPublicProfilePayload(
  comm: Release2Community,
  stewards: CommunitySteward[],
  heritageLinks: CommunityHeritageLink[],
  stewardActionId: string,
): Record<string, unknown> {
  const vis = normalizePublicVisibilitySettings(comm.publicProfileSettings);
  const on = vis.visibleToNonMembers;
  const sName = on && vis.showName;
  const sLoc = on && vis.showLocation;
  const showCounts =
    on &&
    vis.showMemberCounts &&
    comm.status === 'active' &&
    comm.residentDisplayCount !== null &&
    comm.extendedDisplayCount !== null;

  const namedStewards: CommunityNamedStewardCard[] =
    on && vis.showNamedStewards
      ? stewards
          .filter(
            (s) =>
              s.status === 'active' &&
              s.role !== 'field_agent' &&
              s.showNameOnProfile === true,
          )
          .slice(0, 25)
          .map((s) => ({
            uid: s.personUid || s.id,
            displayName: s.personDisplayName,
            role: s.role,
            stewardGroup: normalizeStewardGroup(s.stewardGroup),
          }))
      : [];

  const tierRank: Record<CommunityVerificationTier, number> = {
    verified: 0,
    'community-confirmed': 1,
    'self-reported': 2,
  };
  const publicLinks: CommunityPublicHeritageLink[] =
    on && vis.showHeritageMap
      ? [...heritageLinks]
          .sort((a, b) => tierRank[a.tier] - tierRank[b.tier])
          .slice(0, 30)
          .map((l) => ({
            id: l.id,
            originLevel: l.originLevel,
            originPlaceName: l.originPlaceName,
            originWardOrArea: l.originWardOrArea,
            originDistrict: l.originDistrict,
            originRegion: l.originRegion,
            originCountry: l.originCountry,
            communityWard: l.communityWard,
            linkKind: l.linkKind,
            eraOrPeriod: l.eraOrPeriod,
            storyNote: l.storyNote,
            originLat: roundLat(l.originLat),
            originLng: roundLng(l.originLng),
            destinationLat: roundLat(l.destinationLat),
            destinationLng: roundLng(l.destinationLng),
            tier: l.tier,
          }))
      : [];

  return {
    id: comm.id,
    numericId: comm.numericId,
    communityId: comm.id,
    enabled: on,
    visibility: vis,
    name: sName ? comm.name : '',
    communityKind: sName ? comm.communityKind : '',
    country: sLoc ? comm.country : '',
    region: sLoc ? comm.region : '',
    district: sLoc ? comm.district : '',
    village: sLoc ? comm.village : '',
    description: on && vis.showDescription ? comm.description : '',
    rulesText: on && vis.showRules ? comm.rulesText : '',
    communityStatus: comm.status,
    minGroupSize: comm.minGroupSize,
    residentDisplayCount: showCounts ? comm.residentDisplayCount : null,
    extendedDisplayCount: showCounts ? comm.extendedDisplayCount : null,
    namedStewards,
    heritageLinks: publicLinks,
    stewardActionId: clamp(stewardActionId, 128),
    updatedAt: serverTimestamp(),
  };
}

async function refreshPublicProfileProjectionBestEffortFs(communityId: string): Promise<void> {
  const callerUid = auth.currentUser?.uid;
  if (!callerUid) return;
  const pubRef = doc(db, 'communityPublicProfiles', communityId);
  const pubSnap = await getDoc(pubRef).catch(() => null);
  if (!pubSnap || !pubSnap.exists()) return;
  const [commSnap, stewsSnap, heritSnap] = await Promise.all([
    getDoc(doc(db, 'communities', communityId)).catch(() => null),
    getDocs(query(collection(db, 'communities', communityId, 'stewards'), limit(50))).catch(() => null),
    getDocs(query(collection(db, 'communities', communityId, 'heritageLinks'), limit(40))).catch(() => null),
  ]);
  if (!commSnap || !commSnap.exists()) return;
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const stewards = stewsSnap
    ? stewsSnap.docs.map((d) => mapCommunityStewardDoc(d.data() as Record<string, unknown>, d.id))
    : [];
  const callerSteward = stewards.find(
    (s) => s.personUid === callerUid && s.status === 'active' && s.role !== 'field_agent',
  );
  if (!callerSteward) return;
  const links = heritSnap
    ? heritSnap.docs.map((d) => mapCommunityHeritageLinkDoc(d.data() as Record<string, unknown>, d.id))
    : [];
  const existingPub = mapCommunityPublicProfileDoc(pubSnap.data() as Record<string, unknown>, pubSnap.id);
  await setDoc(
    pubRef,
    buildCommunityPublicProfilePayload(
      comm,
      stewards,
      links,
      existingPub.stewardActionId || comm.lastGovernanceActionId,
    ),
  ).catch(() => undefined);
}

export async function listEnabledPublicProfilesFs(): Promise<CommunityPublicProfile[]> {
  requireVerifiedCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'communityPublicProfiles'), where('enabled', '==', true), limit(150)),
    );
    return snap.docs.map((d) =>
      mapCommunityPublicProfileDoc(d.data() as Record<string, unknown>, d.id),
    );
  } catch {
    return [];
  }
}

export async function getPublicCommunityProfileFs(
  communityId: string,
): Promise<CommunityPublicProfile | null> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) return null;
  try {
    const snap = await getDoc(doc(db, 'communityPublicProfiles', cleanCid));
    if (!snap.exists()) return null;
    const mapped = mapCommunityPublicProfileDoc(snap.data() as Record<string, unknown>, snap.id);
    return mapped.enabled ? mapped : null;
  } catch {
    return null;
  }
}

export async function createCommunityHeritageLinkFs(
  uid: string,
  communityId: string,
  input: {
    originLevel: HeritageLinkLevel;
    originPlaceName: string;
    originWardOrArea: string;
    originDistrict: string;
    originRegion: string;
    originCountry: string;
    communityWard: string;
    linkKind: HeritageLinkKind;
    eraOrPeriod: string;
    storyNote: string;
  },
): Promise<CommunityHeritageLink> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }

  const guard = validateWardOrCommunityOriginText({
    originPlaceName: input.originPlaceName,
    originWardOrArea: input.originWardOrArea,
    originDistrict: input.originDistrict,
    originRegion: input.originRegion,
    originCountry: input.originCountry,
    communityWard: input.communityWard,
  });
  if (!guard.valid) {
    throw new Error(guard.reason || 'Origin must name a community or ward only.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const commSnap = await getDoc(commRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, commRef.path),
  );
  if (!commSnap.exists()) {
    throw new Error('Community could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);

  const [originCoords, destCoords] = await Promise.all([
    resolveCoarseLocationCentroid({
      country: input.originCountry,
      region: input.originRegion,
      district: input.originDistrict,
      place: input.originPlaceName,
    }),
    resolveCoarseLocationCentroid({
      country: comm.country,
      region: comm.region,
      district: comm.district,
      place: comm.village || comm.name,
    }),
  ]);

  const linkId = generateSafeId('herit');
  const verifId = generateSafeId('verif');
  const cleanOriginPlaceName = clamp(input.originPlaceName, 120);
  const cleanOriginWard = clamp(input.originWardOrArea, 120);
  const cleanOriginDistrict = clamp(input.originDistrict, 120);
  const cleanOriginRegion = clamp(input.originRegion, 120);
  const cleanOriginCountry = clamp(input.originCountry, 100);
  const cleanCommunityWard = clamp(input.communityWard, 120);
  const cleanEra = clamp(input.eraOrPeriod, 80);
  const cleanStoryNote = clamp(input.storyNote, 500);
  const originLevel: HeritageLinkLevel = input.originLevel === 'ward' ? 'ward' : 'community';
  const linkKind = normalizeHeritageLinkKind(input.linkKind);
  const oLat = roundLat(originCoords.lat);
  const oLng = roundLng(originCoords.lng);
  const dLat = roundLat(destCoords.lat);
  const dLng = roundLng(destCoords.lng);

  const linkRef = doc(db, 'communities', cleanCid, 'heritageLinks', linkId);
  const verifRef = doc(db, 'communities', cleanCid, 'verifications', verifId);

  const batch = writeBatch(db);
  batch.set(verifRef, {
    id: verifId,
    numericId: toNumericId(verifId),
    communityId: cleanCid,
    recordType: 'place_heritage' as CommunityVerificationRecordType,
    recordId: linkId,
    subjectUid: '',
    tier: 'self-reported' as CommunityVerificationTier,
    confirmedByUids: [] as string[],
    vouchSignals: [] as CommunityVouchSignal[],
    stewardActionId: '',
    evidenceNote: clamp(
      `${originLevel === 'ward' ? 'Ward' : 'Community'} link: ${cleanOriginPlaceName}, ${cleanOriginCountry}${cleanEra ? ` (${cleanEra})` : ''}${cleanStoryNote ? ` — ${cleanStoryNote}` : ''}`,
      800,
    ),
    verifiedByUid: '',
    verifiedByRole: '',
    verifiedAtIso: '',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(linkRef, {
    id: linkId,
    numericId: toNumericId(linkId),
    communityId: cleanCid,
    originLevel,
    originPlaceName: cleanOriginPlaceName,
    originWardOrArea: cleanOriginWard,
    originDistrict: cleanOriginDistrict,
    originRegion: cleanOriginRegion,
    originCountry: cleanOriginCountry,
    communityWard: cleanCommunityWard,
    linkKind,
    eraOrPeriod: cleanEra,
    storyNote: cleanStoryNote,
    originLat: oLat,
    originLng: oLng,
    destinationLat: dLat,
    destinationLng: dLng,
    tier: 'self-reported' as CommunityVerificationTier,
    verificationId: verifId,
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, linkRef.path);
  }

  await refreshPublicProfileProjectionBestEffortFs(cleanCid);
  const nowIso = new Date().toISOString();
  return {
    id: linkId,
    numericId: toNumericId(linkId),
    communityId: cleanCid,
    originLevel,
    originPlaceName: cleanOriginPlaceName,
    originWardOrArea: cleanOriginWard,
    originDistrict: cleanOriginDistrict,
    originRegion: cleanOriginRegion,
    originCountry: cleanOriginCountry,
    communityWard: cleanCommunityWard,
    linkKind,
    eraOrPeriod: cleanEra,
    storyNote: cleanStoryNote,
    originLat: oLat,
    originLng: oLng,
    destinationLat: dLat,
    destinationLng: dLng,
    tier: 'self-reported',
    verificationId: verifId,
    createdByUid: uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function vouchCommunityHeritageLinkFs(
  uid: string,
  communityId: string,
  linkId: string,
  verificationId: string,
): Promise<void> {
  await communityConfirmVerificationFs(uid, communityId, verificationId);
  await refreshPublicProfileProjectionBestEffortFs(communityId);
}

export async function verifyCommunityHeritageLinkFs(
  uid: string,
  communityId: string,
  linkId: string,
  verificationId: string,
  evidenceNote: string,
): Promise<{ actionId: string }> {
  const result = await verifyWithEvidenceNoteFs(uid, communityId, {
    targetCollection: 'verifications',
    targetId: verificationId,
    evidenceNote,
  });
  return result;
}

export async function deleteCommunityHeritageLinkFs(
  communityId: string,
  linkId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanLid = clamp(linkId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanLid)) {
    throw new Error('Invalid heritage link reference.');
  }
  const linkRef = doc(db, 'communities', cleanCid, 'heritageLinks', cleanLid);
  try {
    await deleteDoc(linkRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, linkRef.path);
  }
  await refreshPublicProfileProjectionBestEffortFs(cleanCid);
}

// ============================================================================
// Release 2: Dispute and Correction Tools (Side-by-Side Contested Accounts)
// ============================================================================

export async function flagCommunityRecordDisputeFs(
  uid: string,
  communityId: string,
  input: {
    targetRecordType: CommunityDisputeTargetType;
    targetRecordId?: string;
    subjectLabel?: string;
    reason: string;
    initialAlternativeAccount?: string;
  },
): Promise<{ disputeId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanSubject = clamp(input.subjectLabel || '', 120);
  const cleanReasonBody = clamp(input.reason, 850);
  const cleanAlt = clamp(input.initialAlternativeAccount || '', 1200);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  if (cleanReasonBody.length < 5) {
    throw new Error('Enter a clear reason for flagging this record (at least 5 characters).');
  }

  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const memSnap = await getDoc(memRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, memRef.path),
  );
  if (!memSnap.exists()) {
    throw new Error('Only confirmed members can flag a community record.');
  }
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('Only confirmed members can flag a community record.');
  }

  const targetType = normalizeDisputeTargetType(input.targetRecordType);
  const rawTargetId = clamp(input.targetRecordId || '', 128);
  const targetRecordId =
    rawTargetId && isValidSafeDocId(rawTargetId) ? rawTargetId : generateSafeId('claim');

  const disputeId = generateSafeId('disp');
  const disputeRef = doc(db, 'communities', cleanCid, 'disputes', disputeId);
  const nowIso = new Date().toISOString();
  const displayName = clamp(mem.personDisplayName, 120) || 'Member';
  const storedReason = cleanSubject
    ? clamp(`[${cleanSubject}] ${cleanReasonBody}`, 1000)
    : cleanReasonBody;

  const alternativeAccounts: CommunityDisputeAlternativeAccount[] = cleanAlt
    ? [
        {
          id: generateSafeId('alt'),
          authorUid: uid,
          authorName: displayName,
          accountText: cleanAlt,
          recordedAtIso: nowIso,
        },
      ]
    : [];

  const status: CommunityDisputeStatus = alternativeAccounts.length > 0 ? 'contested' : 'open';
  const auditTrail: CommunityDisputeAuditEntry[] = [
    {
      id: generateSafeId('aud'),
      actorUid: uid,
      action: 'flagged',
      note: clamp(
        `Flagged ${targetType.replace(/_/g, ' ')} record${cleanSubject ? ` (${cleanSubject})` : ''}${
          cleanAlt ? ' with initial alternative account recorded side by side' : ''
        }.`,
        500,
      ),
      recordedAtIso: nowIso,
    },
  ];

  try {
    await setDoc(disputeRef, {
      id: disputeId,
      numericId: toNumericId(disputeId),
      communityId: cleanCid,
      raisedByUid: uid,
      raisedByName: displayName,
      targetRecordType: targetType,
      targetRecordId,
      reason: storedReason,
      status,
      stewardDecision: '',
      outcome: 'pending' as CommunityDisputeOutcome,
      stewardActionId: '',
      stewardApproverUids: [] as string[],
      alternativeAccounts,
      auditTrail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, disputeRef.path);
  }

  void recordDisputeOpenedMetricFs();

  return { disputeId };
}

export async function addDisputeAlternativeAccountFs(
  uid: string,
  communityId: string,
  disputeId: string,
  accountText: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanDid = clamp(disputeId, 128);
  const cleanAccount = clamp(accountText, 1200);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanDid)) {
    throw new Error('Invalid dispute reference.');
  }
  if (cleanAccount.length < 5) {
    throw new Error('Write out the alternative account (at least 5 characters) before saving.');
  }

  const memRef = doc(db, 'communities', cleanCid, 'memberships', uid);
  const memSnap = await getDoc(memRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, memRef.path),
  );
  if (!memSnap.exists()) {
    throw new Error('Only confirmed community members can add an alternative account.');
  }
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('Only confirmed community members can add an alternative account.');
  }

  const disputeRef = doc(db, 'communities', cleanCid, 'disputes', cleanDid);
  const displayName = clamp(mem.personDisplayName, 120) || 'Member';
  const nowIso = new Date().toISOString();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(disputeRef);
      if (!snap.exists()) {
        throw new Error('Dispute record could not be found.');
      }
      const dispute = mapCommunityDisputeDoc(snap.data() as Record<string, unknown>, snap.id);
      if (
        dispute.status !== 'open' &&
        dispute.status !== 'contested' &&
        dispute.status !== 'under_review'
      ) {
        throw new Error('Alternative accounts cannot be added after this dispute is closed.');
      }
      if (dispute.alternativeAccounts.length >= 10) {
        throw new Error('Maximum of 10 side-by-side alternative accounts reached for this record.');
      }
      if (dispute.auditTrail.length >= 25) {
        throw new Error('Dispute audit log reached its maximum length.');
      }

      const nextAlt: CommunityDisputeAlternativeAccount = {
        id: generateSafeId('alt'),
        authorUid: uid,
        authorName: displayName,
        accountText: cleanAccount,
        recordedAtIso: nowIso,
      };
      const nextAudit: CommunityDisputeAuditEntry = {
        id: generateSafeId('aud'),
        actorUid: uid,
        action: 'alternative_account_added',
        note: clamp(`Added side-by-side alternative account by ${displayName} (marked contested).`, 500),
        recordedAtIso: nowIso,
      };

      tx.update(disputeRef, {
        status: 'contested',
        alternativeAccounts: [...dispute.alternativeAccounts, nextAlt],
        auditTrail: [...dispute.auditTrail, nextAudit],
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, disputeRef.path);
  }
}

export async function markDisputeUnderReviewFs(
  uid: string,
  communityId: string,
  disputeId: string,
  rulesClauseNote?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanDid = clamp(disputeId, 128);
  const cleanClause = clamp(rulesClauseNote || '', 200) || 'Published community rules';
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanDid)) {
    throw new Error('Invalid dispute reference.');
  }

  const stewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const stewSnap = await getDoc(stewRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, stewRef.path),
  );
  if (!stewSnap.exists()) {
    throw new Error('Only active governance stewards can mark a dispute under review.');
  }
  const stew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (stew.status !== 'active' || stew.role === 'field_agent') {
    throw new Error('Only active governance stewards can review disputes under community rules.');
  }

  const disputeRef = doc(db, 'communities', cleanCid, 'disputes', cleanDid);
  const nowIso = new Date().toISOString();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(disputeRef);
      if (!snap.exists()) {
        throw new Error('Dispute record could not be found.');
      }
      const dispute = mapCommunityDisputeDoc(snap.data() as Record<string, unknown>, snap.id);
      if (dispute.status !== 'open' && dispute.status !== 'contested') {
        throw new Error('Only open or contested disputes can be moved into steward review.');
      }
      if (dispute.auditTrail.length >= 25) {
        throw new Error('Dispute audit log reached its maximum length.');
      }

      const nextAudit: CommunityDisputeAuditEntry = {
        id: generateSafeId('aud'),
        actorUid: uid,
        action: 'steward_review_started',
        note: clamp(`Steward review started under ${cleanClause}.`, 500),
        recordedAtIso: nowIso,
      };

      tx.update(disputeRef, {
        status: 'under_review',
        auditTrail: [...dispute.auditTrail, nextAudit],
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, disputeRef.path);
  }
}

export { resolvePrimaryHomePlace, doesPrimaryHomePlaceMatchCommunity, formatHomePlaceSummary, isEligiblePrimaryHomePlace };

// ============================================================================
// Release 2: Community Management Tools (Option A Single-Steward + Enforced Gates)
// ============================================================================

const PLACE_APPROVER_EMAILS = new Set([
  'alphaonesolutionsltd@gmail.com',
  'samsonossai4life@gmail.com',
]);

export async function isCurrentUserPlaceApproverFs(_uid?: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PLACE_APPROVER_EMAILS.has(email)) {
    return true;
  }
  try {
    const approverSnap = await getDoc(doc(db, 'placeApprovers', user.uid));
    if (approverSnap.exists()) return true;
  } catch {
    // Fall through to platform admin check
  }
  return isCurrentUserPlatformAdminFs(user);
}

export async function validateCommunityInviteFs(
  communityId: string,
  inviteId: string,
): Promise<{ invite: CommunityInvite; discovery: CommunityDiscovery } | null> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanInvId = clamp(inviteId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanInvId)) return null;

  const [invSnap, discSnap] = await Promise.all([
    getDoc(doc(db, 'communities', cleanCid, 'invites', cleanInvId)).catch(() => null),
    getDoc(doc(db, 'communityDiscoveries', cleanCid)).catch(() => null),
  ]);
  if (!invSnap || !invSnap.exists() || !discSnap || !discSnap.exists()) return null;
  const invite = mapCommunityInviteDoc(invSnap.data() as Record<string, unknown>, invSnap.id);
  if (!invite.active) return null;
  const discovery = mapDiscoveryDoc(discSnap.data() as Record<string, unknown>, discSnap.id);
  return { invite, discovery };
}

export async function approveJoinRequestDirectFs(
  uid: string,
  communityId: string,
  memberUid: string,
  options?: { verifyOrigin?: boolean; evidenceNote?: string },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanMemberUid = clamp(memberUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanMemberUid)) {
    throw new Error('Invalid community or member identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanMemberUid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const myStewRef = doc(db, 'communities', cleanCid, 'stewards', uid);

  const [commSnap, memSnap, cntSnap, myStewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    getDoc(myStewRef).catch((err) => handleFirestoreError(err, OperationType.GET, myStewRef.path)),
  ]);

  if (!commSnap.exists() || !memSnap.exists() || !cntSnap.exists()) {
    throw new Error('This join request could not be found.');
  }
  if (!myStewSnap.exists()) {
    throw new Error('Only community administrators can approve join requests.');
  }
  const myStew = mapCommunityStewardDoc(myStewSnap.data() as Record<string, unknown>, myStewSnap.id);
  if (myStew.status !== 'active' || myStew.role === 'field_agent') {
    throw new Error('Only community administrators can approve join requests.');
  }

  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'pending' || !mem.consentGranted) {
    throw new Error('This request is no longer waiting for approval.');
  }

  const cntData = cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number };
  const nextRes =
    (typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0) +
    (mem.memberType === 'resident' ? 1 : 0);
  const nextExt =
    (typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0) +
    (mem.memberType === 'extended' ? 1 : 0);
  const nextProgress = computeActivationProgressPercent(
    nextRes,
    nextExt,
    comm.minGroupSize,
    comm.activationThreshold,
  );
  const counts = computeDisplayCountsForCommunity(comm, nextRes, nextExt);

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const nowIso = new Date().toISOString();
  const shouldVerify = options?.verifyOrigin === true;
  const cleanNote = shouldVerify
    ? clamp(
        options?.evidenceNote ||
          `Confirmed as from ${comm.village || comm.district || comm.name} on approval`,
        800,
      )
    : '';

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'confirm_member' as CommunityStewardActionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'memberships',
    targetId: cleanMemberUid,
    summary: clamp(
      `Approved ${mem.personDisplayName} as ${mem.memberType === 'extended' ? 'extended member' : 'resident'}${shouldVerify ? ' and marked Community verified' : ''}`,
      500,
    ),
    rulesClause: 'Community administrator join approval',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(memRef, {
    status: 'confirmed',
    approvedByStewardUids: [uid],
    stewardActionId: actionId,
    ...(shouldVerify
      ? {
          verificationTier: 'verified',
          verifiedByUid: uid,
          verifiedByRole: myStew.role,
          verifiedAtIso: nowIso,
          verificationEvidenceNote: cleanNote.length >= 3 ? cleanNote : 'Confirmed by community administrator',
        }
      : {}),
    updatedAt: serverTimestamp(),
  });
  batch.update(cntRef, {
    residentConfirmedCount: nextRes,
    extendedConfirmedCount: nextExt,
    updatedAt: serverTimestamp(),
  });
  batch.update(commRef, {
    residentDisplayCount: counts.residentDisplayCount,
    extendedDisplayCount: counts.extendedDisplayCount,
    activationProgressPercent: nextProgress,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memRef.path);
  }

  void recordJoinRequestApprovedMetricFs();
  return { actionId };
}

export async function declineJoinRequestSilentFs(
  uid: string,
  communityId: string,
  memberUid: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanMemberUid = clamp(memberUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanMemberUid)) {
    throw new Error('Invalid community or member identifier.');
  }

  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanMemberUid);
  const myStewRef = doc(db, 'communities', cleanCid, 'stewards', uid);
  const [memSnap, myStewSnap] = await Promise.all([
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(myStewRef).catch((err) => handleFirestoreError(err, OperationType.GET, myStewRef.path)),
  ]);
  if (!myStewSnap.exists()) {
    throw new Error('Only community administrators can decline join requests.');
  }
  const myStew = mapCommunityStewardDoc(myStewSnap.data() as Record<string, unknown>, myStewSnap.id);
  if (myStew.status !== 'active' || myStew.role === 'field_agent') {
    throw new Error('Only community administrators can decline join requests.');
  }
  if (!memSnap.exists()) {
    throw new Error('This join request could not be found.');
  }
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'pending') {
    throw new Error('This request is no longer waiting for approval.');
  }

  try {
    await updateDoc(memRef, {
      status: 'declined',
      consentGranted: false,
      revokedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, memRef.path);
  }
}

export async function verifyMemberAsFromOriginFs(
  uid: string,
  communityId: string,
  memberUid: string,
  evidenceNote?: string,
): Promise<{ actionId: string }> {
  const cleanNote =
    clamp(evidenceNote || '', 800) || 'Confirmed as belonging to this place by a community administrator';
  return verifyWithEvidenceNoteFs(uid, communityId, {
    targetCollection: 'memberships',
    targetId: memberUid,
    evidenceNote: cleanNote.length >= 3 ? cleanNote : 'Confirmed by community administrator',
  });
}

export async function removeConfirmedMemberDirectFs(
  uid: string,
  communityId: string,
  memberUid: string,
  reason?: string,
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanMemberUid = clamp(memberUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanMemberUid)) {
    throw new Error('Invalid community or member identifier.');
  }
  if (cleanMemberUid === uid) {
    throw new Error('Use Leave community to remove yourself.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanMemberUid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const dirRef = doc(db, 'communities', cleanCid, 'directoryEntries', cleanMemberUid);
  const targetStewRef = doc(db, 'communities', cleanCid, 'stewards', cleanMemberUid);

  const [commSnap, memSnap, cntSnap, dirSnap, targetStewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(memRef).catch((err) => handleFirestoreError(err, OperationType.GET, memRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    getDoc(dirRef).catch(() => null),
    getDoc(targetStewRef).catch(() => null),
  ]);

  if (!commSnap.exists() || !memSnap.exists() || !cntSnap.exists()) {
    throw new Error('Member record could not be loaded.');
  }
  if (targetStewSnap && targetStewSnap.exists()) {
    const tStew = mapCommunityStewardDoc(targetStewSnap.data() as Record<string, unknown>, targetStewSnap.id);
    if (tStew.status === 'active' && tStew.role !== 'field_agent') {
      throw new Error('Remove their leader role first before removing them from the community.');
    }
  }

  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);
  if (mem.status !== 'confirmed') {
    throw new Error('This person is no longer a confirmed member.');
  }

  const cntData = cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number };
  const nextRes = Math.max(
    0,
    (typeof cntData.residentConfirmedCount === 'number' ? cntData.residentConfirmedCount : 0) -
      (mem.memberType === 'resident' ? 1 : 0),
  );
  const nextExt = Math.max(
    0,
    (typeof cntData.extendedConfirmedCount === 'number' ? cntData.extendedConfirmedCount : 0) -
      (mem.memberType === 'extended' ? 1 : 0),
  );
  const counts = computeDisplayCountsForCommunity(comm, nextRes, nextExt);
  const nextProgress = computeActivationProgressPercent(
    nextRes,
    nextExt,
    comm.minGroupSize,
    comm.activationThreshold,
  );

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const cleanReason = clamp(reason || '', 300);
  let removedListedDir = false;

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'remove_member' as CommunityStewardActionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'memberships',
    targetId: cleanMemberUid,
    summary: clamp(
      `Removed ${mem.personDisplayName} from the community${cleanReason ? ` (${cleanReason})` : ''}`,
      500,
    ),
    rulesClause: 'Community administrator member removal',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (dirSnap && dirSnap.exists() && (dirSnap.data() as { listed?: boolean }).listed === true) {
    removedListedDir = true;
    batch.update(dirRef, {
      listed: false,
      updatedAt: serverTimestamp(),
    });
  }
  batch.update(memRef, {
    status: 'left',
    consentGranted: false,
    revokedAtIso: new Date().toISOString(),
    stewardActionId: actionId,
    updatedAt: serverTimestamp(),
  });
  batch.update(cntRef, {
    residentConfirmedCount: nextRes,
    extendedConfirmedCount: nextExt,
    updatedAt: serverTimestamp(),
  });
  batch.update(commRef, {
    residentDisplayCount: counts.residentDisplayCount,
    extendedDisplayCount: counts.extendedDisplayCount,
    activationProgressPercent: nextProgress,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memRef.path);
  }

  if (removedListedDir) {
    void recordDirectoryListingDeltaMetricFs(-1);
  }
  return { actionId };
}

export async function createCommunityInviteLinkFs(
  uid: string,
  communityId: string,
  memberTypeDefault: CommunityMemberType = 'resident',
): Promise<CommunityInvite> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  const cleanType: CommunityMemberType = memberTypeDefault === 'extended' ? 'extended' : 'resident';
  const myMemSnap = await getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch(() => null);
  const createdByName =
    myMemSnap && myMemSnap.exists()
      ? clamp((myMemSnap.data() as { personDisplayName?: string }).personDisplayName || 'Admin', 120) || 'Admin'
      : 'Admin';

  const inviteId = generateSafeId('cinv');
  const invRef = doc(db, 'communities', cleanCid, 'invites', inviteId);
  const nowIso = new Date().toISOString();
  const numericId = toNumericId(inviteId);

  try {
    await setDoc(invRef, {
      id: inviteId,
      numericId,
      communityId: cleanCid,
      memberTypeDefault: cleanType,
      createdByUid: uid,
      createdByName,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, invRef.path);
  }

  return {
    id: inviteId,
    numericId,
    communityId: cleanCid,
    memberTypeDefault: cleanType,
    createdByUid: uid,
    createdByName,
    active: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function deactivateCommunityInviteFs(
  communityId: string,
  inviteId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanInvId = clamp(inviteId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanInvId)) {
    throw new Error('Invalid invitation reference.');
  }
  const invRef = doc(db, 'communities', cleanCid, 'invites', cleanInvId);
  try {
    await updateDoc(invRef, {
      active: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, invRef.path);
  }
}

export async function updateCommunityInfoFs(
  uid: string,
  communityId: string,
  input: {
    name: string;
    description: string;
    photoUrl: string;
    joinMode: CommunityJoinMode;
  },
): Promise<Release2Community> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanName = clamp(input.name, 120);
  const cleanDesc = clamp(input.description, 1500);
  const cleanPhotoUrl = clamp(input.photoUrl || '', 200000);
  const cleanJoinMode: CommunityJoinMode = input.joinMode === 'invite_only' ? 'invite_only' : 'request';
  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  if (!cleanName) {
    throw new Error('Enter a community name.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const commSnap = await getDoc(commRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, commRef.path),
  );
  if (!commSnap.exists()) {
    throw new Error('Community could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);

  const searchTerms = buildCommunitySearchTerms({
    name: cleanName,
    country: comm.country,
    region: comm.region,
    district: comm.district,
    village: comm.village,
  });

  const batch = writeBatch(db);
  batch.update(commRef, {
    name: cleanName,
    description: cleanDesc,
    photoUrl: cleanPhotoUrl,
    joinMode: cleanJoinMode,
    updatedAt: serverTimestamp(),
  });
  batch.update(discRef, {
    name: cleanName,
    region: comm.region,
    district: comm.district,
    village: comm.village,
    status: comm.status,
    searchTerms,
    photoUrl: cleanPhotoUrl,
    joinMode: cleanJoinMode,
    creatorUid: deleteField(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, commRef.path);
  }

  void refreshPublicProfileProjectionBestEffortFs(cleanCid);
  void recordActivityEventFs(
    uid,
    'COMMUNITY_INFO_UPDATED',
    `Updated community information for "${cleanName}"`,
    'community',
  ).catch(() => undefined);

  return {
    ...comm,
    name: cleanName,
    description: cleanDesc,
    photoUrl: cleanPhotoUrl,
    joinMode: cleanJoinMode,
    updatedAt: new Date().toISOString(),
  };
}

export async function stewardCreateAnnouncementFs(
  uid: string,
  communityId: string,
  input: {
    title: string;
    text: string;
    pinned?: boolean;
  },
): Promise<{ noticeId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTitle = clamp(input.title, 140);
  const cleanText = clamp(input.text, 4000);
  if (!isValidSafeDocId(cleanCid) || !cleanTitle || !cleanText) {
    throw new Error('Enter both a heading and message for this announcement.');
  }

  const memSnap = await getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch((err) =>
    handleFirestoreError(err, OperationType.GET, `communities/${cleanCid}/memberships/${uid}`),
  );
  if (!memSnap.exists()) {
    throw new Error('Only community administrators can post announcements.');
  }
  const mem = mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id);

  const noticeId = generateSafeId('not');
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', noticeId);
  const isPinned = input.pinned === true;

  try {
    await setDoc(noticeRef, {
      id: noticeId,
      numericId: toNumericId(noticeId),
      communityId: cleanCid,
      authorUid: uid,
      authorName: clamp(mem.personDisplayName, 120) || 'Admin',
      authorMemberType: mem.memberType,
      category: 'announcement' as CommunityNoticeCategory,
      eventDate: '',
      eventLocation: '',
      title: cleanTitle,
      text: cleanText,
      pinned: isPinned,
      pinnedAtIso: isPinned ? new Date().toISOString() : '',
      status: 'published' as CommunityNoticeStatus,
      moderationState: 'approved' as CommunityNoticeModerationState,
      moderatedByStewardUids: [] as string[],
      moderationActionId: '',
      moderationNote: '',
      rulesClause: '',
      reportCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, noticeRef.path);
  }
  return { noticeId };
}

export async function stewardUpdateAnnouncementFs(
  communityId: string,
  noticeId: string,
  input: {
    title: string;
    text: string;
    pinned?: boolean;
    eventDate?: string;
    eventLocation?: string;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  const cleanTitle = clamp(input.title, 140);
  const cleanText = clamp(input.text, 4000);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid) || !cleanTitle || !cleanText) {
    throw new Error('Enter both a heading and message.');
  }
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  const payload: Record<string, unknown> = {
    title: cleanTitle,
    text: cleanText,
    eventDate: clamp(input.eventDate || '', 80),
    eventLocation: clamp(input.eventLocation || '', 140),
    updatedAt: serverTimestamp(),
  };
  if (typeof input.pinned === 'boolean') {
    payload.pinned = input.pinned;
    payload.pinnedAtIso = input.pinned ? new Date().toISOString() : '';
  }
  try {
    await updateDoc(noticeRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, noticeRef.path);
  }
}

export async function stewardTogglePinAnnouncementFs(
  communityId: string,
  noticeId: string,
  pinned: boolean,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanNid = clamp(noticeId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanNid)) {
    throw new Error('Invalid announcement reference.');
  }
  const noticeRef = doc(db, 'communities', cleanCid, 'notices', cleanNid);
  try {
    await updateDoc(noticeRef, {
      pinned,
      pinnedAtIso: pinned ? new Date().toISOString() : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, noticeRef.path);
  }
}

export async function stewardRemoveNoticeDirectFs(
  uid: string,
  communityId: string,
  noticeId: string,
  reasonNote: string,
  rulesClause?: string,
): Promise<{ actionId: string }> {
  const cleanReason = clamp(reasonNote || '', 400) || 'Removed by community administrator';
  const cleanClause = clamp(rulesClause || '', 200) || 'Community notice board guidelines';
  return stewardModerateNoticeFs(uid, communityId, noticeId, {
    decision: 'removed',
    rulesClause: cleanClause.length >= 3 ? cleanClause : 'Community guidelines',
    reasonNote: cleanReason.length >= 3 ? cleanReason : 'Removed by administrator',
  });
}

export async function createCommunityResourceFs(
  uid: string,
  communityId: string,
  input: {
    resourceKind: CommunityResourceKind;
    title: string;
    description: string;
    documentUrl?: string;
    contactName?: string;
    contactDetails?: string;
    contactUid?: string;
    askType?: CommunityResourceAskType;
    trustLabel: CommunityTrustLabel;
    involvesLandOrLeaders: boolean;
  },
): Promise<CommunityResource> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTitle = clamp(input.title, 160);
  const cleanDesc = clamp(input.description, 2500);
  if (!isValidSafeDocId(cleanCid) || !cleanTitle || !cleanDesc) {
    throw new Error('Enter a title and description for this resource.');
  }

  const memSnap = await getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch(() => null);
  const createdByName =
    memSnap && memSnap.exists()
      ? clamp((memSnap.data() as { personDisplayName?: string }).personDisplayName || 'Admin', 120) || 'Admin'
      : 'Admin';

  const resourceId = generateSafeId('res');
  const numericId = toNumericId(resourceId);
  const resRef = doc(db, 'communities', cleanCid, 'resources', resourceId);
  const involvesLandOrLeaders = input.involvesLandOrLeaders === true;
  const status: CommunityResourceStatus = involvesLandOrLeaders ? 'waiting_approval' : 'published';
  const kind = normalizeResourceKind(input.resourceKind);
  const askType = kind === 'opportunity' ? normalizeResourceAskType(input.askType) : '';
  const trustLabel = normalizeTrustLabel(input.trustLabel);
  const nowIso = new Date().toISOString();

  const payload = {
    id: resourceId,
    numericId,
    communityId: cleanCid,
    resourceKind: kind,
    title: cleanTitle,
    description: cleanDesc,
    documentUrl: kind === 'document' ? clamp(input.documentUrl || '', 500) : '',
    contactName: kind === 'contact' ? clamp(input.contactName || '', 120) : '',
    contactDetails: kind === 'contact' ? clamp(input.contactDetails || '', 300) : '',
    contactUid: kind === 'contact' ? clamp(input.contactUid || '', 128) : '',
    askType,
    trustLabel,
    involvesLandOrLeaders,
    status,
    reviewNote: '',
    createdByUid: uid,
    createdByName,
    approvedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(resRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, resRef.path);
  }
  const createdResource: CommunityResource = {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (kind === 'opportunity' && status === 'published') {
    await syncPublicOpportunityProjectionFs(uid, cleanCid, createdResource).catch(() => undefined);
  }
  void recordEngagementMetricFs(
    status === 'waiting_approval'
      ? { communityResourcesPending: 1 }
      : { communityResourcesPublished: 1 },
  );
  return createdResource;
}

export async function updateCommunityResourceFs(
  communityId: string,
  resourceId: string,
  input: {
    resourceKind: CommunityResourceKind;
    title: string;
    description: string;
    documentUrl?: string;
    contactName?: string;
    contactDetails?: string;
    contactUid?: string;
    askType?: CommunityResourceAskType;
    trustLabel: CommunityTrustLabel;
    involvesLandOrLeaders: boolean;
  },
): Promise<void> {
  const actorUid = requireVerifiedCurrentUser().uid;
  const cleanCid = clamp(communityId, 128);
  const cleanRid = clamp(resourceId, 128);
  const cleanTitle = clamp(input.title, 160);
  const cleanDesc = clamp(input.description, 2500);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanRid) || !cleanTitle || !cleanDesc) {
    throw new Error('Enter a title and description for this resource.');
  }
  const resRef = doc(db, 'communities', cleanCid, 'resources', cleanRid);
  const snap = await getDoc(resRef).catch((err) => handleFirestoreError(err, OperationType.GET, resRef.path));
  if (!snap.exists()) {
    throw new Error('This resource could not be found.');
  }
  const existing = mapCommunityResourceDoc(snap.data() as Record<string, unknown>, snap.id);
  const kind = normalizeResourceKind(input.resourceKind);
  const involvesLandOrLeaders = input.involvesLandOrLeaders === true;
  const nextStatus: CommunityResourceStatus = involvesLandOrLeaders ? 'waiting_approval' : 'published';
  const nextAskType = kind === 'opportunity' ? normalizeResourceAskType(input.askType) : '';
  const nextTrustLabel = normalizeTrustLabel(input.trustLabel);
  try {
    await updateDoc(resRef, {
      resourceKind: kind,
      title: cleanTitle,
      description: cleanDesc,
      documentUrl: kind === 'document' ? clamp(input.documentUrl || '', 500) : '',
      contactName: kind === 'contact' ? clamp(input.contactName || '', 120) : '',
      contactDetails: kind === 'contact' ? clamp(input.contactDetails || '', 300) : '',
      contactUid: kind === 'contact' ? clamp(input.contactUid || '', 128) : '',
      askType: nextAskType,
      trustLabel: nextTrustLabel,
      involvesLandOrLeaders,
      status: nextStatus,
      approvedByUid: involvesLandOrLeaders ? '' : existing.approvedByUid,
      reviewNote: involvesLandOrLeaders ? '' : existing.reviewNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, resRef.path);
  }
  if (kind === 'opportunity' && nextStatus === 'published') {
    await syncPublicOpportunityProjectionFs(actorUid, cleanCid, {
      ...existing,
      resourceKind: kind,
      title: cleanTitle,
      description: cleanDesc,
      askType: nextAskType,
      trustLabel: nextTrustLabel,
      status: nextStatus,
    }).catch(() => undefined);
  } else {
    await removePublicOpportunityProjectionFs(cleanCid, cleanRid).catch(() => undefined);
  }
}

export async function approveCommunityResourceFs(
  uid: string,
  communityId: string,
  resourceId: string,
  reviewNote?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanRid = clamp(resourceId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanRid)) {
    throw new Error('Invalid resource reference.');
  }
  const resRef = doc(db, 'communities', cleanCid, 'resources', cleanRid);
  try {
    await updateDoc(resRef, {
      status: 'published',
      approvedByUid: uid,
      reviewNote: clamp(reviewNote || '', 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, resRef.path);
  }
  const snap = await getDoc(resRef).catch(() => null);
  if (snap && snap.exists()) {
    const updated = mapCommunityResourceDoc(snap.data() as Record<string, unknown>, snap.id);
    if (updated.resourceKind === 'opportunity') {
      await syncPublicOpportunityProjectionFs(uid, cleanCid, updated).catch(() => undefined);
    }
  }
}

export async function sendBackCommunityResourceFs(
  communityId: string,
  resourceId: string,
  reviewNote: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanRid = clamp(resourceId, 128);
  const cleanNote = clamp(reviewNote || '', 400);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanRid)) {
    throw new Error('Invalid resource reference.');
  }
  if (cleanNote.length < 3) {
    throw new Error('Add a short note explaining what needs to change.');
  }
  const resRef = doc(db, 'communities', cleanCid, 'resources', cleanRid);
  try {
    await updateDoc(resRef, {
      status: 'returned',
      approvedByUid: '',
      reviewNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, resRef.path);
  }
  await removePublicOpportunityProjectionFs(cleanCid, cleanRid).catch(() => undefined);
}

export async function removeCommunityResourceFs(
  communityId: string,
  resourceId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanRid = clamp(resourceId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanRid)) {
    throw new Error('Invalid resource reference.');
  }
  const resRef = doc(db, 'communities', cleanCid, 'resources', cleanRid);
  try {
    await deleteDoc(resRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, resRef.path);
  }
  await removePublicOpportunityProjectionFs(cleanCid, cleanRid).catch(() => undefined);
}

export async function proposeNewLeaderFs(
  uid: string,
  communityId: string,
  input: {
    targetUid: string;
    targetName: string;
    role: 'steward' | 'elder_advisor' | 'field_agent';
    roleTitle?: string;
    stewardGroup?: CommunityStewardGroup;
  },
): Promise<{ actionId: string }> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanTargetUid = clamp(input.targetUid, 128);
  const cleanTargetName = clamp(input.targetName, 120) || 'Member';
  const cleanRoleTitle = clamp(input.roleTitle || '', 60);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetUid)) {
    throw new Error('Select a confirmed community member.');
  }

  const stewSnap = await getDoc(doc(db, 'communities', cleanCid, 'stewards', cleanTargetUid)).catch(
    () => null,
  );
  if (stewSnap && stewSnap.exists()) {
    const existing = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
    if (existing.status === 'active') {
      throw new Error(`${cleanTargetName} already has a leader role here.`);
    }
    throw new Error(`${cleanTargetName} already has a previous leader record for this community.`);
  }

  const cleanRole: 'steward' | 'elder_advisor' | 'field_agent' =
    input.role === 'field_agent'
      ? 'field_agent'
      : input.role === 'elder_advisor'
        ? 'elder_advisor'
        : 'steward';
  const cleanGroup = normalizeStewardGroup(input.stewardGroup);
  const roleLabel =
    cleanRoleTitle ||
    (cleanRole === 'elder_advisor'
      ? 'Elder advisor'
      : cleanRole === 'field_agent'
        ? 'Field helper'
        : 'Community admin');

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);

  try {
    await setDoc(actRef, {
      id: actionId,
      numericId: toNumericId(actionId),
      communityId: cleanCid,
      actionType: 'appoint_steward' as CommunityStewardActionType,
      initiatorStewardUid: uid,
      approverStewardUids: [uid],
      targetCollection: 'stewards',
      targetId: cleanTargetUid,
      summary: clamp(`Proposed ${cleanTargetName} as ${roleLabel}`, 500),
      rulesClause: 'New leader requires second approval',
      status: 'proposed' as CommunityStewardActionStatus,
      rejectedByUid: '',
      proposedData: {
        role: cleanRole,
        roleTitle: cleanRoleTitle,
        stewardGroup: cleanGroup,
        targetName: cleanTargetName,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, actRef.path);
  }
  return { actionId };
}

export async function approveProposedLeaderFs(
  uid: string,
  communityId: string,
  actionId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanAid = clamp(actionId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanAid)) {
    throw new Error('Invalid proposal reference.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', cleanAid);
  const myStewRef = doc(db, 'communities', cleanCid, 'stewards', uid);

  const [commSnap, actSnap, myStewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(actRef).catch((err) => handleFirestoreError(err, OperationType.GET, actRef.path)),
    getDoc(myStewRef).catch(() => null),
  ]);

  if (!commSnap.exists() || !actSnap.exists()) {
    throw new Error('This leader proposal could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const action = mapStewardActionDoc(actSnap.data() as Record<string, unknown>, actSnap.id);

  if (action.actionType !== 'appoint_steward') {
    throw new Error('This item is not a leader proposal.');
  }
  if (action.status === 'executed') return;
  if (action.status === 'rejected') {
    throw new Error('This leader proposal was already declined.');
  }

  const isStew =
    Boolean(myStewSnap && myStewSnap.exists()) &&
    (myStewSnap?.data() as { status?: string; role?: string }).status === 'active' &&
    (myStewSnap?.data() as { role?: string }).role !== 'field_agent';
  const isNominee = action.targetId === uid;
  const isPlaceApprover = await isCurrentUserPlaceApproverFs(uid);

  if (action.status === 'proposed' && action.approverStewardUids.includes(uid)) {
    throw new Error('A second person needs to approve this new leader.');
  }
  if (!isStew && !(comm.stewardCount === 1 && (isNominee || isPlaceApprover))) {
    throw new Error('You do not have permission to approve this leader proposal.');
  }

  const targetMemSnap = await getDoc(doc(db, 'communities', cleanCid, 'memberships', action.targetId)).catch(
    () => null,
  );
  const targetName =
    (targetMemSnap && targetMemSnap.exists()
      ? (targetMemSnap.data() as { personDisplayName?: string }).personDisplayName
      : '') ||
    action.proposedData?.targetName ||
    'Leader';
  const cleanRole: 'steward' | 'elder_advisor' | 'field_agent' =
    action.proposedData?.role === 'field_agent'
      ? 'field_agent'
      : action.proposedData?.role === 'elder_advisor'
        ? 'elder_advisor'
        : 'steward';
  const cleanRoleTitle = clamp(action.proposedData?.roleTitle || '', 60);
  const cleanGroup = normalizeStewardGroup(action.proposedData?.stewardGroup);
  const nextApprovers = action.approverStewardUids.includes(uid)
    ? action.approverStewardUids
    : [...action.approverStewardUids, uid];

  // If a non-steward Place Approver approves when stewardCount === 1, mark action 'approved'
  // so the community admin or nominee can finalize (or if nominee/steward, execute right away).
  if (!isStew && !isNominee && isPlaceApprover && action.status === 'proposed') {
    try {
      await updateDoc(actRef, {
        approverStewardUids: nextApprovers,
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, actRef.path);
    }
    return;
  }

  const targetStewRef = doc(db, 'communities', cleanCid, 'stewards', action.targetId);
  const coAppr = nextApprovers.find((u) => u !== uid) || '';

  const batch = writeBatch(db);
  if (action.status === 'proposed') {
    batch.update(actRef, {
      approverStewardUids: nextApprovers,
      status: 'executed',
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(actRef, {
      status: 'executed',
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(targetStewRef, {
    id: action.targetId,
    numericId: toNumericId(`${cleanCid}_stew_${action.targetId}`),
    communityId: cleanCid,
    personUid: action.targetId,
    personDisplayName: clamp(targetName, 120) || 'Leader',
    role: cleanRole,
    roleTitle: cleanRoleTitle,
    stewardGroup: cleanGroup,
    showNameOnProfile: false,
    status: 'active',
    appointedByUid: uid,
    coApprovedByUid: coAppr,
    stewardActionId: cleanAid,
    appointedAtIso: new Date().toISOString(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (isStew && cleanRole !== 'field_agent') {
    batch.update(commRef, {
      stewardCount: comm.stewardCount + 1,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, targetStewRef.path);
  }

  // If the nominee just activated themselves on a 1-steward community, increment stewardCount now that they are active
  if (!isStew && isNominee && cleanRole !== 'field_agent') {
    await updateDoc(commRef, {
      stewardCount: comm.stewardCount + 1,
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  }

  void recordStewardAppointedMetricFs();
}

export async function declineProposedLeaderFs(
  uid: string,
  communityId: string,
  actionId: string,
): Promise<void> {
  return rejectStewardActionFs(uid, communityId, actionId);
}

export async function editLeaderRoleFs(
  communityId: string,
  stewardUid: string,
  input: {
    role: CommunityStewardRole;
    roleTitle: string;
    stewardGroup?: CommunityStewardGroup;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanStewUid = clamp(stewardUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanStewUid)) {
    throw new Error('Invalid leader reference.');
  }
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', cleanStewUid);
  try {
    await updateDoc(stewRef, {
      role: normalizeStewardRole(input.role),
      roleTitle: clamp(input.roleTitle || '', 60),
      stewardGroup: normalizeStewardGroup(input.stewardGroup),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, stewRef.path);
  }
}

export async function removeLeaderDirectFs(
  uid: string,
  communityId: string,
  stewardUid: string,
  reason?: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanStewUid = clamp(stewardUid, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanStewUid)) {
    throw new Error('Invalid leader reference.');
  }
  if (cleanStewUid === uid) {
    return stepDownAsStewardFs(uid, cleanCid, reason);
  }

  const commRef = doc(db, 'communities', cleanCid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', cleanStewUid);
  const [commSnap, stewSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
  ]);
  if (!commSnap.exists() || !stewSnap.exists()) {
    throw new Error('Leader record could not be found.');
  }
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const targetStew = mapCommunityStewardDoc(stewSnap.data() as Record<string, unknown>, stewSnap.id);
  if (targetStew.status !== 'active') {
    throw new Error('This person is no longer an active leader.');
  }
  if (targetStew.role !== 'field_agent' && comm.stewardCount < 2) {
    throw new Error('A community needs at least one active administrator.');
  }

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const cleanReason = clamp(reason || '', 200);

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'remove_steward' as CommunityStewardActionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'stewards',
    targetId: cleanStewUid,
    summary: clamp(
      `Removed ${targetStew.personDisplayName} from leadership${cleanReason ? ` (${cleanReason})` : ''}`,
      500,
    ),
    rulesClause: 'Community leadership update',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(stewRef, {
    status: 'removed',
    stewardActionId: actionId,
    updatedAt: serverTimestamp(),
  });
  if (targetStew.role !== 'field_agent') {
    batch.update(commRef, {
      stewardCount: comm.stewardCount - 1,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, stewRef.path);
  }
  void refreshPublicProfileProjectionBestEffortFs(cleanCid);
}

export async function createCommunityPollFs(
  uid: string,
  communityId: string,
  input: {
    question: string;
    description?: string;
    closesNote?: string;
    options: string[];
  },
): Promise<CommunityPoll> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanQuestion = clamp(input.question, 240);
  const cleanDesc = clamp(input.description || '', 600);
  const cleanClosesNote = clamp(input.closesNote || '', 120);
  const cleanOptions: CommunityPollOption[] = input.options
    .map((o) => clamp(o, 120))
    .filter(Boolean)
    .slice(0, 6)
    .map((label, idx) => ({
      id: `opt_${idx + 1}`,
      label,
      votes: 0,
    }));

  if (!isValidSafeDocId(cleanCid)) {
    throw new Error('Invalid community identifier.');
  }
  if (cleanQuestion.length < 3) {
    throw new Error('Enter a clear question for this poll.');
  }
  if (cleanOptions.length < 2) {
    throw new Error('Add at least two options for members to choose from.');
  }

  const memSnap = await getDoc(doc(db, 'communities', cleanCid, 'memberships', uid)).catch(() => null);
  const createdByName =
    memSnap && memSnap.exists()
      ? clamp((memSnap.data() as { personDisplayName?: string }).personDisplayName || 'Admin', 120) || 'Admin'
      : 'Admin';

  const pollId = generateSafeId('poll');
  const numericId = toNumericId(pollId);
  const pollRef = doc(db, 'communities', cleanCid, 'polls', pollId);
  const nowIso = new Date().toISOString();

  const payload = {
    id: pollId,
    numericId,
    communityId: cleanCid,
    question: cleanQuestion,
    description: cleanDesc,
    closesNote: cleanClosesNote,
    status: 'open' as CommunityPollStatus,
    options: cleanOptions,
    totalVotes: 0,
    createdByUid: uid,
    createdByName,
    closedByUid: '',
    closedAtIso: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(pollRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, pollRef.path);
  }
  void recordEngagementMetricFs({ communityPollsOpen: 1, communityPollsTotal: 1 });

  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function castCommunityPollVoteFs(
  uid: string,
  communityId: string,
  pollId: string,
  optionId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanPid = clamp(pollId, 128);
  const cleanOptId = clamp(optionId, 64);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanPid) || !cleanOptId) {
    throw new Error('Invalid poll choice.');
  }

  const pollRef = doc(db, 'communities', cleanCid, 'polls', cleanPid);
  const voteRef = doc(db, 'communities', cleanCid, 'polls', cleanPid, 'votes', uid);

  const [pollSnap, voteSnap] = await Promise.all([
    getDoc(pollRef).catch((err) => handleFirestoreError(err, OperationType.GET, pollRef.path)),
    getDoc(voteRef).catch(() => null),
  ]);
  if (!pollSnap.exists()) {
    throw new Error('This poll could not be found.');
  }
  if (voteSnap && voteSnap.exists()) {
    throw new Error('You have already voted in this poll.');
  }
  const poll = mapCommunityPollDoc(pollSnap.data() as Record<string, unknown>, pollSnap.id);
  if (poll.status !== 'open') {
    throw new Error('This poll is closed.');
  }
  if (!poll.options.some((o) => o.id === cleanOptId)) {
    throw new Error('Select a valid option.');
  }

  const nextOptions = poll.options.map((o) =>
    o.id === cleanOptId ? { id: o.id, label: o.label, votes: o.votes + 1 } : o,
  );
  const batch = writeBatch(db);
  batch.set(voteRef, {
    id: uid,
    numericId: toNumericId(`${cleanCid}_${cleanPid}_${uid}`),
    communityId: cleanCid,
    pollId: cleanPid,
    voterUid: uid,
    optionId: cleanOptId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(pollRef, {
    options: nextOptions,
    totalVotes: poll.totalVotes + 1,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, voteRef.path);
  }
}

export async function closeCommunityPollFs(
  uid: string,
  communityId: string,
  pollId: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  const cleanPid = clamp(pollId, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanPid)) {
    throw new Error('Invalid poll reference.');
  }
  const pollRef = doc(db, 'communities', cleanCid, 'polls', cleanPid);
  try {
    await updateDoc(pollRef, {
      status: 'closed',
      closedByUid: uid,
      closedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, pollRef.path);
  }
  void recordEngagementMetricFs({ communityPollsOpen: -1 });
}

// ============================================================================
// Discover: Public Places, Place Facts, Public Opportunities, Enquiries,
// Opt-In Discoverable People & Non-Relative Connections
// ============================================================================

export const INITIAL_PLACE_APPROVER_EMAIL = 'samsonossai4life@gmail.com';

const VALID_PLACE_FACT_CATEGORIES: PlaceFactCategory[] = [
  'overview',
  'population',
  'history',
  'services',
  'needs',
  'land_resources',
  'leadership',
  'stories',
  'did_you_know',
];

function normalizeDiscoverPlaceKey(name: string, country: string): string {
  return `${name.trim().toLowerCase()}::${country.trim().toLowerCase()}`;
}

export function parsePlaceTargetFromLabel(
  rawLabel: string,
  fallbackCountry = '',
): PlaceTarget | null {
  const parts = rawLabel
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    return {
      name: parts[0],
      country: fallbackCountry.trim() || undefined,
    };
  }
  if (parts.length === 2) {
    return {
      name: parts[0],
      country: parts[1] || fallbackCountry.trim() || undefined,
    };
  }
  if (parts.length === 3) {
    return {
      name: parts[0],
      region: parts[1],
      country: parts[2] || fallbackCountry.trim() || undefined,
    };
  }
  return {
    name: parts[0],
    district: parts[1],
    region: parts[2],
    country: parts[parts.length - 1] || fallbackCountry.trim() || undefined,
  };
}

function mapPublicPlaceDoc(raw: Record<string, unknown>, id: string): PublicPlaceRecord {
  const altNames = Array.isArray(raw.alternateNames)
    ? raw.alternateNames
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 6)
        .map((x) => clamp(x.trim(), 120))
    : [];
  const rawPhoto = typeof raw.photoUrl === 'string' ? raw.photoUrl.trim().slice(0, 500) : '';
  const photoUrl = rawPhoto.startsWith('https://') ? rawPhoto : '';
  const rawApprover = typeof raw.approverEmail === 'string' ? raw.approverEmail.trim().toLowerCase() : '';
  return {
    id,
    name: clamp(String(raw.name || ''), 120),
    district: clamp(String(raw.district || ''), 120),
    region: clamp(String(raw.region || ''), 120),
    country: clamp(String(raw.country || ''), 100),
    summary: clamp(String(raw.summary || ''), 1200),
    photoUrl,
    alternateNames: altNames,
    approverEmail: rawApprover || INITIAL_PLACE_APPROVER_EMAIL,
    communityId: clamp(String(raw.communityId || ''), 128),
    spotlightEligible: raw.spotlightEligible === true,
    approvedByUid: clamp(String(raw.approvedByUid || ''), 128),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapPlaceFactDoc(raw: Record<string, unknown>, id: string): PlaceFactRecord {
  const cat = String(raw.category || 'overview') as PlaceFactCategory;
  const status = String(raw.status || 'pending') as PlaceFactStatus;
  const conf = String(raw.confidence || 'medium') as PlaceFactConfidence;
  return {
    id,
    placeId: clamp(String(raw.placeId || ''), 128),
    category: VALID_PLACE_FACT_CATEGORIES.includes(cat) ? cat : 'overview',
    title: clamp(String(raw.title || ''), 120),
    summary: clamp(String(raw.summary || ''), 1000),
    source: clamp(String(raw.source || ''), 200),
    licence: clamp(String(raw.licence || ''), 120),
    retrievedAt: clamp(String(raw.retrievedAt || ''), 40),
    confidence: ['high', 'medium', 'low'].includes(conf) ? conf : 'medium',
    trustLabel: normalizeTrustLabel(raw.trustLabel),
    verifiedByUid: clamp(String(raw.verifiedByUid || ''), 128),
    verifiedByName: clamp(String(raw.verifiedByName || ''), 120),
    correctionOfFactId: clamp(String(raw.correctionOfFactId || ''), 128),
    status: ['pending', 'approved', 'rejected'].includes(status) ? status : 'pending',
    submittedByUid: clamp(String(raw.submittedByUid || ''), 128),
    approvedByUid: clamp(String(raw.approvedByUid || ''), 128),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapPublicOpportunityDoc(raw: Record<string, unknown>, id: string): PublicOpportunityRecord {
  const ask = normalizeResourceAskType(raw.askType);
  return {
    id,
    communityId: clamp(String(raw.communityId || ''), 128),
    communityName: clamp(String(raw.communityName || ''), 140),
    resourceId: clamp(String(raw.resourceId || ''), 128),
    placeName: clamp(String(raw.placeName || ''), 120),
    district: clamp(String(raw.district || ''), 120),
    region: clamp(String(raw.region || ''), 120),
    country: clamp(String(raw.country || ''), 100),
    title: clamp(String(raw.title || ''), 160),
    description: clamp(String(raw.description || ''), 2500),
    askType: ask || 'needs_support',
    trustLabel: normalizeTrustLabel(raw.trustLabel),
    contactName: clamp(String(raw.contactName || ''), 120),
    contactDetails: clamp(String(raw.contactDetails || ''), 300),
    status: raw.status === 'archived' ? 'archived' : 'published',
    approvedByUid: clamp(String(raw.approvedByUid || ''), 128),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapOpportunityEnquiryDoc(raw: Record<string, unknown>, id: string): OpportunityEnquiryRecord {
  const persona = String(raw.persona || 'member') as OpportunityEnquiryPersona;
  const status = String(raw.status || 'sent') as OpportunityEnquiryStatus;
  return {
    id,
    communityId: clamp(String(raw.communityId || ''), 128),
    opportunityId: clamp(String(raw.opportunityId || ''), 128),
    opportunityTitle: clamp(String(raw.opportunityTitle || ''), 160),
    senderUid: clamp(String(raw.senderUid || ''), 128),
    senderName: clamp(String(raw.senderName || ''), 120),
    persona: ['member', 'diaspora', 'partner'].includes(persona) ? persona : 'member',
    note: clamp(String(raw.note || ''), 1000),
    status: ['sent', 'reviewed', 'closed'].includes(status) ? status : 'sent',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapDiscoverablePersonDoc(raw: Record<string, unknown>, id: string): DiscoverablePersonRecord {
  const toStrList = (v: unknown, max: number, itemMax: number): string[] =>
    Array.isArray(v)
      ? v
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, max)
          .map((x) => clamp(x.trim(), itemMax))
      : [];
  return {
    uid: id,
    displayName: clamp(String(raw.displayName || ''), 120),
    avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl.slice(0, 160000) : '',
    placeNames: toStrList(raw.placeNames, 10, 120),
    placeKeys: toStrList(raw.placeKeys, 10, 200),
    communityIds: toStrList(raw.communityIds, 10, 128),
    communityNames: toStrList(raw.communityNames, 10, 140),
    enabled: raw.enabled === true,
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapConnectionRequestDoc(raw: Record<string, unknown>, id: string): ConnectionRequestRecord {
  const status = String(raw.status || 'pending') as ConnectionRequestStatus;
  return {
    id,
    fromUid: clamp(String(raw.fromUid || ''), 128),
    fromName: clamp(String(raw.fromName || ''), 120),
    toUid: clamp(String(raw.toUid || ''), 128),
    toName: clamp(String(raw.toName || ''), 120),
    reason: clamp(String(raw.reason || ''), 160),
    message: typeof raw.message === 'string' ? clamp(raw.message, 280) : '',
    status: ['pending', 'accepted', 'declined', 'cancelled'].includes(status) ? status : 'pending',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapPersonConnectionDoc(raw: Record<string, unknown>, id: string): PersonConnectionRecord {
  const uidA = clamp(String(raw.uidA || ''), 128);
  const uidB = clamp(String(raw.uidB || ''), 128);
  return {
    id,
    memberUids: [uidA, uidB],
    uidA,
    nameA: clamp(String(raw.nameA || ''), 120),
    uidB,
    nameB: clamp(String(raw.nameB || ''), 120),
    requestId: clamp(String(raw.requestId || ''), 128),
    reason: clamp(String(raw.reason || ''), 160),
    createdAt: tsToIso(raw.createdAt),
  };
}

async function syncPublicOpportunityProjectionFs(
  approverUid: string,
  communityId: string,
  resource: CommunityResource,
): Promise<void> {
  if (resource.resourceKind !== 'opportunity' || resource.status !== 'published') return;
  const cleanCid = clamp(communityId, 128);
  const cleanRid = clamp(resource.id, 128);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanRid)) return;
  const commSnap = await getDoc(doc(db, 'communities', cleanCid)).catch(() => null);
  if (!commSnap || !commSnap.exists()) return;
  const comm = mapRelease2CommunityDoc(commSnap.data() as Record<string, unknown>, commSnap.id);
  const oppId = `${cleanCid}__${cleanRid}`.slice(0, 128);
  if (!isValidSafeDocId(oppId)) return;
  const oppRef = doc(db, 'publicOpportunities', oppId);
  const existingSnap = await getDoc(oppRef).catch(() => null);
  const placeName = clamp(comm.village || comm.district || comm.region || comm.name, 120);
  const askType = normalizeResourceAskType(resource.askType) || 'needs_support';
  const payload = {
    id: oppId,
    communityId: cleanCid,
    communityName: clamp(comm.name, 140),
    resourceId: cleanRid,
    placeName,
    district: clamp(comm.district || '', 120),
    region: clamp(comm.region || '', 120),
    country: clamp(comm.country || 'Unknown', 100),
    title: clamp(resource.title, 160),
    description: clamp(resource.description, 2500),
    askType,
    trustLabel: normalizeTrustLabel(resource.trustLabel),
    contactName: clamp(resource.contactName || '', 120),
    contactDetails: clamp(resource.contactDetails || '', 300),
    status: 'published' as const,
    approvedByUid: approverUid,
    updatedAt: serverTimestamp(),
  };
  if (existingSnap && existingSnap.exists()) {
    await updateDoc(oppRef, {
      communityName: payload.communityName,
      placeName: payload.placeName,
      district: payload.district,
      region: payload.region,
      country: payload.country,
      title: payload.title,
      description: payload.description,
      askType: payload.askType,
      trustLabel: payload.trustLabel,
      contactName: payload.contactName,
      contactDetails: payload.contactDetails,
      status: payload.status,
      approvedByUid: payload.approvedByUid,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(oppRef, {
      ...payload,
      createdAt: serverTimestamp(),
    });
  }
}

async function removePublicOpportunityProjectionFs(
  communityId: string,
  resourceId: string,
): Promise<void> {
  const oppId = `${clamp(communityId, 128)}__${clamp(resourceId, 128)}`.slice(0, 128);
  if (!isValidSafeDocId(oppId)) return;
  await deleteDoc(doc(db, 'publicOpportunities', oppId)).catch(() => undefined);
}

export async function listPublicPlacesFs(): Promise<PublicPlaceRecord[]> {
  requireVerifiedCurrentUser();
  try {
    const snap = await getDocs(query(collection(db, 'places'), limit(100)));
    return snap.docs.map((d) => mapPublicPlaceDoc(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'places');
    return [];
  }
}

export async function listPlaceFactsFs(placeId: string): Promise<PlaceFactRecord[]> {
  requireVerifiedCurrentUser();
  const cleanPid = clamp(placeId, 128);
  if (!isValidSafeDocId(cleanPid)) return [];
  try {
    const snap = await getDocs(
      query(
        collection(db, 'places', cleanPid, 'facts'),
        where('status', '==', 'approved'),
        limit(100),
      ),
    );
    return snap.docs.map((d) => mapPlaceFactDoc(d.data() as Record<string, unknown>, d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `places/${cleanPid}/facts`);
    return [];
  }
}

function buildDeterministicPlaceStubId(target: PlaceTarget): string {
  const parts = [target.name, target.region, target.country]
    .map((p) =>
      (p || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, ''),
    )
    .filter(Boolean);
  const slug = parts.join('_').slice(0, 96) || generateSafeId('plc');
  return `plc_${slug}`.slice(0, 120);
}

export async function ensurePlaceRecordForSubmissionFs(
  target: PlaceTarget,
): Promise<string> {
  requireVerifiedCurrentUser();
  if (target.placeId && isValidSafeDocId(target.placeId)) {
    const existingById = await getDoc(doc(db, 'places', target.placeId)).catch(() => null);
    if (existingById && existingById.exists()) return target.placeId;
  }

  const cleanName = clamp(target.name || '', 120);
  const cleanCountry = clamp(target.country || 'Unknown', 100) || 'Unknown';
  const cleanDistrict = clamp(target.district || '', 120);
  const cleanRegion = clamp(target.region || '', 120);
  if (!cleanName) {
    throw new Error('Place name is required.');
  }

  const existingPlaces = await listPublicPlacesFs().catch(() => [] as PublicPlaceRecord[]);
  const nameLower = cleanName.toLowerCase();
  const countryLower = (target.country || '').trim().toLowerCase();
  const matched =
    existingPlaces.find(
      (p) =>
        p.name.trim().toLowerCase() === nameLower &&
        (!countryLower || p.country.trim().toLowerCase() === countryLower),
    ) ||
    existingPlaces.find((p) =>
      p.alternateNames.some((alt) => alt.trim().toLowerCase() === nameLower),
    );
  if (matched) return matched.id;

  const stubId = buildDeterministicPlaceStubId({
    name: cleanName,
    region: cleanRegion || undefined,
    country: cleanCountry,
  });
  const placeRef = doc(db, 'places', stubId);
  const existingStub = await getDoc(placeRef).catch(() => null);
  if (existingStub && existingStub.exists()) return stubId;

  const payload = {
    id: stubId,
    name: cleanName,
    district: cleanDistrict,
    region: cleanRegion,
    country: cleanCountry,
    summary: '',
    photoUrl: '',
    alternateNames: [] as string[],
    approverEmail: INITIAL_PLACE_APPROVER_EMAIL,
    communityId: '',
    spotlightEligible: false,
    approvedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(placeRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, placeRef.path);
  }
  return stubId;
}

export async function submitPlaceFactFs(
  uid: string,
  placeId: string,
  input: {
    category: PlaceFactCategory;
    title?: string;
    summary: string;
    source?: string;
    licence?: string;
    retrievedAt?: string;
    confidence?: PlaceFactConfidence;
    trustLabel?: Exclude<CommunityTrustLabel, 'community_verified'> | CommunityTrustLabel;
    correctionOfFactId?: string;
  },
): Promise<PlaceFactRecord> {
  requireVerifiedCurrentUser();
  const cleanPid = clamp(placeId, 128);
  const cleanSummary = clamp(input.summary, 1000);
  if (!isValidSafeDocId(cleanPid) || !cleanSummary) {
    throw new Error('Enter a short fact or correction.');
  }
  const factId = generateSafeId('fact');
  const factRef = doc(db, 'places', cleanPid, 'facts', factId);
  const nowIso = new Date().toISOString();
  // Pending member submissions can never self-award "community_verified" (enforced by backend rules).
  const requestedTrust = normalizeTrustLabel(input.trustLabel || 'estimated');
  const safeTrust: CommunityTrustLabel =
    requestedTrust === 'community_verified' ? 'estimated' : requestedTrust;
  const conf: PlaceFactConfidence =
    input.confidence === 'high' || input.confidence === 'low' ? input.confidence : 'medium';
  const payload = {
    id: factId,
    placeId: cleanPid,
    category: VALID_PLACE_FACT_CATEGORIES.includes(input.category) ? input.category : 'overview',
    title: clamp(input.title || '', 120),
    summary: cleanSummary,
    source: clamp(input.source || '', 200),
    licence: clamp(input.licence || '', 120),
    retrievedAt: clamp(input.retrievedAt || nowIso.slice(0, 10), 40),
    confidence: conf,
    trustLabel: safeTrust,
    verifiedByUid: '',
    verifiedByName: '',
    correctionOfFactId: clamp(input.correctionOfFactId || '', 128),
    status: 'pending' as const,
    submittedByUid: uid,
    approvedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(factRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, factRef.path);
  }
  void recordEngagementMetricFs({ placeFactsPending: 1 }, { placeFactsSubmitted: 1 });
  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function reviewPlaceFactFs(
  uid: string,
  verifierName: string,
  placeId: string,
  factId: string,
  input: {
    decision: 'approve' | 'reject';
    awardCommunityVerified?: boolean;
    trustLabel?: CommunityTrustLabel;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanPid = clamp(placeId, 128);
  const cleanFid = clamp(factId, 128);
  if (!isValidSafeDocId(cleanPid) || !isValidSafeDocId(cleanFid)) {
    throw new Error('Invalid place fact reference.');
  }
  const factRef = doc(db, 'places', cleanPid, 'facts', cleanFid);
  const isApprove = input.decision === 'approve';
  const nextTrust: CommunityTrustLabel =
    isApprove && input.awardCommunityVerified
      ? 'community_verified'
      : input.trustLabel && input.trustLabel !== 'community_verified'
        ? input.trustLabel
        : 'open_data';
  const cleanVerifierName = clamp(verifierName || auth.currentUser?.displayName || 'Place Approver', 120);
  try {
    await updateDoc(factRef, {
      status: isApprove ? 'approved' : 'rejected',
      trustLabel: isApprove ? nextTrust : 'estimated',
      verifiedByUid: isApprove && nextTrust === 'community_verified' ? uid : '',
      verifiedByName: isApprove && nextTrust === 'community_verified' ? cleanVerifierName : '',
      approvedByUid: isApprove ? uid : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, factRef.path);
  }
}

export async function connectUserFromHereFs(
  uid: string,
  target: PlaceTarget,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanName = clamp(target.name || '', 120);
  const cleanCountry = clamp(target.country || 'Unknown', 100);
  if (!cleanName) {
    throw new Error('Place name is required.');
  }
  await addPlaceConnectionFs(uid, {
    name: cleanName,
    country: cleanCountry,
    stateRegion: target.region ? clamp(target.region, 120) : undefined,
    districtLga: target.district ? clamp(target.district, 120) : undefined,
    villageLocality: cleanName,
    placeType: 'geographic_place',
    connectionType: 'origin',
    isCurrent: false,
    visibility: 'private',
  });
}

export async function getPlacePageDataFs(
  uid: string,
  target: PlaceTarget,
): Promise<PlacePageData> {
  requireVerifiedCurrentUser();
  const [
    publicPlaces,
    communities,
    myMemberships,
    userPlaces,
    publicOpps,
    discoverableSnap,
    myBlocked,
    isPlatformAdmin,
  ] = await Promise.all([
    listPublicPlacesFs().catch(() => [] as PublicPlaceRecord[]),
    searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
    listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
    getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
    listPublicOpportunitiesFs().catch(() => [] as PublicOpportunityRecord[]),
    getDocs(query(collection(db, 'discoverablePeople'), where('enabled', '==', true), limit(100))).catch(
      () => null,
    ),
    listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
    isCurrentUserPlatformAdminFs(auth.currentUser),
  ]);

  const targetNameNorm = (target.name || '').trim().toLowerCase();
  const targetCountryNorm = (target.country || '').trim().toLowerCase();

  // Resolve matching public place document (by explicit placeId, or by normalized name + country/name)
  let matchedPlace: PublicPlaceRecord | null = null;
  if (target.placeId) {
    matchedPlace = publicPlaces.find((p) => p.id === target.placeId) || null;
  }
  if (!matchedPlace && targetNameNorm) {
    matchedPlace =
      publicPlaces.find(
        (p) =>
          p.name.trim().toLowerCase() === targetNameNorm &&
          (!targetCountryNorm || p.country.trim().toLowerCase() === targetCountryNorm),
      ) ||
      publicPlaces.find((p) =>
        p.alternateNames.some((alt) => alt.trim().toLowerCase() === targetNameNorm),
      ) ||
      null;
  }

  const displayName = matchedPlace?.name || target.name.trim();
  const district = matchedPlace?.district || (target.district || '').trim();
  const region = matchedPlace?.region || (target.region || '').trim();
  const country = matchedPlace?.country || (target.country || '').trim();
  const nameLower = displayName.toLowerCase();
  const countryLower = country.toLowerCase();

  // Resolve ONE linked community
  const preferredCid = matchedPlace?.communityId || target.communityId || '';
  let matchedCommunity: CommunityDiscovery | null = null;
  if (preferredCid) {
    matchedCommunity = communities.find((c) => c.communityId === preferredCid) || null;
  }
  if (!matchedCommunity && nameLower) {
    matchedCommunity =
      communities.find((c) => {
        const cNames = [c.village, c.district, c.name]
          .map((x) => (x || '').trim().toLowerCase())
          .filter(Boolean);
        const nameHit = cNames.some((cn) => cn === nameLower || cn.includes(nameLower));
        const countryHit = !countryLower || (c.country || '').trim().toLowerCase() === countryLower;
        return nameHit && countryHit;
      }) || null;
  }

  const membershipMatch = matchedCommunity
    ? myMemberships.find((m) => m.communityId === matchedCommunity!.communityId) || null
    : null;
  const membershipStatus = membershipMatch?.membership.status ?? null;
  const isLinkedCommunitySteward = Boolean(
    membershipMatch &&
      membershipMatch.membership.status === 'confirmed' &&
      membershipMatch.isSteward,
  );

  // Per-place approver check (data-driven from place.approverEmail + single-source platform admin)
  const myEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const isPlaceApprover = Boolean(
    isPlatformAdmin ||
      (matchedPlace?.approverEmail &&
        myEmail &&
        matchedPlace.approverEmail.trim().toLowerCase() === myEmail),
  );

  // Load facts if public place doc exists
  let approvedFacts: PlaceFactRecord[] = [];
  let myPendingFacts: PlaceFactRecord[] = [];
  let pendingReviewFacts: PlaceFactRecord[] = [];
  if (matchedPlace) {
    const [approvedRes, myOwnSnap, reviewSnap] = await Promise.all([
      listPlaceFactsFs(matchedPlace.id).catch(() => [] as PlaceFactRecord[]),
      getDocs(
        query(
          collection(db, 'places', matchedPlace.id, 'facts'),
          where('submittedByUid', '==', uid),
          limit(50),
        ),
      ).catch(() => null),
      isPlaceApprover || isLinkedCommunitySteward
        ? getDocs(
            query(
              collection(db, 'places', matchedPlace.id, 'facts'),
              where('status', '==', 'pending'),
              limit(50),
            ),
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    approvedFacts = approvedRes;
    if (myOwnSnap) {
      myPendingFacts = myOwnSnap.docs
        .map((d) => mapPlaceFactDoc(d.data() as Record<string, unknown>, d.id))
        .filter((f) => f.status === 'pending');
    }
    if (reviewSnap) {
      pendingReviewFacts = reviewSnap.docs
        .map((d) => mapPlaceFactDoc(d.data() as Record<string, unknown>, d.id))
        .filter((f) => {
          const isSens = f.category === 'land_resources' || f.category === 'leadership';
          return isSens ? isPlaceApprover : isPlaceApprover || isLinkedCommunitySteward;
        });
    }
  }

  // Filter published opportunities belonging to this place or its linked community
  const opportunities = publicOpps.filter((opp) => {
    if (matchedCommunity && opp.communityId === matchedCommunity.communityId) return true;
    const oppPlace = opp.placeName.trim().toLowerCase();
    const oppCountry = opp.country.trim().toLowerCase();
    return Boolean(
      nameLower &&
        oppPlace === nameLower &&
        (!countryLower || !oppCountry || oppCountry === countryLower),
    );
  });

  // Opt-in discoverable people connected to this place
  const allDiscoverable: DiscoverablePersonRecord[] = discoverableSnap
    ? discoverableSnap.docs.map((d) =>
        mapDiscoverablePersonDoc(d.data() as Record<string, unknown>, d.id),
      )
    : [];
  const blockedUids = new Set<string>(
    myBlocked.map((b) => b.blockedUid).filter((id): id is string => Boolean(id)),
  );
  const placeKey = countryLower ? normalizeDiscoverPlaceKey(displayName, country) : '';
  const peopleFromHere = allDiscoverable.filter((person) => {
    if (!person.enabled) return false;
    if (person.uid === uid || blockedUids.has(person.uid)) return false;
    if (placeKey && person.placeKeys.some((k) => k.toLowerCase() === placeKey)) return true;
    if (nameLower && person.placeNames.some((n) => n.trim().toLowerCase() === nameLower)) return true;
    if (matchedCommunity && person.communityIds.includes(matchedCommunity.communityId)) return true;
    return false;
  });

  // Check if the current user is already connected to this place
  const userPlaceConnection =
    userPlaces.find((up) => {
      const candidates = [up.name, up.villageLocality, up.townCity]
        .map((x) => (x || '').trim().toLowerCase())
        .filter(Boolean);
      const nameHit = Boolean(nameLower && candidates.includes(nameLower));
      const countryHit =
        !countryLower || !up.country || up.country.trim().toLowerCase() === countryLower;
      return nameHit && countryHit;
    }) || null;

  return {
    place: matchedPlace,
    displayName,
    district,
    region,
    country,
    approvedFacts,
    myPendingFacts,
    pendingReviewFacts,
    community: matchedCommunity,
    membershipStatus,
    peopleFromHere,
    opportunities,
    isUserFromHere: Boolean(userPlaceConnection),
    userPlaceConnection,
    isPlaceApprover,
    isLinkedCommunitySteward,
    minGroupSize: DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
  };
}

export async function listPublicOpportunitiesFs(): Promise<PublicOpportunityRecord[]> {
  requireVerifiedCurrentUser();
  try {
    const snap = await getDocs(
      query(
        collection(db, 'publicOpportunities'),
        where('status', '==', 'published'),
        limit(100),
      ),
    );
    return snap.docs
      .map((d) => mapPublicOpportunityDoc(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'publicOpportunities');
    return [];
  }
}

export async function submitOpportunityEnquiryFs(
  uid: string,
  input: {
    communityId: string;
    opportunityId: string;
    opportunityTitle: string;
    persona: OpportunityEnquiryPersona;
    note?: string;
  },
): Promise<OpportunityEnquiryRecord> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(input.communityId, 128);
  const cleanOppId = clamp(input.opportunityId, 128);
  const cleanTitle = clamp(input.opportunityTitle, 160);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanOppId) || !cleanTitle) {
    throw new Error('Invalid opportunity details.');
  }
  const userSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  const userRaw = userSnap && userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : null;
  const senderName =
    clamp(
      String(
        userRaw?.displayName ||
          [userRaw?.firstName, userRaw?.lastName].filter(Boolean).join(' ') ||
          auth.currentUser?.displayName ||
          'GeoSmart Member',
      ),
      120,
    ) || 'GeoSmart Member';

  const enquiryId = generateSafeId('enq');
  const enqRef = doc(db, 'communities', cleanCid, 'opportunityEnquiries', enquiryId);
  const nowIso = new Date().toISOString();
  const payload = {
    id: enquiryId,
    communityId: cleanCid,
    opportunityId: cleanOppId,
    opportunityTitle: cleanTitle,
    senderUid: uid,
    senderName,
    persona: input.persona,
    note: clamp(input.note || '', 1000),
    status: 'sent' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(enqRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, enqRef.path);
  }
  void recordEngagementMetricFs({ opportunityEnquiries: 1 });
  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function getSuggestMeToPeopleFs(uid: string): Promise<boolean> {
  requireVerifiedCurrentUser();
  const userSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  if (!userSnap || !userSnap.exists()) return false;
  return (userSnap.data() as Record<string, unknown>).suggestMeToPeople === true;
}

export async function syncMyDiscoverablePersonFs(uid: string, enabledOverride?: boolean): Promise<void> {
  requireVerifiedCurrentUser();
  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef).catch(() => null);
  if (!userSnap || !userSnap.exists()) return;
  const raw = userSnap.data() as Record<string, unknown>;
  const enabled = typeof enabledOverride === 'boolean' ? enabledOverride : raw.suggestMeToPeople === true;
  const indexRef = doc(db, 'discoverablePeople', uid);

  if (!enabled) {
    await deleteDoc(indexRef).catch(() => undefined);
    return;
  }

  const [places, memberships, fieldVisDocs] = await Promise.all([
    getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
    listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
    listOwnerSubcollection<UserFieldVisibilityDoc>(uid, 'fieldVisibility').catch(
      () => [] as UserFieldVisibilityDoc[],
    ),
  ]);

  const effectiveFv = mergeFieldVisibilityFromSubcollectionAndLegacy(
    fieldVisDocs,
    raw.fieldVisibility as Partial<PersonProfileFieldVisibilityMap> | undefined,
    raw.visibility as VisibilitySetting | undefined,
  );

  const placeNames: string[] = [];
  const placeKeys: string[] = [];
  const seenKeys = new Set<string>();
  for (const p of places) {
    const name = clamp(p.villageLocality || p.townCity || p.name, 120);
    const key = clamp(normalizeDiscoverPlaceKey(name, p.country), 200);
    if (!name || !key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    placeNames.push(name);
    placeKeys.push(key);
    if (placeNames.length >= 10) break;
  }

  const communityIds: string[] = [];
  const communityNames: string[] = [];
  for (const m of memberships) {
    if (m.membership.status !== 'confirmed') continue;
    const cid = clamp(m.communityId, 128);
    const cname = clamp(m.community?.name || m.discovery.name, 140);
    if (!cid || !cname) continue;
    communityIds.push(cid);
    communityNames.push(cname);
    if (communityIds.length >= 10) break;
  }

  const displayName =
    clamp(
      String(
        raw.displayName ||
          [raw.firstName, raw.lastName].filter(Boolean).join(' ') ||
          auth.currentUser?.displayName ||
          'GeoSmart Member',
      ),
      120,
    ) || 'GeoSmart Member';

  const rawAvatar = typeof raw.avatarUrl === 'string' ? raw.avatarUrl.slice(0, 160000) : '';
  const avatarUrl =
    effectiveFv.photo === 'community' && isValidAvatarUrlString(rawAvatar) ? rawAvatar : '';

  const payload = {
    uid,
    displayName,
    avatarUrl,
    placeNames,
    placeKeys,
    communityIds,
    communityNames,
    enabled: true,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(indexRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, indexRef.path);
  }
}

export async function setSuggestMeToPeopleFs(uid: string, enabled: boolean): Promise<void> {
  requireVerifiedCurrentUser();
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      suggestMeToPeople: enabled === true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userRef.path);
  }
  await syncMyDiscoverablePersonFs(uid, enabled === true);
}

export async function listMyConnectionLabelsFs(
  uid: string,
): Promise<Record<string, ConnectionLabelType>> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid)) return {};
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'connectionLabels'), limit(200)),
    );
    const out: Record<string, ConnectionLabelType> = {};
    for (const d of snap.docs) {
      const raw = d.data() as Record<string, unknown>;
      const lbl = raw.label;
      if (lbl === 'friend' || lbl === 'colleague' || lbl === 'neighbour' || lbl === 'other') {
        out[d.id] = lbl;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function getMyConnectionLabelFs(
  uid: string,
  otherUid: string,
): Promise<ConnectionLabelType | null> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid) || !isValidSafeDocId(otherUid)) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'connectionLabels', otherUid));
    if (!snap.exists()) return null;
    const lbl = (snap.data() as Record<string, unknown>).label;
    return lbl === 'friend' || lbl === 'colleague' || lbl === 'neighbour' || lbl === 'other'
      ? lbl
      : null;
  } catch {
    return null;
  }
}

export async function setMyConnectionLabelFs(
  uid: string,
  otherUid: string,
  label: ConnectionLabelType | null,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanOther = clamp(otherUid, 128);
  if (!isValidSafeDocId(uid) || !isValidSafeDocId(cleanOther) || cleanOther === uid) return;
  const ref = doc(db, 'users', uid, 'connectionLabels', cleanOther);
  if (!label) {
    try {
      await deleteDoc(ref);
    } catch {
      // ignore missing doc
    }
    return;
  }
  try {
    await setDoc(ref, {
      ownerUid: uid,
      otherUid: cleanOther,
      label,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ref.path);
  }
}

export async function listMyConnectionsFs(uid: string): Promise<PersonConnectionRecord[]> {
  requireVerifiedCurrentUser();
  try {
    const [snap, myFamily] = await Promise.all([
      getDocs(
        query(
          collection(db, 'connections'),
          where('memberUids', 'array-contains', uid),
          limit(100),
        ),
      ),
      getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
    ]);
    const familyUids = new Set<string>(
      myFamily
        .map((m) => m.linkedUid)
        .filter((id): id is string => typeof id === 'string' && Boolean(id)),
    );
    return snap.docs
      .map((d) => mapPersonConnectionDoc(d.data() as Record<string, unknown>, d.id))
      .filter((conn) => {
        const otherUid = conn.uidA === uid ? conn.uidB : conn.uidA;
        return !familyUids.has(otherUid);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'connections');
    return [];
  }
}

export async function listEnrichedConnectionsFs(uid: string): Promise<EnrichedConnectionItem[]> {
  requireVerifiedCurrentUser();
  const [conns, labelsMap] = await Promise.all([
    listMyConnectionsFs(uid),
    listMyConnectionLabelsFs(uid),
  ]);
  if (conns.length === 0) return [];

  const enriched = await Promise.all(
    conns.map(async (connection): Promise<EnrichedConnectionItem> => {
      const otherUid = connection.uidA === uid ? connection.uidB : connection.uidA;
      const otherName = connection.uidA === uid ? connection.nameB : connection.nameA;
      let avatarUrl = '';
      let placeName = '';

      if (isValidSafeDocId(otherUid)) {
        const [headSnap, photoSecSnap, discSnap] = await Promise.all([
          getDoc(doc(db, 'profileSections', otherUid)).catch(() => null),
          getDoc(doc(db, 'profileSections', otherUid, 'sections', 'photo')).catch(() => null),
          getDoc(doc(db, 'discoverablePeople', otherUid)).catch(() => null),
        ]);
        if (headSnap && headSnap.exists()) {
          const hd = headSnap.data() as Record<string, unknown>;
          if (typeof hd.avatarUrl === 'string') avatarUrl = hd.avatarUrl;
          if (typeof hd.placeOfOriginName === 'string') placeName = hd.placeOfOriginName;
        }
        if (!avatarUrl && photoSecSnap && photoSecSnap.exists()) {
          const pd = photoSecSnap.data() as Record<string, unknown>;
          const photoSecUrl =
            typeof pd.bio === 'string' && pd.bio
              ? pd.bio
              : typeof pd.avatarUrl === 'string'
                ? pd.avatarUrl
                : '';
          if (pd.audience !== 'only_me' && photoSecUrl && isValidAvatarUrlString(photoSecUrl)) {
            avatarUrl = photoSecUrl;
          }
        }
        if ((!avatarUrl || !placeName) && discSnap && discSnap.exists()) {
          const dd = discSnap.data() as Record<string, unknown>;
          if (!avatarUrl && typeof dd.avatarUrl === 'string') avatarUrl = dd.avatarUrl;
          if (!placeName && Array.isArray(dd.placeNames) && typeof dd.placeNames[0] === 'string') {
            placeName = dd.placeNames[0];
          }
        }
      }

      return {
        connection,
        otherUid,
        otherName,
        avatarUrl,
        placeName,
        label: labelsMap[otherUid] ?? null,
      };
    }),
  );

  return enriched;
}

export async function listMyConnectionRequestsFs(uid: string): Promise<{
  incoming: ConnectionRequestRecord[];
  outgoing: ConnectionRequestRecord[];
}> {
  requireVerifiedCurrentUser();
  try {
    const [inSnap, outSnap, ignoredSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'connectionRequests'), where('toUid', '==', uid), limit(100)),
      ),
      getDocs(
        query(collection(db, 'connectionRequests'), where('fromUid', '==', uid), limit(100)),
      ),
      getDocs(
        query(collection(db, 'users', uid, 'ignoredConnectionRequests'), limit(200)),
      ).catch(() => null),
    ]);
    const ignoredIds = new Set<string>(ignoredSnap ? ignoredSnap.docs.map((d) => d.id) : []);

    return {
      incoming: inSnap.docs
        .map((d) => mapConnectionRequestDoc(d.data() as Record<string, unknown>, d.id))
        .filter((r) => !ignoredIds.has(r.id) && r.status !== 'declined')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      outgoing: outSnap.docs
        .map((d) => mapConnectionRequestDoc(d.data() as Record<string, unknown>, d.id))
        // Senders are never told if a recipient silently ignored or declined a request
        .map((r) => (r.status === 'declined' ? { ...r, status: 'pending' as const } : r))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'connectionRequests');
    return { incoming: [], outgoing: [] };
  }
}

async function getSharedBranchFamilyLinksFs(
  uid: string,
): Promise<Map<string, { ownerName: string; branchLabel: string }>> {
  const result = new Map<string, { ownerName: string; branchLabel: string }>();
  const addLink = (targetUid: string | undefined | null, ownerName: string, branchLabel: string) => {
    const clean = (targetUid || '').trim();
    if (!clean || clean === uid || !isValidSafeDocId(clean)) return;
    if (!result.has(clean)) {
      result.set(clean, {
        ownerName: ownerName.trim() || 'Family',
        branchLabel: branchLabel.trim() || 'Shared Family Branch',
      });
    }
  };

  const [sharedWithMe, ownedBranchesSnap] = await Promise.all([
    getBranchesSharedWithMeFs(uid).catch(() => [] as SharedBranchSummary[]),
    getDocs(query(collection(db, 'sharedBranches'), where('ownerUid', '==', uid))).catch(() => null),
  ]);

  for (const branch of sharedWithMe) {
    addLink(branch.ownerUid, branch.ownerName, branch.branchLabel);
    for (const vUid of branch.viewerUids || []) {
      addLink(vUid, branch.ownerName, branch.branchLabel);
    }
    for (const member of branch.members) {
      if (member.linkedUid) {
        addLink(member.linkedUid, branch.ownerName, branch.branchLabel);
      }
    }
  }

  if (ownedBranchesSnap) {
    await Promise.all(
      ownedBranchesSnap.docs.map(async (bDoc) => {
        const b = bDoc.data() as SharedBranchDoc;
        const ownerName = b.ownerName || 'Your family';
        const branchLabel = b.branchLabel || 'Shared Family Branch';
        for (const vUid of b.viewerUids || []) {
          addLink(vUid, ownerName, branchLabel);
        }
        const branchKey = b.id || bDoc.id;
        try {
          const memSnap = await getDocs(collection(db, 'sharedBranches', branchKey, 'members'));
          for (const d of memSnap.docs) {
            const m = d.data() as SharedBranchMemberDoc;
            if (m.linkedUid) {
              addLink(m.linkedUid, ownerName, branchLabel);
            }
          }
        } catch {
          // Ignore unreadable branch members
        }
      }),
    );
  }

  return result;
}

export async function listPeopleYouMayKnowFs(uid: string): Promise<PeopleSuggestionItem[]> {
  requireVerifiedCurrentUser();
  const [
    myPlaces,
    myMemberships,
    myFamily,
    sharedBranchFamily,
    myBlocked,
    myConnections,
    myRequests,
    dismissedSnap,
    candidatesSnap,
  ] = await Promise.all([
    getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
    listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
    getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
    getSharedBranchFamilyLinksFs(uid).catch(
      () => new Map<string, { ownerName: string; branchLabel: string }>(),
    ),
    listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
    listMyConnectionsFs(uid).catch(() => [] as PersonConnectionRecord[]),
    listMyConnectionRequestsFs(uid).catch(() => ({
      incoming: [] as ConnectionRequestRecord[],
      outgoing: [] as ConnectionRequestRecord[],
    })),
    getDocs(query(collection(db, 'users', uid, 'dismissedSuggestions'), limit(200))).catch(() => null),
    getDocs(
      query(collection(db, 'discoverablePeople'), where('enabled', '==', true), limit(100)),
    ).catch(() => null),
  ]);

  if (!candidatesSnap) return [];

  const excluded = new Set<string>([uid]);
  for (const fm of myFamily) {
    if (fm.linkedUid) excluded.add(fm.linkedUid);
  }
  for (const sharedUid of sharedBranchFamily.keys()) {
    excluded.add(sharedUid);
  }
  for (const b of myBlocked) {
    if (b.blockedUid) excluded.add(b.blockedUid);
  }
  for (const c of myConnections) {
    excluded.add(c.uidA);
    excluded.add(c.uidB);
  }
  for (const r of [...myRequests.incoming, ...myRequests.outgoing]) {
    if (r.status === 'pending' || r.status === 'accepted') {
      excluded.add(r.fromUid);
      excluded.add(r.toUid);
    }
  }
  if (dismissedSnap) {
    for (const d of dismissedSnap.docs) excluded.add(d.id);
  }

  const myPlaceKeyToName = new Map<string, string>();
  for (const p of myPlaces) {
    const pname = (p.villageLocality || p.townCity || p.name).trim();
    const key = normalizeDiscoverPlaceKey(pname, p.country);
    if (pname && key) myPlaceKeyToName.set(key, pname);
  }

  const myCommIdToName = new Map<string, string>();
  for (const m of myMemberships) {
    if (m.membership.status === 'confirmed') {
      myCommIdToName.set(m.communityId, m.community?.name || m.discovery.name);
    }
  }

  const suggestions: PeopleSuggestionItem[] = [];
  for (const docSnap of candidatesSnap.docs) {
    const cand = mapDiscoverablePersonDoc(docSnap.data() as Record<string, unknown>, docSnap.id);
    if (!cand.enabled || excluded.has(cand.uid)) continue;

    // Only match on shared places or shared active communities (never phone contacts)
    let matchedReason = '';
    let sharedType: 'place' | 'community' | 'mutual' = 'place';

    for (let i = 0; i < cand.placeKeys.length; i += 1) {
      const sharedPlaceName = myPlaceKeyToName.get(cand.placeKeys[i]);
      if (sharedPlaceName) {
        matchedReason = `Also connected to ${sharedPlaceName}`;
        sharedType = 'place';
        break;
      }
    }

    if (!matchedReason) {
      for (let i = 0; i < cand.communityIds.length; i += 1) {
        const sharedCommName = myCommIdToName.get(cand.communityIds[i]);
        if (sharedCommName) {
          matchedReason = `Also in ${sharedCommName}`;
          sharedType = 'community';
          break;
        }
      }
    }

    if (!matchedReason) continue;

    suggestions.push({
      uid: cand.uid,
      displayName: cand.displayName,
      avatarUrl: cand.avatarUrl,
      reason: matchedReason,
      sharedType,
    });
  }

  return suggestions.slice(0, 20);
}

export async function dismissPersonSuggestionFs(uid: string, targetUid: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanTarget = clamp(targetUid, 128);
  if (!isValidSafeDocId(cleanTarget) || cleanTarget === uid) return;
  const ref = doc(db, 'users', uid, 'dismissedSuggestions', cleanTarget);
  try {
    await setDoc(ref, {
      id: cleanTarget,
      ownerUid: uid,
      targetUid: cleanTarget,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }
}

export async function sendConnectionRequestFs(
  uid: string,
  targetUid: string,
  targetName: string,
  reason: string,
  options?: {
    message?: string;
    label?: ConnectionLabelType | null;
  },
): Promise<ConnectionRequestRecord> {
  requireVerifiedCurrentUser();
  const cleanTarget = clamp(targetUid, 128);
  const cleanTargetName = clamp(targetName, 120) || 'GeoSmart Member';
  const cleanReason = clamp(reason, 160) || 'Suggested on Discover';
  const cleanMessage = clamp(options?.message || '', 280);
  if (!isValidSafeDocId(cleanTarget) || cleanTarget === uid) {
    throw new Error('Invalid person selected.');
  }
  const userSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  const userRaw = userSnap && userSnap.exists() ? (userSnap.data() as Record<string, unknown>) : null;
  const fromName =
    clamp(
      String(
        userRaw?.displayName ||
          [userRaw?.firstName, userRaw?.lastName].filter(Boolean).join(' ') ||
          auth.currentUser?.displayName ||
          'GeoSmart Member',
      ),
      120,
    ) || 'GeoSmart Member';

  const requestId = `${uid}__${cleanTarget}`;
  const reqRef = doc(db, 'connectionRequests', requestId);
  const existingSnap = await getDoc(reqRef).catch(() => null);
  const nowIso = new Date().toISOString();

  if (
    existingSnap &&
    existingSnap.exists() &&
    (existingSnap.data() as Record<string, unknown>).status === 'cancelled'
  ) {
    try {
      await updateDoc(reqRef, {
        reason: cleanReason,
        message: cleanMessage,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, reqRef.path);
    }
  } else {
    const payload = cleanMessage
      ? {
          id: requestId,
          fromUid: uid,
          fromName,
          toUid: cleanTarget,
          toName: cleanTargetName,
          reason: cleanReason,
          message: cleanMessage,
          status: 'pending' as const,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      : {
          id: requestId,
          fromUid: uid,
          fromName,
          toUid: cleanTarget,
          toName: cleanTargetName,
          reason: cleanReason,
          status: 'pending' as const,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
    try {
      await setDoc(reqRef, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, reqRef.path);
    }
  }

  // Save optional private "How do you know them?" label strictly in owner's private subcollection
  if (options?.label) {
    await setMyConnectionLabelFs(uid, cleanTarget, options.label).catch(() => undefined);
  }
  void recordEngagementMetricFs({ connectionRequestsSent: 1 });

  return {
    id: requestId,
    fromUid: uid,
    fromName,
    toUid: cleanTarget,
    toName: cleanTargetName,
    reason: cleanReason,
    message: cleanMessage,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function ignoreConnectionRequestFs(
  uid: string,
  requestId: string,
  fromUid: string,
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanReqId = clamp(requestId, 128);
  const cleanFromUid = clamp(fromUid, 128);
  if (!isValidSafeDocId(uid) || !isValidSafeDocId(cleanReqId) || !isValidSafeDocId(cleanFromUid)) {
    throw new Error('Invalid connection request.');
  }
  const ref = doc(db, 'users', uid, 'ignoredConnectionRequests', cleanReqId);
  try {
    await setDoc(ref, {
      ownerUid: uid,
      requestId: cleanReqId,
      fromUid: cleanFromUid,
      ignoredAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }
}

export async function respondToConnectionRequestFs(
  uid: string,
  requestId: string,
  decision: 'accept' | 'decline',
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanReqId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanReqId)) {
    throw new Error('Invalid connection request.');
  }
  const reqRef = doc(db, 'connectionRequests', cleanReqId);
  const snap = await getDoc(reqRef).catch((err) => handleFirestoreError(err, OperationType.GET, reqRef.path));
  if (!snap.exists()) {
    throw new Error('This connection request no longer exists.');
  }
  const req = mapConnectionRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  if (req.toUid !== uid || req.status !== 'pending') {
    throw new Error('You cannot respond to this connection request.');
  }

  if (decision === 'decline') {
    // Silent ignore: record privately for recipient without updating shared request so sender is never told
    await ignoreConnectionRequestFs(uid, cleanReqId, req.fromUid);
    return;
  }

  const isFromFirst = req.fromUid < req.toUid;
  const uidA = isFromFirst ? req.fromUid : req.toUid;
  const nameA = isFromFirst ? req.fromName : req.toName;
  const uidB = isFromFirst ? req.toUid : req.fromUid;
  const nameB = isFromFirst ? req.toName : req.fromName;
  const pairId = `${uidA}__${uidB}`;
  const connRef = doc(db, 'connections', pairId);

  const batch = writeBatch(db);
  batch.update(reqRef, {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
  batch.set(connRef, {
    id: pairId,
    memberUids: [uidA, uidB],
    uidA,
    nameA,
    uidB,
    nameB,
    requestId: cleanReqId,
    reason: req.reason,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, connRef.path);
  }
  void recordEngagementMetricFs({ connectionsActive: 1 }, { connectionsActive: 1 });

  // Clear any prior silent-ignore marker if recipient later accepted from profile
  await deleteDoc(doc(db, 'users', uid, 'ignoredConnectionRequests', cleanReqId)).catch(() => undefined);
}

export async function cancelConnectionRequestFs(uid: string, requestId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanReqId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanReqId)) return;
  const reqRef = doc(db, 'connectionRequests', cleanReqId);
  try {
    await updateDoc(reqRef, {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, reqRef.path);
  }
}

export async function removeConnectionFs(uid: string, pairId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanPairId = clamp(pairId, 128);
  if (!isValidSafeDocId(cleanPairId)) return;
  const connRef = doc(db, 'connections', cleanPairId);
  try {
    await deleteDoc(connRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, connRef.path);
  }
  void recordEngagementMetricFs({ connectionsActive: -1 });
}

export async function moveSuggestedPersonToFamilyFs(
  uid: string,
  input: {
    targetUid: string;
    displayName: string;
    relationshipType: RelationshipType;
    placeName?: string;
    placeCountry?: string;
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanTarget = clamp(input.targetUid, 128);
  if (!isValidSafeDocId(cleanTarget) || cleanTarget === uid) {
    throw new Error('Invalid person selected.');
  }
  const parts = input.displayName.trim().split(/\s+/).filter(Boolean);
  const firstName = clamp(parts[0] || 'Family', 80);
  const lastName = clamp(parts.slice(1).join(' ') || 'Member', 80);

  const existingFamily = await listOwnerSubcollection<FamilyMemberDoc>(uid, 'familyMembers').catch(
    () => [] as FamilyMemberDoc[],
  );
  const normFirst = firstName.trim().toLowerCase();
  const normLast = lastName.trim().toLowerCase();
  const alreadyInTree = existingFamily.some(
    (m) =>
      m.linkedUid === cleanTarget ||
      (m.isLiving !== false &&
        !m.linkedUid &&
        (m.firstName || '').trim().toLowerCase() === normFirst &&
        (m.lastName || '').trim().toLowerCase() === normLast),
  );

  if (!alreadyInTree) {
    await addFamilyMemberFs(uid, {
      firstName,
      lastName,
      relationshipType: input.relationshipType,
      isLiving: true,
      notes: 'Confirmed as relative from GeoSmart suggestions.',
      originPlace: input.placeName
        ? { name: input.placeName, country: input.placeCountry || '' }
        : undefined,
    });
  }

  // Remove from suggestions and any non-relative connection / pending request
  await dismissPersonSuggestionFs(uid, cleanTarget).catch(() => undefined);

  const pairId = uid < cleanTarget ? `${uid}__${cleanTarget}` : `${cleanTarget}__${uid}`;
  await removeConnectionFs(uid, pairId).catch(() => undefined);

  const outReqId = `${uid}__${cleanTarget}`;
  await cancelConnectionRequestFs(uid, outReqId).catch(() => undefined);

  const inReqId = `${cleanTarget}__${uid}`;
  await ignoreConnectionRequestFs(uid, inReqId, cleanTarget).catch(() => undefined);

  await setMyConnectionLabelFs(uid, cleanTarget, null).catch(() => undefined);
}

// ============================================================================
// Profile Sections & Per-Section Backend Audience Enforcement
// ============================================================================

const VALID_PROFILE_SECTION_KEYS: ProfileSectionKey[] = [
  'about',
  'places',
  'family',
  'connections',
  'communities',
  'traits',
  'highlights',
];

const VALID_PROFILE_AUDIENCES: ProfileAudienceLevel[] = [
  'everyone',
  'family_and_connections',
  'family',
  'only_me',
];

function sanitizeProfileAudience(
  raw: unknown,
  fallback: ProfileAudienceLevel = 'family',
): ProfileAudienceLevel {
  return typeof raw === 'string' &&
    VALID_PROFILE_AUDIENCES.includes(raw as ProfileAudienceLevel)
    ? (raw as ProfileAudienceLevel)
    : fallback;
}

function sanitizeProfileVerification(raw: unknown): ProfileVerificationStatus {
  if (raw === 'verified' || raw === 'pending' || raw === 'unverified') return raw;
  return 'unverified';
}

function mapProfileSectionHeaderDoc(
  data: Record<string, unknown>,
  uid: string,
): ProfileSectionHeader {
  return {
    uid: typeof data.uid === 'string' && data.uid ? data.uid : uid,
    displayName: typeof data.displayName === 'string' ? data.displayName : 'GeoSmart Member',
    tagline: typeof data.tagline === 'string' ? data.tagline : '',
    avatarUrl: typeof data.avatarUrl === 'string' ? data.avatarUrl : '',
    avatarStyle: normalizeAvatarStyle(data.avatarStyle as Partial<AvatarStyle> | null),
    verificationStatus: sanitizeProfileVerification(data.verificationStatus),
    placeOfOriginName: typeof data.placeOfOriginName === 'string' ? data.placeOfOriginName : '',
    placeOfOriginCountry:
      typeof data.placeOfOriginCountry === 'string' ? data.placeOfOriginCountry : '',
    discoverable: Boolean(data.discoverable),
    allowedFamilyUids: Array.isArray(data.allowedFamilyUids)
      ? data.allowedFamilyUids.filter((x): x is string => typeof x === 'string' && Boolean(x)).slice(0, 100)
      : [],
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapProfileSectionDoc(
  data: Record<string, unknown>,
  ownerUid: string,
  sectionKey: ProfileSectionKey,
): ProfileSectionRecord {
  const defaultAud: ProfileAudienceLevel = sectionKey === 'connections' ? 'only_me' : 'family';
  return {
    sectionKey,
    ownerUid: typeof data.ownerUid === 'string' && data.ownerUid ? data.ownerUid : ownerUid,
    audience: sanitizeProfileAudience(data.audience, defaultAud),
    bio: typeof data.bio === 'string' ? data.bio : '',
    languages: Array.isArray(data.languages)
      ? data.languages.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).slice(0, 12)
      : [],
    originPlace: typeof data.originPlace === 'string' ? data.originPlace : '',
    originCountry: typeof data.originCountry === 'string' ? data.originCountry : '',
    currentCity: typeof data.currentCity === 'string' ? data.currentCity : '',
    work: typeof data.work === 'string' ? data.work : '',
    school: typeof data.school === 'string' ? data.school : '',
    items: Array.isArray(data.items)
      ? data.items.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).slice(0, 30)
      : [],
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function getMyProfileSectionsFs(uid: string): Promise<{
  header: ProfileSectionHeader | null;
  sections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>>;
  photoAudience: ProfileAudienceLevel | null;
}> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid)) return { header: null, sections: {}, photoAudience: null };

  const [headSnap, secsSnap] = await Promise.all([
    getDoc(doc(db, 'profileSections', uid)).catch(() => null),
    getDocs(collection(db, 'profileSections', uid, 'sections')).catch(() => null),
  ]);

  const header =
    headSnap && headSnap.exists()
      ? mapProfileSectionHeaderDoc(headSnap.data() as Record<string, unknown>, uid)
      : null;

  const sections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>> = {};
  let photoAudience: ProfileAudienceLevel | null = null;
  if (secsSnap) {
    for (const d of secsSnap.docs) {
      if (d.id === 'photo') {
        const raw = d.data() as Record<string, unknown>;
        photoAudience = sanitizeProfileAudience(raw.audience, 'only_me');
        continue;
      }
      const k = d.id as ProfileSectionKey;
      if (VALID_PROFILE_SECTION_KEYS.includes(k)) {
        sections[k] = mapProfileSectionDoc(d.data() as Record<string, unknown>, uid, k);
      }
    }
  }
  return { header, sections, photoAudience };
}

export async function saveProfilePhotoAudienceFs(
  uid: string,
  audience: ProfileAudienceLevel,
  avatarOverride?: {
    avatarUrl?: string | null;
    avatarStyle?: Partial<AvatarStyle> | null;
  },
): Promise<ProfileAudienceLevel> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid)) {
    throw new Error('Invalid account identifier.');
  }
  const cleanAudience = sanitizeProfileAudience(audience, 'only_me');

  const [userSnap, existingPhotoSnap] = await Promise.all([
    getUserDocFresh(uid).catch(() => null),
    getDoc(doc(db, 'profileSections', uid, 'sections', 'photo')).catch(() => null),
  ]);
  const userData =
    userSnap && userSnap.exists() ? (userSnap.data() as Partial<UserAccountDoc>) : null;

  const prevAudience: ProfileAudienceLevel | null =
    existingPhotoSnap && existingPhotoSnap.exists()
      ? sanitizeProfileAudience(
          (existingPhotoSnap.data() as Record<string, unknown>).audience,
          'only_me',
        )
      : null;

  const effectiveRawUrl = clamp(
    avatarOverride?.avatarUrl !== undefined
      ? avatarOverride.avatarUrl || ''
      : userData?.avatarUrl || '',
    1000,
  );
  const validPhotoSectionUrl =
    cleanAudience !== 'only_me' &&
    effectiveRawUrl &&
    effectiveRawUrl.length <= 1000 &&
    isValidAvatarUrlString(effectiveRawUrl)
      ? effectiveRawUrl
      : '';

  const photoRef = doc(db, 'profileSections', uid, 'sections', 'photo');
  try {
    await setDoc(photoRef, {
      sectionKey: 'photo',
      ownerUid: uid,
      audience: cleanAudience,
      bio: validPhotoSectionUrl,
      languages: [],
      originPlace: '',
      originCountry: '',
      currentCity: '',
      work: '',
      school: '',
      items: [],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, photoRef.path);
  }

  // Keep sharedProfiles/{uid} and discoverablePeople/{uid} aligned with the 4-tier audience
  const mappedFieldLevel: FieldVisibilityLevel =
    cleanAudience === 'everyone'
      ? 'community'
      : cleanAudience === 'family' || cleanAudience === 'family_and_connections'
        ? 'kin'
        : 'private';
  await updateProfileFieldVisibilityFs(uid, 'photo', mappedFieldLevel);

  // Always log 4-tier photo audience transitions in the owner's sharing audit trail
  if (prevAudience !== cleanAudience) {
    const labelFor = (aud: ProfileAudienceLevel | null) =>
      aud === 'everyone'
        ? 'Everyone'
        : aud === 'family_and_connections'
          ? 'Family and connections'
          : aud === 'family'
            ? 'Family'
            : 'Only me';
    await recordActivityEventFs(
      uid,
      'PROFILE_FIELD_VISIBILITY_UPDATED',
      `Changed "Profile photo" privacy from ${labelFor(prevAudience)} to ${labelFor(cleanAudience)}.`,
      'profile',
      {
        scope: 'field_photo_audience',
        previous: prevAudience || 'only_me',
        selected: cleanAudience,
      },
    );
  }

  return cleanAudience;
}

export async function saveProfileSectionHeaderFs(
  uid: string,
  input: {
    displayName: string;
    tagline?: string;
    avatarUrl?: string;
    avatarStyle?: Partial<AvatarStyle> | null;
    verificationStatus?: ProfileVerificationStatus;
    placeOfOriginName?: string;
    placeOfOriginCountry?: string;
    discoverable: boolean;
    allowedFamilyUids?: string[];
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid)) return;
  const cleanName = clamp(input.displayName || 'GeoSmart Member', 120) || 'GeoSmart Member';
  const rawAvatar = clamp(input.avatarUrl || '', 160000);
  const cleanAvatar = rawAvatar && isValidAvatarUrlString(rawAvatar) ? rawAvatar : '';
  const sharedBranchLinks = await getSharedBranchFamilyLinksFs(uid).catch(
    () => new Map<string, { ownerName: string; branchLabel: string }>(),
  );
  const safeFamilyUids = Array.from(
    new Set(
      [...(input.allowedFamilyUids || []), ...Array.from(sharedBranchLinks.keys())]
        .map((id) => clamp(id, 128))
        .filter((id) => isValidSafeDocId(id) && id !== uid),
    ),
  ).slice(0, 100);

  const headRef = doc(db, 'profileSections', uid);
  const payload = {
    uid,
    displayName: cleanName,
    tagline: clamp(input.tagline || '', 160),
    avatarUrl: cleanAvatar,
    avatarStyle: normalizeAvatarStyle(input.avatarStyle),
    verificationStatus: sanitizeProfileVerification(input.verificationStatus),
    placeOfOriginName: clamp(input.placeOfOriginName || '', 120),
    placeOfOriginCountry: clamp(input.placeOfOriginCountry || '', 100),
    discoverable: Boolean(input.discoverable),
    allowedFamilyUids: safeFamilyUids,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(headRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, headRef.path);
  }
}

export async function saveProfileSectionFs(
  uid: string,
  sectionKey: ProfileSectionKey,
  input: {
    audience: ProfileAudienceLevel;
    bio?: string;
    languages?: string[];
    originPlace?: string;
    originCountry?: string;
    currentCity?: string;
    work?: string;
    school?: string;
    items?: string[];
  },
): Promise<ProfileSectionRecord> {
  requireVerifiedCurrentUser();
  if (!isValidSafeDocId(uid) || !VALID_PROFILE_SECTION_KEYS.includes(sectionKey)) {
    throw new Error('Invalid profile section.');
  }
  const cleanAudience = sanitizeProfileAudience(
    input.audience,
    sectionKey === 'connections' ? 'only_me' : 'family',
  );
  const cleanLanguages = (input.languages || [])
    .map((l) => clamp(l, 40))
    .filter(Boolean)
    .slice(0, 12);
  const cleanItems = (input.items || [])
    .map((item) => clamp(item, 240))
    .filter(Boolean)
    .slice(0, 30);

  const secRef = doc(db, 'profileSections', uid, 'sections', sectionKey);
  const nowIso = new Date().toISOString();
  const payload = {
    sectionKey,
    ownerUid: uid,
    audience: cleanAudience,
    bio: clamp(input.bio || '', 1000),
    languages: cleanLanguages,
    originPlace: clamp(input.originPlace || '', 160),
    originCountry: clamp(input.originCountry || '', 100),
    currentCity: clamp(input.currentCity || '', 120),
    work: clamp(input.work || '', 160),
    school: clamp(input.school || '', 160),
    items: cleanItems,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(secRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, secRef.path);
  }

  return {
    ...payload,
    updatedAt: nowIso,
  };
}

export async function getOtherPersonProfileFs(
  viewerUid: string,
  targetUid: string,
  fallback?: {
    displayName?: string;
    avatarUrl?: string;
    placeName?: string;
    suggestionReasons?: string[];
  },
): Promise<OtherPersonProfileData> {
  requireVerifiedCurrentUser();
  const cleanTarget = clamp(targetUid, 128);
  if (!isValidSafeDocId(cleanTarget)) {
    return {
      uid: cleanTarget,
      header: null,
      sections: {},
      relationStatus: 'none',
      connectionRecord: null,
      pendingRequest: null,
      commonItems: [],
      suggestionReasons: fallback?.suggestionReasons || [],
      privateLabel: null,
      sharedFamilyBranchContext: null,
    };
  }

  const pairId = viewerUid < cleanTarget ? `${viewerUid}__${cleanTarget}` : `${cleanTarget}__${viewerUid}`;

  // Fetch header, relationship state, viewer context, and EACH section individually.
  // Firestore backend rules enforce per-section visibility: any section the viewer
  // is not allowed to see returns permission-denied and is cleanly omitted (never rendered).
  const [
    headSnap,
    photoSectionSnap,
    discSnap,
    connSnap,
    myReqs,
    myFamily,
    sharedBranchFamily,
    myPlaces,
    myComms,
    myConns,
    myUserSnap,
    privateLabel,
    ...sectionSnaps
  ] = await Promise.all([
    getDoc(doc(db, 'profileSections', cleanTarget)).catch(() => null),
    getDoc(doc(db, 'profileSections', cleanTarget, 'sections', 'photo')).catch(() => null),
    getDoc(doc(db, 'discoverablePeople', cleanTarget)).catch(() => null),
    getDoc(doc(db, 'connections', pairId)).catch(() => null),
    listMyConnectionRequestsFs(viewerUid).catch(() => ({
      incoming: [] as ConnectionRequestRecord[],
      outgoing: [] as ConnectionRequestRecord[],
    })),
    getUserFamilyFs(viewerUid).catch(() => [] as FamilyMemberWithPerson[]),
    getSharedBranchFamilyLinksFs(viewerUid).catch(
      () => new Map<string, { ownerName: string; branchLabel: string }>(),
    ),
    getUserPlacesFs(viewerUid).catch(() => [] as PlaceWithConnection[]),
    getUserCommunitiesFs(viewerUid).catch(() => [] as CommunityWithConnection[]),
    listMyConnectionsFs(viewerUid).catch(() => [] as PersonConnectionRecord[]),
    getDoc(doc(db, 'users', viewerUid)).catch(() => null),
    getMyConnectionLabelFs(viewerUid, cleanTarget).catch(() => null),
    ...VALID_PROFILE_SECTION_KEYS.map((key) =>
      getDoc(doc(db, 'profileSections', cleanTarget, 'sections', key)).catch(() => null),
    ),
  ]);

  let header: ProfileSectionHeader | null =
    headSnap && headSnap.exists()
      ? mapProfileSectionHeaderDoc(headSnap.data() as Record<string, unknown>, cleanTarget)
      : null;

  if (!header && discSnap && discSnap.exists()) {
    const dd = discSnap.data() as Record<string, unknown>;
    const placeNames = Array.isArray(dd.placeNames)
      ? dd.placeNames.filter((x): x is string => typeof x === 'string' && Boolean(x))
      : [];
    header = {
      uid: cleanTarget,
      displayName:
        (typeof dd.displayName === 'string' && dd.displayName) ||
        fallback?.displayName ||
        'GeoSmart Member',
      tagline: '',
      avatarUrl: (typeof dd.avatarUrl === 'string' ? dd.avatarUrl : '') || fallback?.avatarUrl || '',
      avatarStyle: normalizeAvatarStyle(null),
      verificationStatus: 'unverified',
      placeOfOriginName: placeNames[0] || fallback?.placeName || '',
      placeOfOriginCountry: '',
      discoverable: Boolean(dd.enabled),
      allowedFamilyUids: [],
      updatedAt: tsToIso(dd.updatedAt),
    };
  } else if (!header && fallback?.displayName) {
    header = {
      uid: cleanTarget,
      displayName: fallback.displayName,
      tagline: '',
      avatarUrl: fallback.avatarUrl || '',
      avatarStyle: normalizeAvatarStyle(null),
      verificationStatus: 'unverified',
      placeOfOriginName: fallback.placeName || '',
      placeOfOriginCountry: '',
      discoverable: false,
      allowedFamilyUids: [],
      updatedAt: '',
    };
  }

  // Apply backend-enforced photo section if the viewer is permitted to read it
  // (enforces Only me / Family / Family and connections / Everyone in Firestore rules)
  if (header && !header.avatarUrl && photoSectionSnap && photoSectionSnap.exists()) {
    const pd = photoSectionSnap.data() as Record<string, unknown>;
    const photoSecUrl =
      typeof pd.bio === 'string' && pd.bio
        ? pd.bio
        : typeof pd.avatarUrl === 'string'
          ? pd.avatarUrl
          : '';
    if (pd.audience !== 'only_me' && photoSecUrl && isValidAvatarUrlString(photoSecUrl)) {
      header = {
        ...header,
        avatarUrl: photoSecUrl,
      };
    }
  }

  const sections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>> = {};
  VALID_PROFILE_SECTION_KEYS.forEach((key, idx) => {
    const snap = sectionSnaps[idx];
    if (snap && snap.exists()) {
      sections[key] = mapProfileSectionDoc(
        snap.data() as Record<string, unknown>,
        cleanTarget,
        key,
      );
    }
  });

  const connectionRecord =
    connSnap && connSnap.exists()
      ? mapPersonConnectionDoc(connSnap.data() as Record<string, unknown>, connSnap.id)
      : null;
  const pendingOutgoing =
    myReqs.outgoing.find((r) => r.toUid === cleanTarget && r.status === 'pending') || null;
  const pendingIncoming =
    myReqs.incoming.find((r) => r.fromUid === cleanTarget && r.status === 'pending') || null;
  const isFamily = Boolean(
    header?.allowedFamilyUids.includes(viewerUid) ||
      myFamily.some((m) => m.linkedUid === cleanTarget) ||
      sharedBranchFamily.has(cleanTarget),
  );

  // If the viewer is linked family (or shared-branch family), also read sharedProfiles/{target}
  // so photos explicitly shared with "Family" show on their profile card while remaining hidden
  // from non-family connections and discoverable viewers.
  if (isFamily && header && !header.avatarUrl) {
    const spSnap = await getDoc(doc(db, 'sharedProfiles', cleanTarget)).catch(() => null);
    if (spSnap && spSnap.exists()) {
      const sp = spSnap.data() as SharedProfileDoc;
      const spFv = normalizeFieldVisibility(sp.fieldVisibility, sp.visibility);
      if (spFv.photo !== 'private' && sp.avatarUrl && isValidAvatarUrlString(sp.avatarUrl)) {
        header = {
          ...header,
          avatarUrl: sp.avatarUrl,
          avatarStyle: normalizeAvatarStyle(sp.avatarStyle),
        };
      }
    }
  }

  const relationStatus: OtherPersonProfileData['relationStatus'] = isFamily
    ? 'family'
    : connectionRecord
      ? 'connected'
      : pendingOutgoing
        ? 'requested_outgoing'
        : pendingIncoming
          ? 'requested_incoming'
          : 'none';

  // Compute "In common with you" ONLY from visible data the viewer was allowed to read
  const commonItems: string[] = [];
  const seenCommon = new Set<string>();
  const addCommon = (label: string) => {
    const clean = label.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenCommon.has(key)) return;
    seenCommon.add(key);
    commonItems.push(clean);
  };

  // Shared place of origin
  const viewerPlaceNames = new Set(
    myPlaces.map((p) => (p.name || '').trim().toLowerCase()).filter(Boolean),
  );
  const targetOrigin =
    (sections.places?.originPlace || header?.placeOfOriginName || '').trim();
  if (targetOrigin && viewerPlaceNames.has(targetOrigin.toLowerCase())) {
    addCommon(`Also from ${targetOrigin}`);
  }

  // Shared communities (from visible communities section or discoverable record)
  const viewerCommNames = new Map(
    myComms.map((c) => [c.name.trim().toLowerCase(), c.name.trim()]),
  );
  const targetCommNames = [
    ...(sections.communities?.items || []),
    ...(discSnap && discSnap.exists() && Array.isArray((discSnap.data() as Record<string, unknown>).communityNames)
      ? ((discSnap.data() as Record<string, unknown>).communityNames as string[])
      : []),
  ];
  for (const cn of targetCommNames) {
    const hit = viewerCommNames.get(cn.trim().toLowerCase());
    if (hit) addCommon(hit);
  }

  // Shared traits (ONLY when viewer is allowed to read target's traits section)
  if (sections.traits && sections.traits.items.length > 0 && myUserSnap && myUserSnap.exists()) {
    const myRawTraits = (myUserSnap.data() as Record<string, unknown>).traits;
    const myTraitNames = new Set(
      normalizeUserTraitsList(myRawTraits).map((tr) => tr.name.trim().toLowerCase()),
    );
    for (const tr of sections.traits.items) {
      if (myTraitNames.has(tr.trim().toLowerCase())) {
        addCommon(tr);
      }
    }
  }

  // Mutual connections count (if target shared their connections section)
  if (sections.connections && sections.connections.items.length > 0 && myConns.length > 0) {
    const myConnNames = new Set(
      myConns.map((c) => (c.uidA === viewerUid ? c.nameB : c.nameA).trim().toLowerCase()),
    );
    const mutuals = sections.connections.items.filter((name) =>
      myConnNames.has(name.trim().toLowerCase()),
    );
    if (mutuals.length === 1) {
      addCommon(`Connected to ${mutuals[0]}`);
    } else if (mutuals.length > 1) {
      addCommon(`${mutuals[0]} and ${mutuals.length - 1} ${mutuals.length - 1 === 1 ? 'other' : 'others'}`);
    }
  }

  const sharedFamilyBranchContext = isFamily
    ? null
    : sharedBranchFamily.get(cleanTarget) || null;

  return {
    uid: cleanTarget,
    header,
    sections,
    relationStatus,
    connectionRecord,
    pendingRequest: pendingOutgoing || pendingIncoming,
    privateLabel,
    commonItems: commonItems.slice(0, 6),
    suggestionReasons: fallback?.suggestionReasons || [],
    sharedFamilyBranchContext,
  };
}

// ============================================================================
// Steward Governance: Feature Switch, Requests, Evidence & Steward Invites
// ============================================================================

export async function getStewardRequestsEnabledFs(): Promise<boolean> {
  if (!auth.currentUser?.emailVerified) return false;
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'defaults'));
    if (!snap.exists()) return false;
    return (snap.data() as Record<string, unknown>).stewardRequestsEnabled === true;
  } catch {
    return false;
  }
}

export function mapStewardRequestDoc(
  raw: Record<string, unknown>,
  id: string,
): StewardRequestRecord {
  const rk = raw.requestKind === 'join_steward' ? 'join_steward' : 'start_new';
  const ckRaw = raw.communityKind;
  const communityKind: StewardRequestCommunityKind =
    ckRaw === 'clan' || ckRaw === 'association' || ckRaw === 'other' ? ckRaw : 'community';
  const stRaw = raw.status;
  const status: StewardRequestStatus =
    stRaw === 'needs_info' ||
    stRaw === 'approved' ||
    stRaw === 'declined' ||
    stRaw === 'withdrawn'
      ? stRaw
      : 'pending';

  const evidenceFiles: StewardEvidenceFile[] = Array.isArray(raw.evidenceFiles)
    ? raw.evidenceFiles
        .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === 'object')
        .map((f) => ({
          id: String(f.id || ''),
          fileName: String(f.fileName || 'Document'),
          contentType: String(f.contentType || 'application/pdf'),
          sizeBytes: typeof f.sizeBytes === 'number' ? f.sizeBytes : 0,
          storagePath: String(f.storagePath || ''),
          uploadedAtIso: String(f.uploadedAtIso || ''),
        }))
        .filter((f) => Boolean(f.id && f.storagePath))
    : [];

  const referees: StewardRefereeRecord[] = Array.isArray(raw.referees)
    ? raw.referees
        .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
        .map((r) => {
          const rs = r.status;
          const refStatus: StewardRefereeStatus =
            rs === 'confirmed' || rs === 'unconfirmed' ? rs : 'not_contacted';
          return {
            name: String(r.name || ''),
            contact: String(r.contact || ''),
            status: refStatus,
          };
        })
    : [];

  const timeline: StewardRequestTimelineEntry[] = Array.isArray(raw.timeline)
    ? raw.timeline
        .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object')
        .map((t) => ({
          label: String(t.label || ''),
          atIso: String(t.atIso || ''),
          actorLabel: typeof t.actorLabel === 'string' ? t.actorLabel : undefined,
        }))
        .filter((t) => Boolean(t.label))
    : [];

  return {
    id,
    requestKind: rk,
    communityKind,
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    communityName: typeof raw.communityName === 'string' ? raw.communityName : '',
    placeId: typeof raw.placeId === 'string' ? raw.placeId : '',
    placeName: typeof raw.placeName === 'string' ? raw.placeName : '',
    country: typeof raw.country === 'string' ? raw.country : '',
    region: typeof raw.region === 'string' ? raw.region : '',
    district: typeof raw.district === 'string' ? raw.district : '',
    village: typeof raw.village === 'string' ? raw.village : '',
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    evidenceFiles,
    referees,
    declarationAccepted: raw.declarationAccepted === true,
    applicantUid: typeof raw.applicantUid === 'string' ? raw.applicantUid : '',
    applicantName: typeof raw.applicantName === 'string' ? raw.applicantName : '',
    applicantEmail: typeof raw.applicantEmail === 'string' ? raw.applicantEmail : '',
    applicantOriginPlace: typeof raw.applicantOriginPlace === 'string' ? raw.applicantOriginPlace : '',
    status,
    reviewerMessage: typeof raw.reviewerMessage === 'string' ? raw.reviewerMessage : '',
    reviewerUid: typeof raw.reviewerUid === 'string' ? raw.reviewerUid : '',
    decidedAtIso: typeof raw.decidedAtIso === 'string' ? raw.decidedAtIso : '',
    timeline,
    duplicateWarningCommunityId:
      typeof raw.duplicateWarningCommunityId === 'string' ? raw.duplicateWarningCommunityId : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export function mapStewardInviteDoc(
  raw: Record<string, unknown>,
  id: string,
): StewardInviteRecord {
  const stRaw = raw.status;
  const status: StewardInviteStatus =
    stRaw === 'accepted' || stRaw === 'declined' || stRaw === 'revoked' ? stRaw : 'pending';
  const roleRaw = raw.role;
  const role: 'founding_steward' | 'steward' | 'elder_advisor' =
    roleRaw === 'founding_steward' || roleRaw === 'elder_advisor' ? roleRaw : 'steward';
  return {
    id,
    communityId: typeof raw.communityId === 'string' ? raw.communityId : '',
    communityName: typeof raw.communityName === 'string' ? raw.communityName : '',
    inviteeEmail: typeof raw.inviteeEmail === 'string' ? raw.inviteeEmail : '',
    role,
    message: typeof raw.message === 'string' ? raw.message : '',
    invitedByUid: typeof raw.invitedByUid === 'string' ? raw.invitedByUid : '',
    invitedByName: typeof raw.invitedByName === 'string' ? raw.invitedByName : 'GeoSmart administrator',
    status,
    acceptedByUid: typeof raw.acceptedByUid === 'string' ? raw.acceptedByUid : '',
    respondedAtIso: typeof raw.respondedAtIso === 'string' ? raw.respondedAtIso : '',
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export async function uploadStewardEvidenceFileFs(file: File): Promise<StewardEvidenceFile> {
  const user = requireVerifiedCurrentUser();
  const idToken = await user.getIdToken();
  const contentType = file.type || 'application/octet-stream';
  const res = await fetch('/api/steward-requests/evidence', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': contentType,
      'X-Evidence-Filename': encodeURIComponent(file.name || 'proof-document'),
    },
    body: file,
  });
  const data = (await res.json().catch(() => ({}))) as Partial<StewardEvidenceFile> & {
    error?: string;
  };
  if (!res.ok || !data.id || !data.storagePath) {
    throw new Error(data.error || 'Could not upload this document. Please try again.');
  }
  return {
    id: data.id,
    fileName: data.fileName || file.name || 'Document',
    contentType: data.contentType || contentType,
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : file.size,
    storagePath: data.storagePath,
    uploadedAtIso: data.uploadedAtIso || new Date().toISOString(),
  };
}

export async function deleteDraftStewardEvidenceFileFs(storagePath: string): Promise<void> {
  const user = requireVerifiedCurrentUser();
  const idToken = await user.getIdToken();
  await fetch(`/api/steward-requests/evidence?storagePath=${encodeURIComponent(storagePath)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  }).catch(() => undefined);
}

export async function fetchStewardEvidenceBlobUrlFs(
  requestId: string,
  fileId: string,
): Promise<{ url: string; contentType: string }> {
  const user = requireVerifiedCurrentUser();
  const idToken = await user.getIdToken();
  const res = await fetch(
    `/api/steward-requests/${encodeURIComponent(requestId)}/evidence/${encodeURIComponent(fileId)}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
    },
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'This document could not be opened.');
  }
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    contentType: res.headers.get('content-type') || blob.type || 'application/octet-stream',
  };
}

export async function submitStewardRequestFs(input: {
  requestKind: StewardRequestKind;
  communityKind: StewardRequestCommunityKind;
  communityId?: string;
  communityName: string;
  placeId?: string;
  placeName: string;
  country?: string;
  region?: string;
  district?: string;
  village?: string;
  reason: string;
  evidenceFiles: StewardEvidenceFile[];
  referees: Array<{ name: string; contact: string }>;
  declarationAccepted: boolean;
  applicantName: string;
  applicantOriginPlace: string;
  duplicateWarningCommunityId?: string;
}): Promise<StewardRequestRecord> {
  const user = requireVerifiedCurrentUser();
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('A verified email address is required before sending a request.');
  }
  const originPlace = clamp(input.applicantOriginPlace, 160);
  if (!originPlace) {
    throw new Error('Add a place of origin on your profile before sending a steward request.');
  }
  const cleanName = clamp(input.communityName, 120);
  const cleanPlaceName = clamp(input.placeName, 160);
  const cleanReason = clamp(input.reason, 2000);
  if (!cleanName) throw new Error('Enter the community name.');
  if (!cleanPlaceName) throw new Error('Enter the place for this community.');
  if (cleanReason.length < 10) {
    throw new Error('Please explain why you are the right steward (at least 10 characters).');
  }
  if (!input.evidenceFiles || input.evidenceFiles.length < 1) {
    throw new Error('Upload at least one proof document.');
  }
  if (!input.referees || input.referees.length !== 2) {
    throw new Error('Please provide two referees who can confirm your role.');
  }
  const cleanReferees: StewardRefereeRecord[] = input.referees.map((r) => ({
    name: clamp(r.name, 120),
    contact: clamp(r.contact, 180),
    status: 'not_contacted',
  }));
  if (cleanReferees.some((r) => !r.name || r.contact.length < 3)) {
    throw new Error('Enter a name and phone number or email for both referees.');
  }
  if (!input.declarationAccepted) {
    throw new Error('Please tick the declaration box before sending your request.');
  }

  const requestId = generateSafeId('sreq');
  const nowIso = new Date().toISOString();
  const timeline: StewardRequestTimelineEntry[] = [
    { label: 'Request sent', atIso: nowIso, actorLabel: clamp(input.applicantName, 120) || 'You' },
  ];

  const docData = {
    id: requestId,
    requestKind: input.requestKind,
    communityKind: input.communityKind,
    communityId: clamp(input.communityId || '', 128),
    communityName: cleanName,
    placeId: clamp(input.placeId || '', 128),
    placeName: cleanPlaceName,
    country: clamp(input.country || '', 100),
    region: clamp(input.region || '', 120),
    district: clamp(input.district || '', 120),
    village: clamp(input.village || '', 120),
    reason: cleanReason,
    evidenceFiles: input.evidenceFiles.slice(0, 5),
    referees: cleanReferees,
    declarationAccepted: true,
    applicantUid: user.uid,
    applicantName: clamp(input.applicantName, 120) || 'Member',
    applicantEmail: email,
    applicantOriginPlace: originPlace,
    status: 'pending' as StewardRequestStatus,
    reviewerMessage: '',
    reviewerUid: '',
    decidedAtIso: '',
    timeline,
    duplicateWarningCommunityId: clamp(input.duplicateWarningCommunityId || '', 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = doc(db, 'stewardRequests', requestId);
  try {
    await setDoc(ref, docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }

  return mapStewardRequestDoc(
    { ...docData, createdAt: nowIso, updatedAt: nowIso },
    requestId,
  );
}

export async function listMyStewardRequestsFs(uid: string): Promise<StewardRequestRecord[]> {
  requireVerifiedCurrentUser();
  try {
    const snap = await getDocs(
      query(collection(db, 'stewardRequests'), where('applicantUid', '==', uid), limit(30)),
    );
    return snap.docs
      .map((d) => mapStewardRequestDoc(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

export async function listCommunityJoinStewardRequestsFs(
  communityId: string,
): Promise<StewardRequestRecord[]> {
  requireVerifiedCurrentUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) return [];
  try {
    const snap = await getDocs(
      query(
        collection(db, 'stewardRequests'),
        where('requestKind', '==', 'join_steward'),
        where('communityId', '==', cleanCid),
        limit(30),
      ),
    );
    return snap.docs
      .map((d) => mapStewardRequestDoc(d.data() as Record<string, unknown>, d.id))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

export async function addInfoToStewardRequestFs(
  requestId: string,
  input: {
    reason: string;
    evidenceFiles: StewardEvidenceFile[];
    referees: StewardRefereeRecord[];
  },
): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid request identifier.');
  const ref = doc(db, 'stewardRequests', cleanId);
  const snap = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, ref.path));
  if (!snap.exists()) throw new Error('Request not found.');
  const existing = mapStewardRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  if (existing.status !== 'needs_info') {
    throw new Error('This request is not waiting for more information.');
  }
  const cleanReason = clamp(input.reason, 2000);
  if (cleanReason.length < 10) {
    throw new Error('Please explain why you are the right steward (at least 10 characters).');
  }
  if (!input.evidenceFiles || input.evidenceFiles.length < 1) {
    throw new Error('Keep at least one proof document attached.');
  }
  if (!input.referees || input.referees.length !== 2) {
    throw new Error('Provide two referees.');
  }
  const nowIso = new Date().toISOString();
  const nextTimeline: StewardRequestTimelineEntry[] = [
    ...existing.timeline.slice(-18),
    { label: 'Added more information', atIso: nowIso, actorLabel: existing.applicantName || 'You' },
  ];
  try {
    await updateDoc(ref, {
      reason: cleanReason,
      evidenceFiles: input.evidenceFiles.slice(0, 5),
      referees: input.referees.map((r) => ({
        name: clamp(r.name, 120),
        contact: clamp(r.contact, 180),
        status: r.status || 'not_contacted',
      })),
      status: 'pending',
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
}

export async function withdrawStewardRequestFs(requestId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid request identifier.');
  const ref = doc(db, 'stewardRequests', cleanId);
  const snap = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, ref.path));
  if (!snap.exists()) throw new Error('Request not found.');
  const existing = mapStewardRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  if (existing.status !== 'pending' && existing.status !== 'needs_info') {
    throw new Error('This request has already been decided.');
  }
  const nowIso = new Date().toISOString();
  const nextTimeline: StewardRequestTimelineEntry[] = [
    ...existing.timeline.slice(-18),
    { label: 'Request withdrawn', atIso: nowIso, actorLabel: existing.applicantName || 'You' },
  ];
  try {
    await updateDoc(ref, {
      status: 'withdrawn',
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
}

export async function listMyPendingStewardInvitesFs(
  email: string | null | undefined,
): Promise<StewardInviteRecord[]> {
  const user = requireVerifiedCurrentUser();
  const emailLower = (email || user.email || '').trim().toLowerCase();
  if (!emailLower) return [];
  try {
    const snap = await getDocs(
      query(
        collection(db, 'stewardInvites'),
        where('inviteeEmail', '==', emailLower),
        limit(25),
      ),
    );
    return snap.docs
      .map((d) => mapStewardInviteDoc(d.data() as Record<string, unknown>, d.id))
      .filter((inv) => inv.status === 'pending')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch {
    return [];
  }
}

export async function acceptStewardInviteFs(
  uid: string,
  displayName: string,
  inviteId: string,
): Promise<{ communityId: string; communityName: string }> {
  const user = requireVerifiedCurrentUser();
  const cleanInvId = clamp(inviteId, 128);
  if (!isValidSafeDocId(cleanInvId)) throw new Error('Invalid steward invitation.');
  const invRef = doc(db, 'stewardInvites', cleanInvId);
  const invSnap = await getDoc(invRef).catch((err) =>
    handleFirestoreError(err, OperationType.GET, invRef.path),
  );
  if (!invSnap.exists()) throw new Error('This steward invitation could not be found.');
  const invite = mapStewardInviteDoc(invSnap.data() as Record<string, unknown>, invSnap.id);
  if (invite.status !== 'pending') {
    throw new Error('This steward invitation is no longer active.');
  }
  const myEmail = (user.email || '').trim().toLowerCase();
  if (!myEmail || invite.inviteeEmail.toLowerCase() !== myEmail) {
    throw new Error('This invitation was sent to a different email address.');
  }

  const cid = invite.communityId;
  const commRef = doc(db, 'communities', cid);
  const discRef = doc(db, 'communityDiscoveries', cid);
  const cntRef = doc(db, 'communities', cid, 'stewardCounters', 'summary');
  const memRef = doc(db, 'communities', cid, 'memberships', uid);
  const stewRef = doc(db, 'communities', cid, 'stewards', uid);

  const [discSnap, memSnap, stewSnap] = await Promise.all([
    getDoc(discRef).catch(() => null),
    getDoc(memRef).catch(() => null),
    getDoc(stewRef).catch(() => null),
  ]);

  if (stewSnap && stewSnap.exists() && (stewSnap.data() as { status?: string }).status === 'active') {
    throw new Error('You are already an active steward of this community.');
  }

  const nowIso = new Date().toISOString();
  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cid, 'stewardActions', actionId);
  const cleanDisplayName = clamp(displayName, 120) || 'Steward';

  const existingMem = memSnap && memSnap.exists()
    ? mapCommunityMembershipDoc(memSnap.data() as Record<string, unknown>, memSnap.id)
    : null;
  const wasConfirmed = existingMem?.status === 'confirmed';

  const discData = discSnap && discSnap.exists()
    ? mapDiscoveryDoc(discSnap.data() as Record<string, unknown>, discSnap.id)
    : null;
  const commName = discData?.name || invite.communityName;
  const memType: CommunityMemberType = existingMem ? existingMem.memberType : 'resident';

  const batch = writeBatch(db);
  batch.update(invRef, {
    status: 'accepted',
    acceptedByUid: uid,
    respondedAtIso: nowIso,
    updatedAt: serverTimestamp(),
  });
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cid,
    actionType: 'grant_steward' as CommunityStewardActionType,
    initiatorStewardUid: uid,
    approverStewardUids: [uid],
    targetCollection: 'stewards',
    targetId: uid,
    summary: clamp(`${cleanDisplayName} accepted a vetted steward invitation from ${invite.invitedByName}`, 500),
    rulesClause: 'Platform administrator steward invitation accepted',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(stewRef, {
    id: uid,
    numericId: toNumericId(`${cid}_stew_${uid}`),
    communityId: cid,
    personUid: uid,
    personDisplayName: cleanDisplayName,
    role: invite.role,
    roleTitle: '',
    stewardGroup: 'general' as CommunityStewardGroup,
    showNameOnProfile: false,
    status: 'active' as CommunityStewardStatus,
    appointedByUid: invite.invitedByUid,
    coApprovedByUid: '',
    stewardActionId: actionId,
    appointedAtIso: nowIso,
    vettedByAdminUid: invite.invitedByUid,
    vettedAtIso: nowIso,
    inviteId: invite.id,
    requestId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (!existingMem) {
    batch.set(memRef, {
      id: uid,
      numericId: toNumericId(`${cid}_mem_${uid}`),
      communityId: cid,
      personUid: uid,
      personDisplayName: cleanDisplayName,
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
      approvedByStewardUids: [uid],
      stewardActionId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (!wasConfirmed) {
    batch.update(memRef, {
      status: 'confirmed',
      consentGranted: true,
      revokedAtIso: '',
      approvedByStewardUids: [uid],
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
  }

  if (!wasConfirmed) {
    batch.update(cntRef, {
      ...(memType === 'extended'
        ? { extendedConfirmedCount: increment(1) }
        : { residentConfirmedCount: increment(1) }),
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(commRef, {
    stewardCount: increment(1),
    hasVettedSteward: true,
    updatedAt: serverTimestamp(),
  });

  if (discData) {
    batch.update(discRef, {
      name: discData.name,
      region: discData.region,
      district: discData.district,
      village: discData.village,
      status: discData.status,
      hasVettedSteward: true,
      searchTerms: discData.searchTerms.length > 0 ? discData.searchTerms : buildCommunitySearchTerms(discData),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, invRef.path);
  }

  await recordActivityEventFs(
    uid,
    'STEWARD_INVITE_ACCEPTED',
    `Accepted vetted steward role for "${commName}"`,
    'community',
  ).catch(() => undefined);

  return { communityId: cid, communityName: commName };
}

export async function declineStewardInviteFs(inviteId: string): Promise<void> {
  requireVerifiedCurrentUser();
  const cleanInvId = clamp(inviteId, 128);
  if (!isValidSafeDocId(cleanInvId)) throw new Error('Invalid steward invitation.');
  const invRef = doc(db, 'stewardInvites', cleanInvId);
  try {
    await updateDoc(invRef, {
      status: 'declined',
      respondedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, invRef.path);
  }
}

export async function proposeStewardHandoverFs(
  uid: string,
  communityId: string,
  targetUid: string,
  targetName: string,
  reason?: string,
): Promise<{ actionId: string }> {
  return proposeStewardActionFs(uid, communityId, {
    actionType: 'handover_steward',
    targetCollection: 'stewards',
    targetId: targetUid,
    summary: clamp(
      `Hand over stewardship from ${targetName}${reason ? ` (${reason})` : ''}`,
      500,
    ),
    rulesClause: 'Two-steward stewardship handover',
    proposedData: {
      targetName: clamp(targetName, 120),
      reason: clamp(reason || '', 500),
    },
  });
}

export async function proposePublishLeaderFs(
  uid: string,
  communityId: string,
  targetUid: string,
  targetName: string,
  roleTitle?: string,
): Promise<{ actionId: string }> {
  return proposeStewardActionFs(uid, communityId, {
    actionType: 'publish_leader',
    targetCollection: 'stewards',
    targetId: targetUid,
    summary: clamp(
      `Publish ${targetName}${roleTitle ? ` (${roleTitle})` : ''} on the community leaders list`,
      500,
    ),
    rulesClause: 'Two-steward leader publication',
    proposedData: {
      targetName: clamp(targetName, 120),
      roleTitle: clamp(roleTitle || '', 60),
    },
  });
}

export async function proposeApproveOpportunityFs(
  uid: string,
  communityId: string,
  resourceId: string,
  title: string,
): Promise<{ actionId: string }> {
  return proposeStewardActionFs(uid, communityId, {
    actionType: 'approve_opportunity',
    targetCollection: 'resources',
    targetId: resourceId,
    summary: clamp(`Approve and publish opportunity: ${title}`, 500),
    rulesClause: 'Two-steward opportunity approval',
    proposedData: {
      targetName: clamp(title, 120),
    },
  });
}









