import type { AvatarStyle } from './lib/avatar-presets.ts';

export type { AvatarStyle };

export type RelationshipType = 
  | 'parent' 
  | 'child' 
  | 'spouse' 
  | 'sibling' 
  | 'grandparent' 
  | 'grandchild' 
  | 'relative' 
  | 'other';

export type RelationshipConfidence = 'confirmed' | 'unconfirmed';

export type PlaceConnectionType = 
  | 'residence' 
  | 'origin' 
  | 'family_ancestral' 
  | 'birthplace' 
  | 'work' 
  | 'study' 
  | 'other';

export type CommunityType = 
  | 'hometown' 
  | 'village' 
  | 'town' 
  | 'local' 
  | 'diaspora' 
  | 'cultural_association' 
  | 'other';

export type CommunityConnectionType = 
  | 'resident' 
  | 'member' 
  | 'origin' 
  | 'ancestral_connection' 
  | 'family_connection' 
  | 'marriage_connection' 
  | 'professional' 
  | 'other';

export type VisibilitySetting = 'private' | 'shared' | 'public';

export type FieldVisibilityLevel = 'private' | 'kin' | 'community';

export type PersonProfileFieldKey =
  | 'photo'
  | 'bio'
  | 'tagline'
  | 'occupation'
  | 'currentCity'
  | 'languages'
  | 'traits'
  | 'lifeHighlights'
  | 'originSummary'
  | 'birthDate'
  | 'anniversaryDate';

export type PersonProfileFieldVisibilityMap = Record<PersonProfileFieldKey, FieldVisibilityLevel>;

export type TraitCategory =
  | 'talent'
  | 'hobby'
  | 'skill'
  | 'passion'
  | 'language'
  | 'sport'
  | 'craft';

export interface UserTraitSelection {
  id: string;
  name: string;
  category: TraitCategory;
}

export interface TraitCatalogEntry {
  id: string;
  name: string;
  category: TraitCategory;
  aliases: string[];
  source: 'starter' | 'catalog';
  active?: boolean;
}

export type TraitSuggestionStatus = 'pending' | 'approved' | 'merged' | 'rejected';

export interface TraitSuggestionRecord {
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
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LifeHighlightItem {
  id: string;
  title: string;
  period: string;
  detail: string;
}

export type StoryMediaType = 'text' | 'audio' | 'photo' | 'video';
export type StoryItemKind = 'story' | 'photo' | 'voice_note' | 'video';
export type StoryNarratorMode = 'self' | 'elder_dictation';
export type ElderConsentMethod = 'verbal_in_person' | 'verbal_phone_video' | 'written_note';

export interface ConsentRecord {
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
  createdAt: string;
  updatedAt: string;
}

export interface FamilyStorySummary {
  id: number;
  storyId?: string;
  ownerUserId: number;
  ownerUid?: string;
  ownerName: string;
  title: string;
  description: string | null;
  itemKind: StoryItemKind;
  mediaType: StoryMediaType;
  contentType: string;
  fileSize: number;
  storagePath?: string;
  personNumericId: number;
  personName: string;
  language: string | null;
  visibility: 'private' | 'family';
  promptId?: string | null;
  promptQuestion?: string | null;
  narratorMode?: StoryNarratorMode;
  narratorName?: string | null;
  dictatedByPersonNumericId?: number;
  elderConsentId?: string | null;
  elderConsentSummary?: string | null;
  elderConsentRevoked?: boolean;
  createdAt: string;
  isOwner: boolean;
}

export interface UserSummary {
  id: number;
  uid: string;
  email: string;
  displayName: string | null;
  role: string;
  status: string;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface PersonRecord {
  id: number;
  userId: number | null;
  firstName: string;
  lastName: string;
  otherNames: string | null;
  gender: string | null;
  birthDate: string | null;
  isLiving: boolean;
  createdByUserId: number;
}

export interface ProfileRecord {
  id: number;
  personId: number;
  bio: string | null;
  tagline?: string | null;
  occupation?: string | null;
  currentCity?: string | null;
  languages?: string[];
  traits?: UserTraitSelection[];
  lifeHighlights?: LifeHighlightItem[];
  birthDate?: string | null;
  anniversaryDate?: string | null;
  fieldVisibility?: PersonProfileFieldVisibilityMap;
  currentResidenceSummary: string | null;
  originSummary: string | null;
  avatarUrl: string | null;
  avatarStyle?: AvatarStyle | null;
  visibility: VisibilitySetting;
}

export interface FamilyMemberWithPerson {
  relationshipId: number;
  personId: number;
  firstName: string;
  lastName: string;
  otherNames?: string | null;
  relationshipType: RelationshipType;
  inverseRelationshipType?: string | null;
  relationshipConfidence?: RelationshipConfidence;
  anchorPersonNumericId?: number | null;
  anchorRelationshipType?: RelationshipType | null;
  anchorName?: string | null;
  coAnchorPersonNumericId?: number | null;
  coAnchorName?: string | null;
  displayRelationshipLabel?: string | null;
  generation?: number;
  isExtended?: boolean;
  notes?: string | null;
  bio?: string | null;
  tagline?: string | null;
  occupation?: string | null;
  currentCity?: string | null;
  languages?: string[];
  traits?: UserTraitSelection[];
  lifeHighlights?: LifeHighlightItem[];
  fieldVisibility?: Partial<PersonProfileFieldVisibilityMap>;
  gender?: string | null;
  isLiving: boolean;
  birthDate?: string | null;
  anniversaryDate?: string | null;
  deathDate?: string | null;
  placesCount?: number;
  userId?: number | null;
  hasAccount?: boolean;
  userEmail?: string | null;
  userDisplayName?: string | null;
  avatarUrl?: string | null;
  avatarStyle?: AvatarStyle | null;
  visibility?: VisibilitySetting;
  memberDocId?: string;
  linkedUid?: string | null;
  pendingInviteId?: string | null;
  placeOfOrigin?: { name: string; country: string } | null;
  originSummary?: string | null;
  currentResidenceSummary?: string | null;
}

export interface FamilyTreeNode {
  personId: number;
  relationshipId?: number;
  firstName: string;
  lastName: string;
  otherNames?: string | null;
  gender?: string | null;
  relationshipType: RelationshipType | 'self';
  relationshipConfidence?: RelationshipConfidence;
  anchorPersonNumericId?: number | null;
  anchorRelationshipType?: RelationshipType | null;
  anchorName?: string | null;
  coAnchorPersonNumericId?: number | null;
  coAnchorName?: string | null;
  displayRelationshipLabel?: string | null;
  generation: number;
  generationLabel: string;
  isExtended?: boolean;
  isSelf: boolean;
  isLiving: boolean;
  birthDate?: string | null;
  deathDate?: string | null;
  hasAccount: boolean;
  userId?: number | null;
  userEmail?: string | null;
  userDisplayName?: string | null;
  avatarUrl?: string | null;
  avatarStyle?: AvatarStyle | null;
  notes?: string | null;
  bio?: string | null;
  tagline?: string | null;
  occupation?: string | null;
  currentCity?: string | null;
  languages?: string[];
  traits?: UserTraitSelection[];
  lifeHighlights?: LifeHighlightItem[];
  fieldVisibility?: Partial<PersonProfileFieldVisibilityMap>;
  memberDocId?: string;
  linkedUid?: string | null;
  pendingInviteId?: string | null;
  placeOfOrigin?: string | null;
  placesCount?: number;
  visibility?: VisibilitySetting;
}

export interface FamilyTreeSummary {
  totalMembers: number;
  generationsCount: number;
  membersWithAccounts: number;
  placesCount: number;
  placesList: Array<{ name: string; country: string }>;
}

export interface FamilyTreeGraph {
  self: FamilyTreeNode;
  nodes: FamilyTreeNode[];
  generations: Record<number, FamilyTreeNode[]>;
  summary: FamilyTreeSummary;
}

export type BranchPermissionLevel = 'view' | 'add' | 'edit';
export type BranchScope = 'all' | 'ancestors' | 'descendants' | 'siblings' | 'spouse_children' | 'person';
export type InvitationShareMode = 'email' | 'link';

export interface BranchOption {
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  description: string;
  memberCount?: number;
}

export interface BranchPermissionRecord {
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
  createdAt: string;
  updatedAt: string;
  revokedAt?: string | null;
}

export interface SharedBranchMemberRecord {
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
  birthDate?: string | null;
  deathDate?: string | null;
  relationshipType: RelationshipType;
  relationshipConfidence: RelationshipConfidence;
  anchorPersonNumericId: number;
  anchorRelationshipType?: RelationshipType;
  coAnchorPersonNumericId: number;
  originPlaceName: string;
  originPlaceCountry: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedBranchSummary {
  branchKey: string;
  ownerUid: string;
  ownerName: string;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  myPermission: BranchPermissionLevel;
  permissionId: string;
  members: SharedBranchMemberRecord[];
  updatedAt: string;
}

export type BranchAuditAction =
  | 'INVITE_CREATED'
  | 'INVITE_SHARED_LINK'
  | 'INVITE_SHARED_SMS'
  | 'INVITE_SHARED_WHATSAPP'
  | 'INVITE_ACCEPTED'
  | 'INVITE_DECLINED'
  | 'INVITE_REVOKED'
  | 'PERMISSION_CHANGED'
  | 'PERMISSION_REVOKED'
  | 'BRANCH_MEMBER_ADDED'
  | 'BRANCH_MEMBER_EDITED';

export interface BranchAuditLogEntry {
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
  createdAt: string;
}

export type SharingAuditCategory = 'branches' | 'memories' | 'profile_places';

export interface SharingAuditEntry {
  id: string;
  category: SharingAuditCategory;
  actionLabel: string;
  summary: string;
  actorName: string;
  targetName?: string;
  createdAt: string;
}

export interface FamilyInvitationRecord {
  id: number;
  inviteId?: string;
  inviterUserId: number;
  inviterName?: string;
  personId: number;
  personName: string;
  inviteeEmail: string | null;
  inviteCode: string | null;
  shareMode?: InvitationShareMode;
  branchId?: string;
  branchScope?: BranchScope;
  branchRootPersonId?: number;
  branchLabel?: string;
  permissionLevel?: BranchPermissionLevel;
  relationshipType: string;
  gender?: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked';
  acceptedByUid?: string;
  expiresAt: string;
  createdAt: string;
  acceptedAt?: string | null;
  declinedAt?: string | null;
}

export interface KinshipDiscoveryMatch {
  invitationId: number;
  inviteId?: string;
  inviteCode?: string;
  personId: number;
  discoveredByUserId: number;
  discoveredByName: string;
  suggestedRelationship: string;
  suggestedGender?: string | null;
  personName: string;
  matchReason: string;
  totalFamilyInNetwork: number;
  shareMode?: InvitationShareMode;
  branchId?: string;
  branchScope?: BranchScope;
  branchLabel?: string;
  permissionLevel?: BranchPermissionLevel;
  expiresAt?: string;
}

export interface PlaceWithConnection {
  id: number;
  connectionId: number;
  name: string;
  country: string;
  stateRegion: string | null;
  districtLga: string | null;
  townCity: string | null;
  villageLocality: string | null;
  placeType: string;
  connectionType: PlaceConnectionType;
  humanLabel: string | null;
  isCurrent: boolean;
  notes: string | null;
  visibility: VisibilitySetting;
}

export interface CommunityWithConnection {
  id: number;
  connectionId: number;
  name: string;
  communityType: CommunityType;
  description: string | null;
  associatedPlaceId: number | null;
  associatedPlaceName?: string | null;
  associatedPlaceCountry?: string | null;
  connectionType: CommunityConnectionType;
  humanLabel: string | null;
  notes: string | null;
  visibility: VisibilitySetting;
}

export interface GeoSmartOverview {
  user: UserSummary;
  person: PersonRecord;
  profile: ProfileRecord;
  stats: {
    countriesCount: number;
    placesCount: number;
    communitiesCount: number;
    familyCount: number;
  };
  recentActivity: Array<{
    id: number;
    summary: string;
    createdAt: string;
  }>;
  privacyHistory: Array<{
    id: number;
    previous: VisibilitySetting;
    selected: VisibilitySetting;
    scope: 'Profile' | 'Place';
    createdAt: string;
  }>;
}

export interface AdminPlatformMetrics {
  registeredUsers: number;
  activeUsers: number;
  familiesCount: number;
  relationshipsCount: number;
  communitiesCount: number;
  placesCount: number;
  countriesRepresented: number;
}

export interface AdminHealthStatus {
  database: 'healthy' | 'degraded' | 'error';
  dbLatencyMs: number;
  authService: 'healthy' | 'degraded';
  serverUptimeSeconds: number;
  recentErrorCount: number | null;
  timestamp: string;
}

export interface AdminAccessLogEntry {
  id: number;
  adminUserId: number;
  adminEmail: string;
  action: string;
  targetUserId: number | null;
  targetAccountCode: string | null;
  reason: string;
  result: 'SUCCESS' | 'DENIED' | 'ERROR';
  timestamp: string;
}

export interface FamilyGroupMember {
  userId: number;
  userUid: string;
  name: string;
  personId: number | null;
  relationshipType: string;
  joinedAt: string;
  status: 'pending' | 'accepted';
  isOrganizer: boolean;
  isCurrentUser: boolean;
}

export interface FamilyGroup {
  id: number;
  groupId: string;
  name: string;
  description: string | null;
  createdAt: string;
  members: FamilyGroupMember[];
  isOwner: boolean;
}

export interface FamilyGroupInvitationSummary {
  id: number;
  invitationId: string;
  groupId: string;
  groupNumericId: number;
  groupName: string;
  groupDescription: string | null;
  inviterUserId: number;
  inviterName: string;
  createdAt: string;
  expiresAt: string;
}

export interface FamilyGroupComment {
  id: number;
  commentId: string;
  body: string;
  authorUserId: number;
  authorName: string;
  createdAt: string;
}

export interface FamilyGroupPost {
  id: number;
  postId: string;
  body: string;
  authorUserId: number;
  authorName: string;
  createdAt: string;
  comments: FamilyGroupComment[];
}

export interface InternalMetricSummaryRecord {
  id: 'global';
  totalUsersCount: number;
  usersWithHomePlaceCount: number;
  returningUsersCount: number;
  invitationsSentCount: number;
  invitationsAcceptedCount: number;
  updatedAt: string;
}

export interface InternalWeeklyMetricRecord {
  id: string;
  weekKey: string;
  weekStartIso: string;
  weekEndIso: string;
  activeFamiliesCount: number;
  returningUsersCount: number;
  invitationsSentCount: number;
  invitationsAcceptedCount: number;
  relativesInvitedPerActiveFamily: number;
  updatedAt: string;
}

export interface InternalMetricsOverview {
  summary: InternalMetricSummaryRecord;
  currentWeek: InternalWeeklyMetricRecord;
  weeklyHistory: InternalWeeklyMetricRecord[];
  homePlaceSharePercent: number;
}

export type KinSuggestionKind = 'trait' | 'fact';

export type KinSuggestionFactField =
  | 'bio'
  | 'tagline'
  | 'occupation'
  | 'currentCity'
  | 'languages'
  | 'originSummary'
  | 'lifeHighlight';

export type KinSuggestionStatus = 'pending' | 'accepted' | 'rejected';

export type KinSuggestionPermissionProof =
  | 'branch_permission'
  | 'confirmed_invite'
  | 'unjoined_living_private';

export interface KinProfileSuggestionRecord {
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
  offeredAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BlockedRelativeRecord {
  id: string;
  numericId: number;
  ownerUid: string;
  blockedUid: string;
  blockedName: string;
  reason: string;
  createdAt: string;
}

export type FamilyEventType = 'birthday' | 'wedding' | 'reunion' | 'memorial' | 'other';
export type FamilyEventRsvpStatus = 'going' | 'maybe' | 'no';
export type FamilyEventRecurrence = 'none' | 'yearly';
export type FamilyEventSourceKind = 'manual' | 'profile_birthday' | 'profile_anniversary';

export interface FamilyEventRsvpRecord {
  uid: string;
  numericId: number;
  eventId: string;
  responderName: string;
  status: FamilyEventRsvpStatus;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccessibleEventBranch {
  branchKey: string;
  branchOwnerUid: string;
  branchOwnerName: string;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  accessRole: 'owner' | 'add' | 'edit';
  description: string;
}

export interface FamilyEventRecord {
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
  rsvps: FamilyEventRsvpRecord[];
  myRsvp: FamilyEventRsvpStatus | null;
  counts: {
    going: number;
    maybe: number;
    no: number;
  };
  canEdit: boolean;
  canDelete: boolean;
  canRsvp: boolean;
  isDerivedKinDate?: boolean;
  createdAt: string;
  updatedAt: string;
}


