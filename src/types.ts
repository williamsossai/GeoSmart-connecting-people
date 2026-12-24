import type { AvatarStyle } from './lib/avatar-presets.ts';

export type { AvatarStyle };

export type RelationshipType = 
  | 'parent' 
  | 'child' 
  | 'spouse' 
  | 'sibling' 
  | 'grandparent' 
  | 'grandchild' 
  | 'cousin' 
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

export type ConsentScope = 'elder_story_dictation' | 'community_membership';
export type ConsentMethod = ElderConsentMethod | 'in_app_opt_in';

export interface ConsentRecord {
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
  primaryHomePlaceId?: string | null;
  suggestMeToPeople?: boolean;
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
  isMinorChild?: boolean;
  isBlockedByViewer?: boolean;
  childProfileId?: string | null;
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
  isMinorChild?: boolean;
  isBlockedByViewer?: boolean;
  childProfileId?: string | null;
  placeOfOrigin?: string | null;
  placesCount?: number;
  visibility?: VisibilitySetting;
  sharedBranchMeta?: SharedBranchNodeMeta | null;
}

export interface SharedBranchNodeMeta {
  branchKey: string;
  ownerUid: string;
  ownerName: string;
  branchLabel: string;
  myPermission: BranchPermissionLevel;
  permissionId: string;
  memberId?: string | null;
  sourceMemberNumericId?: number;
  sourceMemberId?: string;
  createdByUid?: string;
  createdByName?: string;
  isOwnedContribution?: boolean;
  isBranchOwnerNode: boolean;
  ownerPerspectiveLabel: string;
  structuralContextLabel: string;
  perspectiveMode: 'viewer' | 'owner';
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
export type InvitationShareMode = 'email' | 'link' | 'account';

export interface ConnectedRelativeOption {
  uid: string;
  displayName: string;
  source: 'shared_with_me' | 'shared_by_me';
}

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
  ownerGender?: string | null;
  ownerAvatarUrl?: string | null;
  viewerMemberNumericId?: number | null;
  branchId: string;
  branchScope: BranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  myPermission: BranchPermissionLevel;
  permissionId: string;
  members: SharedBranchMemberRecord[];
  viewerUids?: string[];
  updatedAt: string;
}

export interface OwnedBranchContribution {
  branchKey: string;
  branchId: string;
  branchLabel: string;
  member: SharedBranchMemberRecord;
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
  | 'BRANCH_MEMBER_EDITED'
  | 'BRANCH_MEMBER_REMOVED'
  | 'BRANCH_LEFT';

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

export type SharingAuditCategory = 'branches' | 'memories' | 'profile_places' | 'communities';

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
  inviteeUid?: string;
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
  inviterUid?: string;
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
  docId?: string;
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
  isPlatformAdmin?: boolean;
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
  sessionDurationSeconds?: number;
  recentErrorCount: number | null;
  recentErrorCount24h?: number;
  recentErrorCount7d?: number;
  authCheckStatus?: 'verified' | 'unverified' | 'error';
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
  communitiesFormingCount: number;
  communitiesActiveCount: number;
  stewardsAppointedCount: number;
  joinRequestsApprovedCount: number;
  directoryListingsCount: number;
  disputesOpenedCount: number;
  disputesClosedCount: number;
  // Privacy & lifecycle
  accountDeletionsCount: number;
  dataExportsCount: number;
  consentRevocationsCount: number;
  // Places & opportunities
  placesCount: number;
  placeFactsApprovedCount: number;
  placeFactsPendingCount: number;
  placeFactsDisputedCount: number;
  communityResourcesPublishedCount: number;
  communityResourcesPendingCount: number;
  publicOpportunitiesCount: number;
  opportunityEnquiriesCount: number;
  // Community engagement
  pendingJoinRequestsCount: number;
  communityNoticesCount: number;
  communityPollsOpenCount: number;
  communityPollsTotalCount: number;
  heritageLinksCount: number;
  communityInvitesCount: number;
  verificationsSelfReportedCount: number;
  verificationsCommunityConfirmedCount: number;
  verificationsVerifiedCount: number;
  // Family engagement (counts only)
  storiesCount: number;
  sharedStoriesCount: number;
  wallPostsCount: number;
  familyEventsCount: number;
  familyGroupsCount: number;
  childProfilesCount: number;
  childHandoversCount: number;
  branchPermissionsCount: number;
  // Connections & messaging (counts only)
  discoverableProfilesCount: number;
  connectionRequestsSentCount: number;
  connectionsActiveCount: number;
  conversationsCount: number;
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
  stewardsAppointedCount: number;
  joinRequestsApprovedCount: number;
  directoryListingsCount: number;
  disputesOpenedCount: number;
  disputesClosedCount: number;
  storiesCount: number;
  wallPostsCount: number;
  familyEventsCount: number;
  connectionsActiveCount: number;
  conversationsCount: number;
  placeFactsSubmittedCount: number;
  communityNoticesCount: number;
  dataExportsCount: number;
  accountDeletionsCount: number;
  updatedAt: string;
}

export interface InternalMetricsOverview {
  summary: InternalMetricSummaryRecord;
  currentWeek: InternalWeeklyMetricRecord;
  weeklyHistory: InternalWeeklyMetricRecord[];
  homePlaceSharePercent: number;
}

export interface SystemErrorRecord {
  id: string;
  code: string;
  operationType: 'get' | 'list' | 'create' | 'update' | 'delete' | 'write' | 'runtime';
  module: string;
  createdAt: string;
}

export type ModerationReportTargetKind = 'wall_post' | 'community_notice';
export type ModerationReportStatus = 'open' | 'reviewed' | 'dismissed' | 'actioned';

export interface ModerationReportRecord {
  id: string;
  targetKind: ModerationReportTargetKind;
  targetId: string;
  scopeCode: string;
  scopeName: string;
  reason: string;
  reporterNote: string;
  reporterUid: string;
  status: ModerationReportStatus;
  reviewedByUid: string;
  resolutionNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPendingPlaceFactItem {
  id: string;
  placeId: string;
  placeName: string;
  placeCountry: string;
  category: string;
  title: string;
  body: string;
  sourceLabel: string;
  trustLevel: string;
  status: 'pending' | 'disputed' | 'approved' | 'rejected';
  submittedByName: string;
  createdAt: string;
}

export interface AdminPendingResourceItem {
  id: string;
  communityId: string;
  communityName: string;
  kind: string;
  title: string;
  summary: string;
  status: string;
  sensitiveKind: string;
  createdByName: string;
  createdAt: string;
}

export interface AdminPendingOpportunityItem {
  id: string;
  communityId: string;
  communityName: string;
  title: string;
  summary: string;
  askType: string;
  status: string;
  createdAt: string;
}

export interface AdminActiveCommunityDisputeSummary {
  id: string;
  communityId: string;
  communityName: string;
  targetKind: string;
  targetLabel: string;
  reason: string;
  status: string;
  alternativeAccountsCount: number;
  decisionSummary: string;
  createdAt: string;
}

export interface AdminActiveCommunityVerificationSummary {
  communityId: string;
  communityName: string;
  communityKind: string;
  selfReportedCount: number;
  communityConfirmedCount: number;
  verifiedCount: number;
  totalVerifications: number;
  openDisputesCount: number;
  closedDisputesCount: number;
  recentStewardActions: Array<{
    id: string;
    actionType: string;
    targetLabel: string;
    status: string;
    reason: string;
    createdAt: string;
  }>;
}

export interface AdminRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  isBootstrap: boolean;
  createdAt: string;
}

export interface PlaceApproverRecord {
  uid: string;
  email: string;
  displayName: string;
  appointedByUid: string;
  reason: string;
  isFallbackDefault: boolean;
  createdAt: string;
}

export interface PlatformConfigDefaultsRecord {
  id: 'defaults';
  defaultMinGroupSize: number;
  defaultActivationThreshold: number;
  stewardRequestsEnabled: boolean;
  updatedByUid: string;
  updatedAt: string;
}

export interface PaginatedAdminLogsResult {
  logs: AdminAccessLogEntry[];
  hasMore: boolean;
  lastTimestampMs: number | null;
  lastDocId: string | null;
  totalCount: number;
}

export type AdminCommunitySkewLevel =
  | 'hidden_below_minimum'
  | 'balanced'
  | 'moderate_skew'
  | 'high_skew';

export interface AdminCommunityRatioRow {
  communityCode: string;
  communityKind: Release2CommunityKind;
  status: Release2CommunityStatus;
  minGroupSize: number;
  activationThreshold: number;
  aboveMinGroupSize: boolean;
  residentCount: number | null;
  extendedCount: number | null;
  residentSharePercent: number | null;
  extendedSharePercent: number | null;
  ratioText: string;
  skewLevel: AdminCommunitySkewLevel;
  skewLabel: string;
}

export type KinSuggestionKind = 'trait' | 'fact';

export type KinSuggestionFactField =
  | 'bio'
  | 'tagline'
  | 'occupation'
  | 'currentCity'
  | 'languages'
  | 'originSummary'
  | 'lifeHighlight'
  | 'relationshipCorrection';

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
  blockedMemberId?: string | null;
  blockedEmailLower?: string | null;
  blockedName: string;
  reason: string;
  createdAt: string;
}

export type ChildGuardianRole = 'parent' | 'guardian';
export type ChildHandoverStatus = 'guardian_managed' | 'ready_at_18' | 'claimed';
export type ChildRelationshipToGuardian = 'child' | 'grandchild' | 'sibling' | 'relative' | 'other';

export interface ChildProfileRecord {
  id: string;
  numericId: number;
  guardianUid: string;
  guardianName: string;
  guardianRole: ChildGuardianRole;
  firstName: string;
  lastName: string;
  birthDate: string;
  becomesAdultAt: string;
  gender: string;
  relationshipToGuardian: ChildRelationshipToGuardian;
  originPlaceName: string;
  originPlaceCountry: string;
  avatarStyle?: AvatarStyle | null;
  approvedCloseFamilyUids: string[];
  sourceMemberId: string;
  handoverStatus: ChildHandoverStatus;
  handoverTargetEmail: string;
  handoverInviteId: string;
  claimedByUid: string;
  claimedAt: string | null;
  reviewCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChildHandoverSummary {
  id: string;
  numericId: number;
  childId: string;
  guardianUid: string;
  guardianName: string;
  childFirstName: string;
  targetEmail: string;
  shareMode: 'email' | 'link';
  status: 'pending' | 'claimed' | 'revoked';
  claimedByUid: string;
  becomesAdultAt: string;
  expiresAt: string;
  claimedAt: string | null;
  createdAt: string;
  handoverCode?: string;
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

export type SingleBranchScope = Exclude<BranchScope, 'all'>;
export type BranchWallPostType = 'text' | 'photo' | 'voice_note';
export type BranchWallMediaType = 'none' | 'photo' | 'audio';
export type BranchWallReactionType = 'heart' | 'celebrate' | 'warmth' | 'amen';
export type BranchWallReportReason =
  | 'inappropriate'
  | 'harassment'
  | 'privacy_concern'
  | 'inaccurate'
  | 'spam';
export type BranchWallFilterTab = 'all' | 'posts' | 'photos' | 'voice_notes' | 'stories' | 'events';

export interface BranchWallTaggedPerson {
  label: string;
  isLiving: boolean;
  linkedUid: string;
  personNumericId: number;
  memberId: string;
}

export interface BranchWallTaggableCandidate {
  key: string;
  label: string;
  relationshipLabel: string;
  isLiving: boolean;
  linkedUid: string;
  personNumericId: number;
  memberId: string;
  canTag: boolean;
  disabledReason?: string;
}

export interface BranchWallComment {
  id: string;
  numericId: number;
  branchKey: string;
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  canDelete: boolean;
  createdAt: string;
}

export interface BranchWallReaction {
  uid: string;
  numericId: number;
  branchKey: string;
  postId: string;
  responderName: string;
  reactionType: BranchWallReactionType;
  createdAt: string;
  updatedAt: string;
}

export interface BranchWallReport {
  id: string;
  numericId: number;
  branchKey: string;
  postId: string;
  reporterUid: string;
  reporterName: string;
  reason: BranchWallReportReason;
  details: string;
  status: 'open';
  createdAt: string;
}

export interface BranchWallPost {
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
  comments: BranchWallComment[];
  reactions: BranchWallReaction[];
  myReaction: BranchWallReactionType | null;
  reactionCounts: Record<BranchWallReactionType, number>;
  totalReactions: number;
  reports: BranchWallReport[];
  myReport: BranchWallReport | null;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccessibleWallBranch {
  branchKey: string;
  branchOwnerUid: string;
  branchOwnerName: string;
  branchId: string;
  branchScope: SingleBranchScope;
  branchRootPersonId: number;
  branchLabel: string;
  accessRole: 'owner' | BranchPermissionLevel;
  description: string;
  memberCount: number;
  isSharedOrActive?: boolean;
  invitedCount?: number;
  lastActivityAt?: string | null;
  taggableCandidates: BranchWallTaggableCandidate[];
}

// ============================================================================
// Release 2 Data Model: Community Governance, Verification, Directory, Notice & Dispute
// ============================================================================

export type Release2CommunityKind = 'village' | 'clan' | 'association' | 'other';
export type Release2CommunityStatus = 'forming' | 'active';
export type CommunityJoinMode = 'request' | 'invite_only';
export type CommunityMemberType = 'resident' | 'extended';
export type CommunityMembershipStatus = 'pending' | 'confirmed' | 'left' | 'declined';
export type CommunityStewardRole = 'founding_steward' | 'steward' | 'elder_advisor' | 'field_agent';
export type CommunityStewardGroup = 'elders' | 'women' | 'youth' | 'general';
export type CommunityStewardStatus = 'active' | 'stepped_down' | 'removed';
export type CommunityStewardActionType =
  | 'activate_community'
  | 'confirm_member'
  | 'remove_member'
  | 'appoint_steward'
  | 'grant_steward'
  | 'remove_steward'
  | 'handover_steward'
  | 'approve_opportunity'
  | 'publish_leader'
  | 'approve_verification'
  | 'moderate_notice'
  | 'resolve_dispute'
  | 'update_rules'
  | 'cross_community_share';
export type CommunityStewardActionStatus = 'proposed' | 'approved' | 'rejected' | 'executed';
export type CommunityVerificationTier = 'self-reported' | 'community-confirmed' | 'verified';
export type CommunityVerificationRecordType =
  | 'membership'
  | 'lineage'
  | 'place_heritage'
  | 'directory_entry'
  | 'organisation'
  | 'custom_claim';
export type CommunityDirectoryEntryKind = 'person' | 'organisation' | 'enterprise';
export type CommunityNoticeCategory = 'announcement' | 'event' | 'request';
export type CommunityNoticeStatus = 'draft' | 'published' | 'archived';
export type CommunityNoticeModerationState = 'pending' | 'approved' | 'flagged' | 'removed';
export type CommunityNoticeReportReason = BranchWallReportReason;
export type CommunityResourceKind = 'document' | 'contact' | 'opportunity';
export type CommunityResourceAskType =
  | ''
  | 'needs_support'
  | 'open_to_investment'
  | 'skills_wanted'
  | 'partnership';
export type CommunityTrustLabel =
  | 'official_record'
  | 'open_data'
  | 'estimated'
  | 'community_verified';
export type CommunityResourceStatus = 'published' | 'waiting_approval' | 'returned';
export type CommunityPollStatus = 'open' | 'closed';
export type CommunityDisputeTargetType =
  | 'lineage'
  | 'clan'
  | 'land'
  | 'membership'
  | 'directory_entry'
  | 'verification'
  | 'notice'
  | 'other';
export type CommunityDisputeStatus =
  | 'open'
  | 'contested'
  | 'under_review'
  | 'resolved'
  | 'dismissed';
export type CommunityDisputeOutcome =
  | 'pending'
  | 'remains_contested'
  | 'dual_accounts_published'
  | 'record_amended'
  | 'dismissed';

export interface Release2Community {
  id: string;
  numericId: number;
  name: string;
  communityKind: Release2CommunityKind;
  country: string;
  region: string;
  district: string;
  village: string;
  description: string;
  photoUrl?: string;
  joinMode?: CommunityJoinMode;
  status: Release2CommunityStatus;
  minGroupSize: number;
  activationThreshold: number;
  activationProgressPercent: number;
  residentDisplayCount: number | null;
  extendedDisplayCount: number | null;
  stewardCount: number;
  hasVettedSteward?: boolean;
  rulesText: string;
  creatorUid: string;
  lastGovernanceActionId: string;
  publicProfileSettings?: CommunityPublicVisibilitySettings;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityDiscovery {
  id: string;
  numericId: number;
  communityId: string;
  name: string;
  communityKind: Release2CommunityKind;
  country: string;
  region: string;
  district: string;
  village: string;
  photoUrl?: string;
  joinMode?: CommunityJoinMode;
  status: Release2CommunityStatus;
  hasVettedSteward?: boolean;
  searchTerms: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityMembershipSummary {
  communityId: string;
  discovery: CommunityDiscovery;
  community: Release2Community | null;
  membership: CommunityMembership;
  isSteward: boolean;
  stewardRole: CommunityStewardRole | null;
  mySteward?: CommunitySteward | null;
  myDirectoryEntry?: CommunityDirectoryEntry | null;
  publicProfile?: CommunityPublicProfile | null;
}

export interface CommunityCounterLedger {
  id: 'summary';
  communityId: string;
  residentConfirmedCount: number;
  extendedConfirmedCount: number;
  updatedAt: string;
}

export interface CommunityVouchSignal {
  uid: string;
  vouchedAtIso: string;
  isNewAccount: boolean;
  accountAgeDays: number;
}

export type CommunityVouchAnomalyKind =
  | 'new_account_vouches'
  | 'rapid_vouch_burst'
  | 'high_volume_voucher'
  | 'mutual_vouch_pair';

export interface CommunityVouchAnomaly {
  id: string;
  targetCollection: 'memberships' | 'verifications';
  targetId: string;
  targetLabel: string;
  kind: CommunityVouchAnomalyKind;
  severity: 'notice' | 'warning';
  message: string;
}

export interface CommunityMembership {
  id: string;
  numericId: number;
  communityId: string;
  personUid: string;
  personDisplayName: string;
  memberType: CommunityMemberType;
  status: CommunityMembershipStatus;
  declaredOrigin?: string;
  inviteId?: string;
  vouchers: string[];
  vouchSignals: CommunityVouchSignal[];
  verificationTier: CommunityVerificationTier;
  verificationEvidenceNote: string;
  verifiedByUid: string;
  verifiedByRole: '' | CommunityStewardRole;
  verifiedAtIso: string;
  consentRecordId: string;
  consentGranted: boolean;
  consentedAtIso: string;
  revokedAtIso: string;
  approvedByStewardUids: string[];
  stewardActionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunitySteward {
  id: string;
  numericId: number;
  communityId: string;
  personUid: string;
  personDisplayName: string;
  role: CommunityStewardRole;
  roleTitle?: string;
  stewardGroup?: CommunityStewardGroup;
  showNameOnProfile?: boolean;
  status: CommunityStewardStatus;
  appointedByUid: string;
  coApprovedByUid: string;
  stewardActionId: string;
  appointedAtIso: string;
  vettedByAdminUid?: string;
  vettedAtIso?: string;
  inviteId?: string;
  requestId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityStewardActionProposedData {
  rulesText?: string;
  description?: string;
  role?: 'steward' | 'elder_advisor' | 'field_agent';
  roleTitle?: string;
  stewardGroup?: CommunityStewardGroup;
  targetName?: string;
  reason?: string;
  evidenceNote?: string;
  moderationState?: CommunityNoticeModerationState;
  moderationNote?: string;
  publicProfileSettings?: CommunityPublicVisibilitySettings;
  disputeStatus?: CommunityDisputeStatus;
  disputeOutcome?: CommunityDisputeOutcome;
  stewardDecision?: string;
}

export interface CommunityStewardAction {
  id: string;
  numericId: number;
  communityId: string;
  actionType: CommunityStewardActionType;
  initiatorStewardUid: string;
  approverStewardUids: string[];
  targetCollection: string;
  targetId: string;
  summary: string;
  rulesClause: string;
  status: CommunityStewardActionStatus;
  rejectedByUid: string;
  proposedData?: CommunityStewardActionProposedData;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityVerification {
  id: string;
  numericId: number;
  communityId: string;
  recordType: CommunityVerificationRecordType;
  recordId: string;
  subjectUid: string;
  tier: CommunityVerificationTier;
  confirmedByUids: string[];
  vouchSignals: CommunityVouchSignal[];
  stewardActionId: string;
  evidenceNote: string;
  verifiedByUid: string;
  verifiedByRole: '' | CommunityStewardRole;
  verifiedAtIso: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityDirectoryListingFields {
  showDisplayName: boolean;
  showSkills: boolean;
  showMemberType: boolean;
  showRoleOrCraft: boolean;
  showLocality: boolean;
  showHeritageOrigin: boolean;
  showBio: boolean;
  showLanguages: boolean;
  showContactNote: boolean;
}

export interface CommunityDirectoryEntry {
  id: string;
  numericId: number;
  communityId: string;
  ownerUid: string;
  entryKind: CommunityDirectoryEntryKind;
  listed: boolean;
  listingFields: CommunityDirectoryListingFields;
  displayName: string;
  skills: string;
  memberTypeLabel: '' | CommunityMemberType;
  roleOrCraft: string;
  locality: string;
  heritageOrigin: string;
  bio: string;
  languages: string[];
  contactNote: string;
  verificationTier: CommunityVerificationTier;
  verificationId: string;
  consentGrantedAtIso: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityNoticeReport {
  id: string;
  numericId: number;
  communityId: string;
  noticeId: string;
  reporterUid: string;
  reporterName: string;
  reporterMemberType: CommunityMemberType;
  reason: CommunityNoticeReportReason;
  details: string;
  status: 'open';
  createdAt: string;
}

export interface CommunityNotice {
  id: string;
  numericId: number;
  communityId: string;
  authorUid: string;
  authorName: string;
  authorMemberType: CommunityMemberType;
  category: CommunityNoticeCategory;
  eventDate: string;
  eventLocation: string;
  title: string;
  text: string;
  pinned?: boolean;
  pinnedAtIso?: string;
  status: CommunityNoticeStatus;
  moderationState: CommunityNoticeModerationState;
  moderatedByStewardUids: string[];
  moderationActionId: string;
  moderationNote: string;
  rulesClause: string;
  reportCount: number;
  reports?: CommunityNoticeReport[];
  myReport?: CommunityNoticeReport | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityInvite {
  id: string;
  numericId: number;
  communityId: string;
  memberTypeDefault: CommunityMemberType;
  createdByUid: string;
  createdByName: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityResource {
  id: string;
  numericId: number;
  communityId: string;
  resourceKind: CommunityResourceKind;
  title: string;
  description: string;
  documentUrl: string;
  contactName: string;
  contactDetails: string;
  contactUid: string;
  askType: CommunityResourceAskType;
  trustLabel: CommunityTrustLabel;
  involvesLandOrLeaders: boolean;
  status: CommunityResourceStatus;
  reviewNote: string;
  createdByUid: string;
  createdByName: string;
  approvedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPollOption {
  id: string;
  label: string;
  votes: number;
}

export interface CommunityPoll {
  id: string;
  numericId: number;
  communityId: string;
  question: string;
  description: string;
  closesNote: string;
  status: CommunityPollStatus;
  options: CommunityPollOption[];
  totalVotes: number;
  createdByUid: string;
  createdByName: string;
  closedByUid: string;
  closedAtIso: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPollVote {
  id: string;
  numericId: number;
  communityId: string;
  pollId: string;
  voterUid: string;
  optionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityDisputeAlternativeAccount {
  id: string;
  authorUid: string;
  authorName: string;
  accountText: string;
  recordedAtIso: string;
}

export interface CommunityDisputeAuditEntry {
  id: string;
  actorUid: string;
  action: string;
  note: string;
  recordedAtIso: string;
}

export interface CommunityDispute {
  id: string;
  numericId: number;
  communityId: string;
  raisedByUid: string;
  raisedByName: string;
  targetRecordType: CommunityDisputeTargetType;
  targetRecordId: string;
  reason: string;
  status: CommunityDisputeStatus;
  stewardDecision: string;
  outcome: CommunityDisputeOutcome;
  stewardActionId: string;
  stewardApproverUids: string[];
  alternativeAccounts: CommunityDisputeAlternativeAccount[];
  auditTrail: CommunityDisputeAuditEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPublicVisibilitySettings {
  visibleToNonMembers: boolean;
  showName: boolean;
  showLocation: boolean;
  showDescription: boolean;
  showRules: boolean;
  showNamedStewards: boolean;
  showMemberCounts: boolean;
  showHeritageMap: boolean;
}

export interface CommunityNamedStewardCard {
  uid: string;
  displayName: string;
  role: CommunityStewardRole;
  stewardGroup: CommunityStewardGroup;
}

export type HeritageLinkLevel = 'ward' | 'community';
export type HeritageLinkKind =
  | 'ancestral_origin'
  | 'sister_community'
  | 'diaspora_branch'
  | 'historical_route';

export interface CommunityHeritageLink {
  id: string;
  numericId: number;
  communityId: string;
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
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  tier: CommunityVerificationTier;
  verificationId: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPublicHeritageLink {
  id: string;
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
  originLat: number;
  originLng: number;
  destinationLat: number;
  destinationLng: number;
  tier: CommunityVerificationTier;
}

export interface CommunityPublicProfile {
  id: string;
  numericId: number;
  communityId: string;
  enabled: boolean;
  visibility: CommunityPublicVisibilitySettings;
  name: string;
  communityKind: '' | Release2CommunityKind;
  country: string;
  region: string;
  district: string;
  village: string;
  description: string;
  rulesText: string;
  communityStatus: Release2CommunityStatus;
  minGroupSize: number;
  residentDisplayCount: number | null;
  extendedDisplayCount: number | null;
  namedStewards: CommunityNamedStewardCard[];
  heritageLinks: CommunityPublicHeritageLink[];
  stewardActionId: string;
  updatedAt: string;
}

// ============================================================================
// Discover: Public Places, Place Facts, Public Opportunities, Enquiries,
// Opt-In Discoverable People & Non-Relative Connections
// ============================================================================

export type PlaceFactCategory =
  | 'overview'
  | 'population'
  | 'history'
  | 'services'
  | 'needs'
  | 'land_resources'
  | 'leadership'
  | 'stories'
  | 'did_you_know';

export type PlaceFactConfidence = 'high' | 'medium' | 'low';

export type PlaceFactStatus = 'pending' | 'approved' | 'rejected';

export interface PublicPlaceRecord {
  id: string;
  name: string;
  district: string;
  region: string;
  country: string;
  summary: string;
  photoUrl: string;
  alternateNames: string[];
  approverEmail: string;
  communityId: string;
  spotlightEligible: boolean;
  approvedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaceFactRecord {
  id: string;
  placeId: string;
  category: PlaceFactCategory;
  title: string;
  summary: string;
  source: string;
  licence: string;
  retrievedAt: string;
  confidence: PlaceFactConfidence;
  trustLabel: CommunityTrustLabel;
  verifiedByUid: string;
  verifiedByName: string;
  correctionOfFactId: string;
  status: PlaceFactStatus;
  submittedByUid: string;
  approvedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlaceTarget {
  placeId?: string;
  name: string;
  district?: string;
  region?: string;
  country?: string;
  communityId?: string;
}

export interface PlacePageData {
  place: PublicPlaceRecord | null;
  displayName: string;
  district: string;
  region: string;
  country: string;
  approvedFacts: PlaceFactRecord[];
  myPendingFacts: PlaceFactRecord[];
  pendingReviewFacts: PlaceFactRecord[];
  community: CommunityDiscovery | null;
  membershipStatus: CommunityMembershipStatus | null;
  peopleFromHere: DiscoverablePersonRecord[];
  opportunities: PublicOpportunityRecord[];
  isUserFromHere: boolean;
  userPlaceConnection: PlaceWithConnection | null;
  isPlaceApprover: boolean;
  isLinkedCommunitySteward: boolean;
  minGroupSize: number;
}

export interface PublicOpportunityRecord {
  id: string;
  communityId: string;
  communityName: string;
  resourceId: string;
  placeName: string;
  district: string;
  region: string;
  country: string;
  title: string;
  description: string;
  askType: Exclude<CommunityResourceAskType, ''>;
  trustLabel: CommunityTrustLabel;
  contactName: string;
  contactDetails: string;
  status: 'published' | 'archived';
  approvedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export type OpportunityEnquiryPersona = 'member' | 'diaspora' | 'partner';
export type OpportunityEnquiryStatus = 'sent' | 'reviewed' | 'closed';

export interface OpportunityEnquiryRecord {
  id: string;
  communityId: string;
  opportunityId: string;
  opportunityTitle: string;
  senderUid: string;
  senderName: string;
  persona: OpportunityEnquiryPersona;
  note: string;
  status: OpportunityEnquiryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DiscoverablePersonRecord {
  uid: string;
  displayName: string;
  avatarUrl: string;
  placeNames: string[];
  placeKeys: string[];
  communityIds: string[];
  communityNames: string[];
  enabled: boolean;
  updatedAt: string;
}

export type ConnectionRequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export type ConnectionLabelType = 'friend' | 'colleague' | 'neighbour' | 'other';

export interface ConnectionLabelRecord {
  ownerUid: string;
  otherUid: string;
  label: ConnectionLabelType;
  updatedAt: string;
}

export interface ConnectionRequestRecord {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  toName: string;
  reason: string;
  message?: string;
  status: ConnectionRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PersonConnectionRecord {
  id: string;
  memberUids: [string, string];
  uidA: string;
  nameA: string;
  uidB: string;
  nameB: string;
  requestId: string;
  reason: string;
  createdAt: string;
}

export interface EnrichedConnectionItem {
  connection: PersonConnectionRecord;
  otherUid: string;
  otherName: string;
  avatarUrl: string;
  placeName: string;
  label: ConnectionLabelType | null;
}

export interface PeopleSuggestionItem {
  uid: string;
  displayName: string;
  avatarUrl: string;
  reason: string;
  sharedType: 'place' | 'community' | 'mutual';
}

// ============================================================================
// Profile Sections & Per-Section Backend Audience Enforcement
// ============================================================================

export type ProfileSectionKey =
  | 'about'
  | 'places'
  | 'family'
  | 'connections'
  | 'communities'
  | 'traits'
  | 'highlights';

export type ProfileAudienceLevel =
  | 'everyone'
  | 'family_and_connections'
  | 'family'
  | 'only_me';

export type ProfileVerificationStatus = 'verified' | 'pending' | 'unverified';

export interface ProfileSectionHeader {
  uid: string;
  displayName: string;
  tagline: string;
  avatarUrl: string;
  avatarStyle: AvatarStyle;
  verificationStatus: ProfileVerificationStatus;
  placeOfOriginName: string;
  placeOfOriginCountry: string;
  discoverable: boolean;
  allowedFamilyUids: string[];
  updatedAt: string;
}

export interface ProfileSectionRecord {
  sectionKey: ProfileSectionKey;
  ownerUid: string;
  audience: ProfileAudienceLevel;
  bio: string;
  languages: string[];
  originPlace: string;
  originCountry: string;
  currentCity: string;
  work: string;
  school: string;
  items: string[];
  updatedAt: string;
}

export interface OtherPersonProfileData {
  uid: string;
  header: ProfileSectionHeader | null;
  sections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>>;
  relationStatus: 'connected' | 'requested_outgoing' | 'requested_incoming' | 'family' | 'none';
  connectionRecord: PersonConnectionRecord | null;
  pendingRequest: ConnectionRequestRecord | null;
  privateLabel: ConnectionLabelType | null;
  commonItems: string[];
  suggestionReasons: string[];
  sharedFamilyBranchContext?: {
    ownerName: string;
    branchLabel: string;
  } | null;
}

// ============================================================================
// Private & Group Messaging
// ============================================================================

export type ConversationKind = 'direct' | 'group' | 'community' | 'family';

export interface ConversationRecord {
  id: string;
  kind: ConversationKind;
  memberUids: string[];
  name: string;
  photoUrl: string;
  adminUid: string;
  contextCommunityId?: string;
  participantNames: Record<string, string>;
  lastMessageText: string;
  lastMessageSenderUid: string;
  lastMessageAt: string;
  lastMessageMs: number;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl: string;
  text: string;
  attachmentUrl: string;
  attachmentType: '' | 'photo';
  createdAt: string;
  createdAtMs: number;
}

export interface ConversationStateRecord {
  convId: string;
  lastReadCount: number;
  muted: boolean;
  updatedAt: string;
}

export interface MessageablePerson {
  uid: string;
  displayName: string;
  avatarUrl: string;
  category: 'connection' | 'family';
  badgeLabel: string;
  placeName: string;
}

export interface LiveGroupChatTarget {
  convId: string;
  kind: 'community' | 'family';
  targetId: string;
  name: string;
  memberNames: string[];
}

export type OpenChatTarget =
  | {
      kind: 'direct';
      uid: string;
      displayName: string;
      avatarUrl?: string;
      subtitle?: string;
      contextCommunityId?: string;
    }
  | {
      kind: 'community';
      communityId: string;
      name: string;
    }
  | {
      kind: 'family';
      familyGroupId: string;
      name: string;
    }
  | {
      kind: 'conversation';
      convId: string;
    };

export type WorkspaceTab =
  | 'overview'
  | 'profile'
  | 'heritage_map'
  | 'directory'
  | 'notices'
  | 'disputes'
  | 'rules'
  | 'steward_tools';

// ============================================================================
// Steward Requests & Admin Steward Invitations
// ============================================================================

export type StewardRequestKind = 'start_new' | 'join_steward';
export type StewardRequestCommunityKind = 'community' | 'clan' | 'association' | 'other';
export type StewardRequestStatus =
  | 'pending'
  | 'needs_info'
  | 'approved'
  | 'declined'
  | 'withdrawn';
export type StewardRefereeStatus = 'not_contacted' | 'confirmed' | 'unconfirmed';

export interface StewardEvidenceFile {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storagePath: string;
  uploadedAtIso: string;
}

export interface StewardRefereeRecord {
  name: string;
  contact: string;
  status: StewardRefereeStatus;
}

export interface StewardRequestTimelineEntry {
  event?: string;
  label: string;
  detail?: string;
  actorUid?: string;
  actorLabel?: string;
  atIso: string;
}

export interface StewardRequestRecord {
  id: string;
  requestKind: StewardRequestKind;
  communityKind: StewardRequestCommunityKind;
  communityId: string;
  communityName: string;
  placeId: string;
  placeName: string;
  country: string;
  region: string;
  district: string;
  village: string;
  reason: string;
  evidenceFiles: StewardEvidenceFile[];
  referees: StewardRefereeRecord[];
  declarationAccepted: boolean;
  applicantUid: string;
  applicantName: string;
  applicantEmail: string;
  applicantOriginPlace: string;
  status: StewardRequestStatus;
  reviewerMessage: string;
  reviewerUid: string;
  decidedAtIso: string;
  timeline: StewardRequestTimelineEntry[];
  duplicateWarningCommunityId: string;
  createdAt: string;
  updatedAt: string;
}

export type StewardInviteStatus = 'pending' | 'accepted' | 'declined' | 'revoked';

export interface StewardInviteRecord {
  id: string;
  communityId: string;
  communityName: string;
  inviteeEmail: string;
  role: 'founding_steward' | 'steward' | 'elder_advisor';
  message: string;
  invitedByUid: string;
  invitedByName: string;
  status: StewardInviteStatus;
  acceptedByUid: string;
  respondedAtIso: string;
  createdAt: string;
  updatedAt: string;
}

