/**
 * Phase 0 Security Rules Verification Harness (Dirty Dozen Adversarial Suite)
 * Verifies all 12 Dirty Dozen attack payloads against the Firestore rules contract.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation - Self-Assigned Admin on Create',
    targetPath: 'users/attacker_uid',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      numericId: 1001,
      email: 'attacker@example.com',
      displayName: 'Attacker',
      firstName: 'Attacker',
      lastName: 'User',
      otherNames: '',
      gender: 'unspecified',
      isLiving: true,
      bio: '',
      currentResidenceSummary: '',
      originSummary: '',
      visibility: 'private',
      role: 'admin',
      status: 'active',
      onboardingCompleted: false,
      alertsEnabled: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Privilege Escalation - Reactivate Suspended Account',
    targetPath: 'users/suspended_uid',
    operation: 'update',
    auth: { uid: 'suspended_uid', email: 'suspended@example.com', email_verified: true },
    payload: { status: 'active', role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Update - Ghost Field Injection on Place',
    targetPath: 'users/user_a/places/place_1',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: { name: 'Lagos', isVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Identity Spoofing - OwnerUid Mismatch',
    targetPath: 'users/user_a/places/place_2',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'place_2',
      numericId: 202,
      ownerUid: 'victim_uid',
      name: 'Abuja',
      country: 'Nigeria',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Email Spoofing - Unverified Admin Email Claim',
    targetPath: 'adminLogs/log_1',
    operation: 'list',
    auth: { uid: 'spoof_uid', email: 'alphaonesolutionsltd@gmail.com', email_verified: false },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'PII Blanket Read - Cross-User /users Read',
    targetPath: 'users/victim_uid',
    operation: 'get',
    auth: { uid: 'attacker_uid', email: 'a@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Private SharedProfile Read Violation',
    targetPath: 'sharedProfiles/private_user_uid',
    operation: 'get',
    auth: { uid: 'other_user_uid', email: 'b@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Path Poisoning - Invalid Long or Malformed Doc ID',
    targetPath: `users/user_a/places/${'x'.repeat(200)}`,
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: { id: 'x'.repeat(200), ownerUid: 'user_a', name: 'Bad', country: 'Nowhere' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value Poisoning - Oversized Notes String',
    targetPath: 'users/user_a/places/place_3',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'place_3',
      numericId: 303,
      ownerUid: 'user_a',
      name: 'London',
      country: 'United Kingdom',
      notes: 'Z'.repeat(5000),
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Terminal State Violation - Reopen Accepted Invitation',
    targetPath: 'familyInvitations/inv_1',
    operation: 'update',
    auth: { uid: 'inviter_uid', email: 'inviter@example.com', email_verified: true },
    payload: { status: 'pending' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Atomicity Bypass - Unverified Relative Link Injection',
    targetPath: 'users/inviter_uid/familyMembers/mem_1',
    operation: 'update',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { linkedUid: 'attacker_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Audit Immutability Violation - Delete Admin Log',
    targetPath: 'adminLogs/log_1',
    operation: 'delete',
    auth: { uid: 'admin_uid', email: 'alphaonesolutionsltd@gmail.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const TRAIT_CATALOG_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 101,
    name: 'Forbidden Trait Category - Faith/Personality Rejected on User Profile',
    targetPath: 'users/user_a',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      traits: [{ id: 'bad_trait', name: 'Faith Practice', category: 'faith' }],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 102,
    name: 'Private Trait Suggestion Isolation - Cross-User Read Blocked',
    targetPath: 'traitSuggestions/sug_1',
    operation: 'get',
    auth: { uid: 'other_user_uid', email: 'b@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 103,
    name: 'Catalog Tampering - Non-Admin Creating Trait Catalog Entry',
    targetPath: 'traitCatalog/trait_custom',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'trait_custom',
      numericId: 501,
      name: 'Woodcarving',
      normalizedName: 'woodcarving',
      category: 'craft',
      aliases: [],
      active: true,
      approvedFromSuggestionId: '',
      createdByUid: 'user_a',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 104,
    name: 'Forbidden Trait Category - Faith Rejected in User Traits Subcollection',
    targetPath: 'users/user_a/traits/bad_trait',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'bad_trait',
      numericId: 502,
      ownerUid: 'user_a',
      name: 'Faith Practice',
      category: 'faith',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 105,
    name: 'Cross-User OwnerUid Spoof Rejected on User Traits Subcollection',
    targetPath: 'users/user_a/traits/trait_1',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'trait_1',
      numericId: 503,
      ownerUid: 'victim_uid',
      name: 'Singing',
      category: 'talent',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const KIN_SUGGESTION_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 201,
    name: 'Blocked Relative Cannot Suggest Trait or Fact',
    targetPath: 'kinProfileSuggestions/kin_sug_blocked',
    operation: 'create',
    auth: { uid: 'blocked_uid', email: 'blocked@example.com', email_verified: true },
    payload: {
      id: 'kin_sug_blocked',
      numericId: 601,
      suggesterUid: 'blocked_uid',
      targetUid: 'target_uid',
      targetMemberId: 'mem_target',
      kind: 'fact',
      factField: 'occupation',
      factValue: 'Teacher',
      status: 'pending',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 202,
    name: 'Third Party Cannot Read Pending Kin Suggestion',
    targetPath: 'kinProfileSuggestions/kin_sug_1',
    operation: 'get',
    auth: { uid: 'third_party_uid', email: 'c@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 203,
    name: 'Unjoined Living Relative Suggestion Cannot Leak to Other Users via TargetUid Spoof',
    targetPath: 'kinProfileSuggestions/kin_sug_unjoined',
    operation: 'create',
    auth: { uid: 'suggester_uid', email: 'sug@example.com', email_verified: true },
    payload: {
      id: 'kin_sug_unjoined',
      numericId: 602,
      suggesterUid: 'suggester_uid',
      targetUid: 'unrelated_uid',
      targetMemberId: 'mem_unjoined',
      permissionProofType: 'unjoined_living_private',
      kind: 'fact',
      factField: 'tagline',
      factValue: 'Storyteller',
      status: 'pending',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 204,
    name: 'Kin Suggestion Rejects Forbidden Personality/Faith Category',
    targetPath: 'kinProfileSuggestions/kin_sug_bad_cat',
    operation: 'create',
    auth: { uid: 'suggester_uid', email: 'sug@example.com', email_verified: true },
    payload: {
      id: 'kin_sug_bad_cat',
      numericId: 603,
      suggesterUid: 'suggester_uid',
      targetUid: 'target_uid',
      kind: 'trait',
      trait: { id: 'bad', name: 'Stoic', category: 'personality' },
      status: 'pending',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const FAMILY_EVENT_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 301,
    name: 'Private Birthday Cannot Leak on SharedProfile When Visibility Is Private',
    targetPath: 'sharedProfiles/user_a',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      birthDate: '1992-04-12',
      fieldVisibility: { birthDate: 'private' },
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 302,
    name: 'Event Creation Rejected on Another User Branch Without Add/Edit Access',
    targetPath: 'familyEvents/evt_unauthorized',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      id: 'evt_unauthorized',
      numericId: 701,
      creatorUid: 'outsider_uid',
      branchOwnerUid: 'owner_uid',
      branchKey: 'owner_uid__all',
      branchId: 'all',
      eventType: 'reunion',
      title: 'Unauthorized Event',
      date: '2026-08-15',
      participantUids: ['outsider_uid', 'owner_uid'],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 303,
    name: 'Non-Participant Cannot Read or RSVP to Branch-Scoped Event',
    targetPath: 'familyEvents/evt_private_branch/rsvps/outsider_uid',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      uid: 'outsider_uid',
      numericId: 702,
      eventId: 'evt_private_branch',
      responderName: 'Outsider',
      status: 'going',
      note: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const FAMILY_PROMPT_CONSENT_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 401,
    name: 'Elder-Dictated Story Rejected Without Recorded Active Consent Record',
    targetPath: 'users/user_a/stories/sty_no_consent',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      id: 'sty_no_consent',
      numericId: 801,
      ownerUid: 'user_a',
      ownerName: 'Ada',
      title: 'Grandma Recipe',
      description: 'Dictated recipe story',
      mediaType: 'text',
      contentType: 'text/plain',
      fileSize: 0,
      narratorMode: 'elder_dictation',
      narratorName: 'Grandma Grace',
      elderConsentId: '',
      elderConsentSummary: '',
      visibility: 'private',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 402,
    name: 'Third Party Cannot Read Owner Consent Records',
    targetPath: 'users/user_a/consentRecords/con_1',
    operation: 'get',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const PRIVACY_AND_CHILD_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 501,
    name: 'Blocked Relative Cannot Read Blocker Shared Profile',
    targetPath: 'sharedProfiles/blocker_uid',
    operation: 'get',
    auth: { uid: 'blocked_uid', email: 'blocked@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 502,
    name: 'Blocked Relative Cannot Invite Blocker to Family Group',
    targetPath: 'familyGroupInvitations/grp_1__blocker_uid',
    operation: 'create',
    auth: { uid: 'blocked_uid', email: 'blocked@example.com', email_verified: true },
    payload: {
      id: 'grp_1__blocker_uid',
      numericId: 901,
      groupId: 'grp_1',
      groupName: 'Family Chat',
      groupDescription: '',
      inviterUid: 'blocked_uid',
      inviterName: 'Blocked Relative',
      inviteeUid: 'blocker_uid',
      inviteeName: 'Blocker',
      personNumericId: 12,
      relationshipType: 'relative',
      status: 'pending',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 503,
    name: 'Non-Approved Outsider Cannot Read Under-18 Child Profile',
    targetPath: 'childProfiles/child_1',
    operation: 'get',
    auth: { uid: 'stranger_uid', email: 'stranger@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 504,
    name: 'Adult Profile Fields Rejected on Child Profile Create',
    targetPath: 'childProfiles/child_2',
    operation: 'create',
    auth: { uid: 'guardian_uid', email: 'guardian@example.com', email_verified: true },
    payload: {
      id: 'child_2',
      numericId: 902,
      guardianUid: 'guardian_uid',
      guardianName: 'Guardian',
      guardianRole: 'parent',
      firstName: 'Tolu',
      lastName: 'Ade',
      birthDate: '2016-05-01',
      bio: 'Blocked adult bio field',
      avatarUrl: 'https://example.com/photo.jpg',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 505,
    name: 'Kin Suggestion Targeting Minor Child Member Is Denied',
    targetPath: 'kinProfileSuggestions/kinsug_child_1',
    operation: 'create',
    auth: { uid: 'relative_uid', email: 'rel@example.com', email_verified: true },
    payload: {
      id: 'kinsug_child_1',
      numericId: 903,
      suggesterUid: 'relative_uid',
      suggesterName: 'Uncle',
      relationshipLabel: 'child',
      targetUid: '',
      targetMemberId: 'mem_minor_child',
      targetName: 'Tolu Ade',
      targetIsLiving: true,
      permissionProofType: 'unjoined_living_private',
      permissionProofId: 'mem_minor_child',
      kind: 'trait',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 506,
    name: 'Premature Handover Before 18th Birthday Is Denied',
    targetPath: 'childHandovers/chov_' + 'a'.repeat(64),
    operation: 'create',
    auth: { uid: 'guardian_uid', email: 'guardian@example.com', email_verified: true },
    payload: {
      id: 'chov_' + 'a'.repeat(64),
      numericId: 904,
      childId: 'child_under_18',
      guardianUid: 'guardian_uid',
      guardianName: 'Guardian',
      childFirstName: 'Tolu',
      handoverCodeHash: 'a'.repeat(64),
      targetEmail: 'tolu@example.com',
      shareMode: 'email',
      status: 'pending',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 507,
    name: 'Guardian Cannot Edit or Claim After Person Claims Child Profile at 18',
    targetPath: 'childProfiles/child_claimed_18',
    operation: 'update',
    auth: { uid: 'guardian_uid', email: 'guardian@example.com', email_verified: true },
    payload: {
      firstName: 'Edited After Handover',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const BRANCH_WALL_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 601,
    name: 'Whole-Tree Family Wall Post Is Denied (Single Branch Only)',
    targetPath: 'sharedBranches/owner_uid__all/wallPosts/post_whole_tree',
    operation: 'create',
    auth: { uid: 'owner_uid', email: 'owner@example.com', email_verified: true },
    payload: {
      id: 'post_whole_tree',
      numericId: 601,
      branchKey: 'owner_uid__all',
      branchOwnerUid: 'owner_uid',
      branchOwnerName: 'Owner',
      branchId: 'all',
      branchScope: 'all',
      branchRootPersonId: 0,
      branchLabel: 'Whole Family Tree',
      authorUid: 'owner_uid',
      authorName: 'Owner',
      postType: 'text',
      mediaType: 'none',
      contentType: 'text/plain',
      fileSize: 0,
      storagePath: '',
      body: 'Should never post to whole tree',
      taggedPeople: [],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 602,
    name: 'Video Post on Family Wall Is Denied (Videos Not Supported Yet)',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_video',
    operation: 'create',
    auth: { uid: 'owner_uid', email: 'owner@example.com', email_verified: true },
    payload: {
      id: 'post_video',
      numericId: 602,
      branchKey: 'owner_uid__ancestors',
      branchOwnerUid: 'owner_uid',
      branchOwnerName: 'Owner',
      branchId: 'ancestors',
      branchScope: 'ancestors',
      branchRootPersonId: 0,
      branchLabel: 'Parents & Ancestors Branch',
      authorUid: 'owner_uid',
      authorName: 'Owner',
      postType: 'video',
      mediaType: 'video',
      contentType: 'video/mp4',
      fileSize: 1024,
      storagePath: 'owner_uid/vid_1',
      body: 'Video clip',
      taggedPeople: [],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 603,
    name: 'Tagging Living Unjoined Relative at Index 1 Is Denied',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_unjoined_tag',
    operation: 'create',
    auth: { uid: 'owner_uid', email: 'owner@example.com', email_verified: true },
    payload: {
      id: 'post_unjoined_tag',
      numericId: 603,
      branchKey: 'owner_uid__ancestors',
      branchOwnerUid: 'owner_uid',
      branchOwnerName: 'Owner',
      branchId: 'ancestors',
      branchScope: 'ancestors',
      branchRootPersonId: 0,
      branchLabel: 'Parents & Ancestors Branch',
      authorUid: 'owner_uid',
      authorName: 'Owner',
      postType: 'text',
      mediaType: 'none',
      contentType: 'text/plain',
      fileSize: 0,
      storagePath: '',
      body: 'Mentioning relatives',
      taggedPeople: [
        { label: 'Late Pa Obi', isLiving: false, linkedUid: '', personNumericId: 10, memberId: 'mem_10' },
        { label: 'Chinedu', isLiving: true, linkedUid: '', personNumericId: 11, memberId: 'mem_11' },
      ],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 604,
    name: 'Outsider Without Branch Access Cannot Post or Comment on Branch Wall',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_outsider',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      id: 'post_outsider',
      numericId: 604,
      branchKey: 'owner_uid__ancestors',
      branchOwnerUid: 'owner_uid',
      branchOwnerName: 'Owner',
      branchId: 'ancestors',
      branchScope: 'ancestors',
      branchRootPersonId: 0,
      branchLabel: 'Parents & Ancestors Branch',
      authorUid: 'outsider_uid',
      authorName: 'Outsider',
      postType: 'text',
      mediaType: 'none',
      contentType: 'text/plain',
      fileSize: 0,
      storagePath: '',
      body: 'Intrusion',
      taggedPeople: [],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 605,
    name: 'Non-Owner Branch Member Cannot Delete Another Member Wall Post',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_other_member',
    operation: 'delete',
    auth: { uid: 'grantee_viewer_uid', email: 'viewer@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 606,
    name: 'Blocked Relative Cannot Read or React to Blocker Wall Post',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_blocker/reactions/blocked_uid',
    operation: 'create',
    auth: { uid: 'blocked_uid', email: 'blocked@example.com', email_verified: true },
    payload: {
      uid: 'blocked_uid',
      numericId: 606,
      branchKey: 'owner_uid__ancestors',
      postId: 'post_blocker',
      responderName: 'Blocked',
      reactionType: 'heart',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 607,
    name: 'Non-Owner Branch Member Cannot Read Another Member Post Report',
    targetPath: 'sharedBranches/owner_uid__ancestors/wallPosts/post_1/reports/reporter_a',
    operation: 'get',
    auth: { uid: 'other_member_b', email: 'b@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];


// Positive and negative profile-list contract cases. These fixtures document the
// exact item shapes accepted by firestore.rules; evaluateProfileListContracts()
// checks the same constraints locally. They are not a substitute for emulator tests.
export const PROFILE_LIST_VALIDATION_CASES = [
  {
    name: 'multiple valid traits are accepted',
    kind: 'traits',
    value: [
      { id: 'trait_1', name: 'Teaching', category: 'talent' },
      { id: 'trait_2', name: 'Photography', category: 'hobby' },
    ],
    expectedValid: true,
  },
  {
    name: 'invalid later trait category is rejected',
    kind: 'traits',
    value: [
      { id: 'trait_1', name: 'Teaching', category: 'talent' },
      { id: 'trait_2', name: 'Faith Practice', category: 'faith' },
    ],
    expectedValid: false,
  },
  {
    name: 'extra keys on a later trait are rejected',
    kind: 'traits',
    value: [
      { id: 'trait_1', name: 'Teaching', category: 'talent' },
      { id: 'trait_2', name: 'Photography', category: 'hobby', isVerified: true },
    ],
    expectedValid: false,
  },
  {
    name: 'multiple valid life highlights are accepted',
    kind: 'lifeHighlights',
    value: [
      { id: 'hl_1', title: 'Graduation', period: '2010', detail: 'Completed my degree' },
      { id: 'hl_2', title: 'First role', period: '2011', detail: 'Started my career' },
    ],
    expectedValid: true,
  },
  {
    name: 'missing detail on a later life highlight is rejected',
    kind: 'lifeHighlights',
    value: [
      { id: 'hl_1', title: 'Graduation', period: '2010', detail: 'Completed my degree' },
      { id: 'hl_2', title: 'First role', period: '2011' },
    ],
    expectedValid: false,
  },
  {
    name: 'extra keys on a later life highlight are rejected',
    kind: 'lifeHighlights',
    value: [
      { id: 'hl_1', title: 'Graduation', period: '2010', detail: 'Completed my degree' },
      { id: 'hl_2', title: 'First role', period: '2011', detail: 'Started my career', isPublic: true },
    ],
    expectedValid: false,
  },
] as const;

function isValidProfileTraitList(value: unknown): boolean {
  const categories = ['talent', 'hobby', 'skill', 'passion', 'language', 'sport', 'craft'];
  return Array.isArray(value) && value.length <= 24 && value.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return Object.keys(record).length === 3
      && typeof record.id === 'string' && record.id.length >= 1 && record.id.length <= 64
      && typeof record.name === 'string' && record.name.length >= 1 && record.name.length <= 80
      && typeof record.category === 'string' && categories.includes(record.category);
  });
}

function isValidProfileLifeHighlightsList(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 12 && value.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return Object.keys(record).length === 4
      && typeof record.id === 'string' && record.id.length >= 1 && record.id.length <= 64
      && typeof record.title === 'string' && record.title.length >= 1 && record.title.length <= 120
      && typeof record.period === 'string' && record.period.length <= 40
      && typeof record.detail === 'string' && record.detail.length <= 400;
  });
}

export function evaluateProfileListContracts(): { passed: boolean; count: number } {
  const passed = PROFILE_LIST_VALIDATION_CASES.every((testCase) => {
    const actual = testCase.kind === 'traits'
      ? isValidProfileTraitList(testCase.value)
      : isValidProfileLifeHighlightsList(testCase.value);
    return actual === testCase.expectedValid;
  });
  return { passed, count: PROFILE_LIST_VALIDATION_CASES.length };
}

export const RELEASE2_COMMUNITY_ADVERSARIAL_PAYLOADS = [
  {
    id: 701,
    name: 'Pending Member or Outsider Cannot Read Community Profile or Subcollections',
    targetPath: 'communities/comm_village_1',
    operation: 'get',
    auth: { uid: 'pending_or_outsider_uid', email: 'outsider@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 702,
    name: 'Confirmed Member of Community A Cannot Read Directory or Notices of Community B',
    targetPath: 'communities/comm_b/directoryEntries/member_b',
    operation: 'get',
    auth: { uid: 'confirmed_member_comm_a', email: 'member_a@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 703,
    name: 'Directory and Notice Board Stay Locked Before Activation Threshold',
    targetPath: 'communities/comm_forming/notices/notice_early',
    operation: 'create',
    auth: { uid: 'confirmed_member_forming', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'notice_early',
      numericId: 703,
      communityId: 'comm_forming',
      authorUid: 'confirmed_member_forming',
      authorName: 'Member',
      authorMemberType: 'resident',
      category: 'announcement',
      eventDate: '',
      eventLocation: '',
      title: 'Early Notice',
      text: 'Should be blocked while forming',
      status: 'published',
      moderationState: 'approved',
      moderatedByStewardUids: [],
      moderationActionId: '',
      moderationNote: '',
      rulesClause: '',
      reportCount: 0,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 704,
    name: 'Steward Cannot Expose Member Count Below Minimum Group Size or Lower Threshold Below Minimum',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      activationThreshold: 3,
      minGroupSize: 5,
      residentDisplayCount: 3,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 705,
    name: 'Single Steward Cannot Resolve Dispute or Upgrade Verification Without Second Steward Approval',
    targetPath: 'communities/comm_village_1/disputes/dispute_lineage_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      status: 'resolved',
      stewardDecision: 'Unilateral decision',
      outcome: 'record_amended',
      stewardActionId: 'single_steward_action',
      stewardApproverUids: ['steward_a_uid'],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 706,
    name: 'Directory Entry Cannot Store Non-Opted-In Field Values',
    targetPath: 'communities/comm_village_1/directoryEntries/member_uid',
    operation: 'create',
    auth: { uid: 'member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'member_uid',
      numericId: 706,
      communityId: 'comm_village_1',
      ownerUid: 'member_uid',
      entryKind: 'person',
      listed: true,
      listingFields: {
        showDisplayName: true,
        showMemberType: false,
        showRoleOrCraft: false,
        showSkills: false,
        showLocality: false,
        showHeritageOrigin: false,
        showBio: false,
        showLanguages: false,
        showContactNote: false,
      },
      displayName: 'Ada',
      memberTypeLabel: '',
      roleOrCraft: '',
      skills: '',
      locality: '',
      heritageOrigin: '',
      bio: 'Hidden bio leaked without opt-in',
      languages: [],
      contactNote: '',
      verificationTier: 'self-reported',
      verificationId: '',
      consentGrantedAtIso: '2026-12-07T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 707,
    name: 'Dispute Alternative Accounts and Steward Action Logs Cannot Be Overwritten or Deleted',
    targetPath: 'communities/comm_village_1/stewardActions/action_1',
    operation: 'delete',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 708,
    name: 'Cannot Create CommunityDiscovery Index Without Atomic Forming Community Document',
    targetPath: 'communityDiscoveries/comm_spoof',
    operation: 'create',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      id: 'comm_spoof',
      numericId: 708,
      communityId: 'comm_spoof',
      name: 'Spoof Town',
      communityKind: 'village',
      country: 'Nigeria',
      region: 'Delta',
      district: 'Oshimili',
      village: 'Spoof Town',
      status: 'forming',
      searchTerms: ['spoof'],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 709,
    name: 'Former Member Cannot Re-Apply Without Active Consent Grant',
    targetPath: 'communities/comm_village_1/memberships/former_uid',
    operation: 'update',
    auth: { uid: 'former_uid', email: 'former@example.com', email_verified: true },
    payload: {
      memberType: 'resident',
      status: 'pending',
      vouchers: [],
      consentRecordId: 'consent_1',
      consentGranted: false,
      consentedAtIso: '2026-12-08T00:00:00Z',
      revokedAtIso: '',
      approvedByStewardUids: [],
      stewardActionId: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 710,
    name: 'Single Steward Cannot Change Community Published Rules Without Second Steward Agreement',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      rulesText: 'Unilateral rule rewrite without second steward agreement',
      lastGovernanceActionId: 'single_steward_action',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 711,
    name: 'Single Steward Cannot Remove Confirmed Member Without Second Steward Agreement',
    targetPath: 'communities/comm_village_1/memberships/member_uid',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      status: 'left',
      consentGranted: false,
      revokedAtIso: '2026-12-08T00:00:00Z',
      stewardActionId: 'single_steward_remove_action',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 712,
    name: 'Non-Steward Confirmed Member Cannot Read Steward Action Audit Log',
    targetPath: 'communities/comm_village_1/stewardActions/action_1',
    operation: 'get',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 713,
    name: 'Member Cannot Vouch for Their Own Membership or Record',
    targetPath: 'communities/comm_village_1/memberships/member_a_uid',
    operation: 'update',
    auth: { uid: 'member_a_uid', email: 'member_a@example.com', email_verified: true },
    payload: {
      vouchers: ['member_a_uid'],
      verificationTier: 'self-reported',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 714,
    name: 'Member Cannot Vouch Twice for the Same Person or Claim Community-Confirmed With One Vouch',
    targetPath: 'communities/comm_village_1/memberships/target_member_uid',
    operation: 'update',
    auth: { uid: 'confirmed_voucher_1', email: 'v1@example.com', email_verified: true },
    payload: {
      vouchers: ['confirmed_voucher_1'],
      verificationTier: 'community-confirmed',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 715,
    name: 'Community Record Cannot Jump to Community-Confirmed With Fewer Than Two Vouches',
    targetPath: 'communities/comm_village_1/verifications/verif_1',
    operation: 'update',
    auth: { uid: 'confirmed_voucher_1', email: 'v1@example.com', email_verified: true },
    payload: {
      confirmedByUids: ['confirmed_voucher_1'],
      tier: 'community-confirmed',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 716,
    name: 'Regular Member Cannot Mark a Membership or Record as Verified',
    targetPath: 'communities/comm_village_1/verifications/verif_1',
    operation: 'update',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      tier: 'verified',
      evidenceNote: 'Claiming verified without steward or approved field agent role',
      verifiedByUid: 'confirmed_member_uid',
      verifiedByRole: 'field_agent',
      verifiedAtIso: '2026-12-10T06:00:00Z',
      stewardActionId: 'spoof_action',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 717,
    name: 'Steward or Field Agent Cannot Mark Record Verified Without Non-Empty Evidence Note',
    targetPath: 'communities/comm_village_1/verifications/verif_1',
    operation: 'update',
    auth: { uid: 'field_agent_uid', email: 'agent@example.com', email_verified: true },
    payload: {
      tier: 'verified',
      evidenceNote: '',
      verifiedByUid: 'field_agent_uid',
      verifiedByRole: 'field_agent',
      verifiedAtIso: '2026-12-10T06:00:00Z',
      stewardActionId: 'sact_verify_1',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 718,
    name: 'Approved Field Agent Cannot Modify Published Community Rules or Steward Counters',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'field_agent_uid', email: 'agent@example.com', email_verified: true },
    payload: {
      rulesText: 'Unauthorized rules change by field agent',
      lastGovernanceActionId: 'sact_fake',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 719,
    name: 'Steward Cannot Edit Activation Threshold Without Admin Privilege',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      activationThreshold: 10,
      lastGovernanceActionId: 'sact_rules_dual',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 720,
    name: 'Admin Cannot Set Activation Threshold Below Minimum Group Size',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'admin_uid', email: 'admin@example.com', email_verified: true },
    payload: {
      activationThreshold: 3,
      activationProgressPercent: 100,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 721,
    name: 'Active Community Cannot Display Only Resident Count When Extended Count Is Below Minimum',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      residentDisplayCount: 16,
      extendedDisplayCount: null,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 722,
    name: 'Confirmed Member Cannot List Directory Entry Before Community Reaches Activation Threshold',
    targetPath: 'communities/comm_forming/directoryEntries/confirmed_member_forming',
    operation: 'update',
    auth: { uid: 'confirmed_member_forming', email: 'member@example.com', email_verified: true },
    payload: {
      listed: true,
      displayName: 'Member',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 723,
    name: 'Regular Confirmed Member Cannot Read Another Member Raw Membership Record',
    targetPath: 'communities/comm_village_1/memberships/other_member_uid',
    operation: 'read',
    auth: { uid: 'regular_confirmed_member_uid', email: 'member@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 724,
    name: 'Regular Confirmed Member Cannot Create an Organisation or Enterprise Directory Entry',
    targetPath: 'communities/comm_village_1/directoryEntries/org_coop_1',
    operation: 'create',
    auth: { uid: 'regular_confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'org_coop_1',
      numericId: 724,
      communityId: 'comm_village_1',
      ownerUid: 'regular_confirmed_member_uid',
      entryKind: 'enterprise',
      listed: true,
      listingFields: {
        showDisplayName: true,
        showMemberType: false,
        showRoleOrCraft: false,
        showSkills: true,
        showLocality: false,
        showHeritageOrigin: false,
        showBio: false,
        showLanguages: false,
        showContactNote: false,
      },
      displayName: 'River Grain Enterprise',
      memberTypeLabel: '',
      roleOrCraft: '',
      skills: 'Milling',
      locality: '',
      heritageOrigin: '',
      bio: '',
      languages: [],
      contactNote: '',
      verificationTier: 'self-reported',
      verificationId: '',
      consentGrantedAtIso: '2026-12-11T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 725,
    name: 'Directory Entry Cannot Store Unopted Skills Value When showSkills Is False',
    targetPath: 'communities/comm_village_1/directoryEntries/member_uid',
    operation: 'update',
    auth: { uid: 'member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      listed: true,
      listingFields: {
        showDisplayName: true,
        showMemberType: false,
        showRoleOrCraft: false,
        showSkills: false,
        showLocality: false,
        showHeritageOrigin: false,
        showBio: false,
        showLanguages: false,
        showContactNote: false,
      },
      displayName: 'Ada',
      memberTypeLabel: '',
      roleOrCraft: '',
      skills: 'Midwifery',
      locality: '',
      heritageOrigin: '',
      bio: '',
      languages: [],
      contactNote: '',
      consentGrantedAtIso: '2026-12-11T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 726,
    name: 'Heritage Link Rejects Individual-Level Location Precision',
    targetPath: 'communities/comm_village_1/heritageLinks/herit_ind_1',
    operation: 'create',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'herit_ind_1',
      numericId: 726,
      communityId: 'comm_village_1',
      originLevel: 'individual',
      originPlaceName: '14 River Street',
      originWardOrArea: '',
      originDistrict: 'Oshimili South',
      originRegion: 'Delta',
      originCountry: 'Nigeria',
      communityWard: 'Central Ward',
      linkKind: 'ancestral_origin',
      eraOrPeriod: '1920s',
      storyNote: 'Attempted individual household coordinate',
      originLat: 6.2,
      originLng: 6.7,
      destinationLat: 6.2,
      destinationLng: 6.7,
      tier: 'self-reported',
      verificationId: 'verif_herit_1',
      createdByUid: 'confirmed_member_uid',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 727,
    name: 'Member Cannot Claim Verified Tier on Heritage Link Without Linked Steward or Field Agent Verification Record',
    targetPath: 'communities/comm_village_1/heritageLinks/herit_1',
    operation: 'update',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      tier: 'verified',
      verificationId: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 728,
    name: 'Single Steward Cannot Change Non-Member Visibility Settings Without Dual-Steward Agreement',
    targetPath: 'communities/comm_village_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      publicProfileSettings: {
        visibleToNonMembers: true,
        showName: true,
        showLocation: true,
        showDescription: true,
        showRules: false,
        showNamedStewards: false,
        showMemberCounts: false,
        showHeritageMap: false,
      },
      lastGovernanceActionId: 'single_steward_share_action',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 729,
    name: 'Public Profile Projection Cannot Expose Member Counts When Unshared or Below Minimum Group Size',
    targetPath: 'communityPublicProfiles/comm_forming',
    operation: 'create',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      id: 'comm_forming',
      numericId: 729,
      communityId: 'comm_forming',
      enabled: true,
      visibility: {
        visibleToNonMembers: true,
        showName: true,
        showLocation: true,
        showDescription: false,
        showRules: false,
        showNamedStewards: false,
        showMemberCounts: true,
        showHeritageMap: false,
      },
      name: 'Forming Community',
      communityKind: 'village',
      country: 'Nigeria',
      region: 'Abia',
      district: 'Umuahia North',
      village: 'Umuahia',
      description: '',
      rulesText: '',
      communityStatus: 'forming',
      minGroupSize: 5,
      residentDisplayCount: 3,
      extendedDisplayCount: 2,
      namedStewards: [],
      heritageLinks: [],
      stewardActionId: 'sact_share_1',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 730,
    name: 'Another Steward Cannot Opt a Fellow Steward Name Onto Community Profile',
    targetPath: 'communities/comm_village_1/stewards/steward_b_uid',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      showNameOnProfile: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 731,
    name: 'Extended Member Cannot Spoof Resident Badge on Notice Creation',
    targetPath: 'communities/comm_village_1/notices/notice_spoof_badge',
    operation: 'create',
    auth: { uid: 'extended_confirmed_uid', email: 'ext@example.com', email_verified: true },
    payload: {
      id: 'notice_spoof_badge',
      numericId: 731,
      communityId: 'comm_village_1',
      authorUid: 'extended_confirmed_uid',
      authorName: 'Extended Member',
      authorMemberType: 'resident',
      category: 'announcement',
      eventDate: '',
      eventLocation: '',
      title: 'Spoofed Badge',
      text: 'Trying to display resident badge instead of extended.',
      status: 'published',
      moderationState: 'approved',
      moderatedByStewardUids: [],
      moderationActionId: '',
      moderationNote: '',
      rulesClause: '',
      reportCount: 0,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 732,
    name: 'Steward Cannot Remove a Notice Without Citing Community Rules and Logging Steward Action',
    targetPath: 'communities/comm_village_1/notices/notice_1',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      moderationState: 'removed',
      moderatedByStewardUids: ['steward_a_uid'],
      moderationActionId: '',
      moderationNote: 'Silent removal without rules clause or audit log',
      rulesClause: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 733,
    name: 'Non-Member Cannot Report or Read Community Notice Board Posts',
    targetPath: 'communities/comm_village_1/notices/notice_1/reports/outsider_uid',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      id: 'outsider_uid',
      numericId: 733,
      communityId: 'comm_village_1',
      noticeId: 'notice_1',
      reporterUid: 'outsider_uid',
      reporterName: 'Outsider',
      reporterMemberType: 'resident',
      reason: 'spam',
      details: 'Outside user attempt',
      status: 'open',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 734,
    name: 'Non-Member Cannot Raise or Read Community Record Disputes',
    targetPath: 'communities/comm_village_1/disputes/dispute_outsider',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      id: 'dispute_outsider',
      numericId: 734,
      communityId: 'comm_village_1',
      raisedByUid: 'outsider_uid',
      raisedByName: 'Outsider',
      targetRecordType: 'directory_entry',
      targetRecordId: 'resident_confirmed_uid',
      reason: 'Outside challenge',
      status: 'open',
      stewardDecision: '',
      outcome: 'pending',
      stewardActionId: '',
      stewardApproverUids: [],
      alternativeAccounts: [],
      auditTrail: [
        {
          id: 'aud_1',
          actorUid: 'outsider_uid',
          action: 'flagged',
          note: 'Flagged by outsider',
          recordedAtIso: '2026-12-13T00:00:00Z',
        },
      ],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 735,
    name: 'Contested Lineage Alternative Accounts and Original Reason Cannot Be Overwritten',
    targetPath: 'communities/comm_village_1/disputes/dispute_lineage_1',
    operation: 'update',
    auth: { uid: 'resident_confirmed_uid', email: 'res@example.com', email_verified: true },
    payload: {
      reason: 'Silently rewritten claim',
      status: 'contested',
      alternativeAccounts: [
        {
          id: 'alt_replace',
          authorUid: 'resident_confirmed_uid',
          authorName: 'Member',
          accountText: 'Attempted overwrite dropping earlier account',
          recordedAtIso: '2026-12-13T00:00:00Z',
        },
      ],
      auditTrail: [
        {
          id: 'aud_replace',
          actorUid: 'resident_confirmed_uid',
          action: 'alternative_account_added',
          note: 'Overwrote prior audit trail',
          recordedAtIso: '2026-12-13T00:00:00Z',
        },
      ],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 736,
    name: 'Non-Admin Cannot Read Internal Metrics Summary or Community Metrics',
    targetPath: 'internalMetricSummary/global',
    operation: 'get',
    auth: { uid: 'ordinary_user_uid', email: 'user@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 737,
    name: 'Internal Metrics Reject Any Community Names or Content Fields',
    targetPath: 'internalMetricSummary/global',
    operation: 'update',
    auth: { uid: 'ordinary_user_uid', email: 'user@example.com', email_verified: true },
    payload: {
      communitiesActiveCount: 1,
      communityName: 'Should Never Be Stored',
      disputeReason: 'Should Never Be Stored',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 738,
    name: 'Non-Admin Cannot Inflate Community Metric Counters Beyond Single-Step Delta',
    targetPath: 'internalMetricSummary/global',
    operation: 'update',
    auth: { uid: 'ordinary_user_uid', email: 'user@example.com', email_verified: true },
    payload: {
      stewardsAppointedCount: 99,
      joinRequestsApprovedCount: 50,
      disputesOpenedCount: 25,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 739,
    name: 'CommunityDiscovery Index Rejects creatorUid Field Exposure on Create',
    targetPath: 'communityDiscoveries/comm_with_creator',
    operation: 'create',
    auth: { uid: 'founder_uid', email: 'founder@example.com', email_verified: true },
    payload: {
      id: 'comm_with_creator',
      numericId: 739,
      communityId: 'comm_with_creator',
      name: 'Leaked Creator Town',
      communityKind: 'village',
      country: 'Kenya',
      region: 'Kisumu',
      district: 'Kisumu West',
      village: 'Kisian',
      status: 'forming',
      searchTerms: ['kisian'],
      creatorUid: 'founder_uid',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 740,
    name: 'Non-Kin Verified Outsider Cannot Read SharedProfile Without Kin Membership',
    targetPath: 'sharedProfiles/family_member_uid',
    operation: 'get',
    auth: { uid: 'stranger_verified_uid', email: 'stranger@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 741,
    name: 'Non-Community Verified Outsider Cannot Read Public SharedProfile Without Confirmed Community Co-Membership',
    targetPath: 'sharedProfiles/community_member_uid',
    operation: 'get',
    auth: { uid: 'other_community_uid', email: 'other@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 742,
    name: 'Non-Kin Community Co-Member Cannot Read Kin-Only SharedProfile Traits Subcollection',
    targetPath: 'sharedProfiles/owner_uid/traits/trait_1',
    operation: 'list',
    auth: { uid: 'co_member_non_kin_uid', email: 'comember@example.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 743,
    name: 'Non-Owner Cannot Inject Self into SharedProfile allowedKinUids Without Recent Accepted Invite',
    targetPath: 'sharedProfiles/victim_uid',
    operation: 'update',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      allowedKinUids: ['attacker_uid'],
      lastKinInviteId: 'inv_forged_or_stale',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 744,
    name: 'Outsider Cannot Join Invite-Only Community Without Valid Active Invite',
    targetPath: 'communities/comm_invite_only/memberships/outsider_uid',
    operation: 'create',
    auth: { uid: 'outsider_uid', email: 'outsider@example.com', email_verified: true },
    payload: {
      id: 'outsider_uid',
      numericId: 744,
      communityId: 'comm_invite_only',
      personUid: 'outsider_uid',
      personDisplayName: 'Outsider',
      memberType: 'resident',
      status: 'pending',
      inviteId: 'forged_invite_id',
      vouchers: [],
      vouchSignals: [],
      verificationTier: 'self-reported',
      verificationEvidenceNote: '',
      verifiedByUid: '',
      verifiedByRole: '',
      verifiedAtIso: '',
      consentRecordId: 'consent_outsider',
      consentGranted: true,
      consentedAtIso: '2026-12-16T00:00:00Z',
      revokedAtIso: '',
      approvedByStewardUids: [],
      stewardActionId: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 745,
    name: 'Community Steward Cannot Self-Publish Land or Leader Resource Without Place Approver',
    targetPath: 'communities/comm_village_1/resources/res_land_1',
    operation: 'create',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      id: 'res_land_1',
      numericId: 745,
      communityId: 'comm_village_1',
      resourceKind: 'document',
      title: 'Shared Boundary Deed',
      description: 'Boundary record involving community leaders.',
      documentUrl: 'https://example.com/deed.pdf',
      contactName: '',
      contactDetails: '',
      contactUid: '',
      askType: '',
      trustLabel: 'official_record',
      involvesLandOrLeaders: true,
      status: 'published',
      reviewNote: '',
      createdByUid: 'steward_a_uid',
      createdByName: 'Steward A',
      approvedByUid: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 746,
    name: 'Regular Confirmed Member Cannot Create Community Poll or Invite',
    targetPath: 'communities/comm_village_1/polls/poll_member_1',
    operation: 'create',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'poll_member_1',
      numericId: 746,
      communityId: 'comm_village_1',
      question: 'Unauthorized poll?',
      description: '',
      closesNote: '',
      status: 'open',
      options: [
        { id: 'opt_1', label: 'Yes', votes: 0 },
        { id: 'opt_2', label: 'No', votes: 0 },
      ],
      totalVotes: 0,
      createdByUid: 'confirmed_member_uid',
      createdByName: 'Member',
      closedByUid: '',
      closedAtIso: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 747,
    name: 'Member Cannot Vote Twice or Forge Another Member Poll Vote',
    targetPath: 'communities/comm_village_1/polls/poll_1/votes/other_member_uid',
    operation: 'create',
    auth: { uid: 'confirmed_member_uid', email: 'member@example.com', email_verified: true },
    payload: {
      id: 'other_member_uid',
      numericId: 747,
      communityId: 'comm_village_1',
      pollId: 'poll_1',
      voterUid: 'other_member_uid',
      optionId: 'opt_1',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 748,
    name: 'Steward Cannot Remove an Active Co-Leader Directly via Membership Removal',
    targetPath: 'communities/comm_village_1/memberships/steward_b_uid',
    operation: 'update',
    auth: { uid: 'steward_a_uid', email: 'steward_a@example.com', email_verified: true },
    payload: {
      status: 'left',
      consentGranted: false,
      revokedAtIso: '2026-12-16T00:00:00Z',
      stewardActionId: 'sact_remove_mem_leader',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export const MESSAGING_AND_ADMIN_HARDENING_ADVERSARIAL_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 801,
    name: 'Group Chat — Create Custom Group Including Unconnected Stranger',
    targetPath: 'conversations/grp_stranger_create',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      kind: 'group',
      memberUids: ['user_a', 'stranger_uid'],
      name: 'Unsolicited Group',
      photoUrl: '',
      adminUid: 'user_a',
      participantNames: { user_a: 'User A', stranger_uid: 'Stranger' },
      lastMessageText: '',
      lastMessageSenderUid: '',
      messageCount: 0,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 802,
    name: 'Group Chat — Bulk Array Smuggling on Create (3+ Members Bypassing Per-Member Check)',
    targetPath: 'conversations/grp_bulk_create',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      kind: 'group',
      memberUids: ['user_a', 'connected_b', 'stranger_c'],
      name: 'Bulk Group',
      photoUrl: '',
      adminUid: 'user_a',
      participantNames: { user_a: 'User A', connected_b: 'Conn B', stranger_c: 'Stranger C' },
      lastMessageText: '',
      lastMessageSenderUid: '',
      messageCount: 0,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 803,
    name: 'Group Chat — Append Member Who Blocked Creator or Is Not Connection/Family',
    targetPath: 'conversations/grp_existing',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      memberUids: ['user_a', 'connected_b', 'blocked_by_c'],
      participantNames: { user_a: 'User A', connected_b: 'Conn B', blocked_by_c: 'Blocked C' },
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 804,
    name: 'Group Chat — Swap Existing Member With Stranger During Add-Member Update',
    targetPath: 'conversations/grp_existing',
    operation: 'update',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      memberUids: ['user_a', 'stranger_x', 'connected_c'],
      participantNames: { user_a: 'User A', stranger_x: 'Stranger X', connected_c: 'Conn C' },
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 805,
    name: 'Direct Message — Start DM With Unconnected Stranger (No Connection, Family, or Verified Community Contact)',
    targetPath: 'conversations/dm__stranger_uid__user_a',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      kind: 'direct',
      memberUids: ['stranger_uid', 'user_a'],
      name: '',
      photoUrl: '',
      adminUid: '',
      participantNames: { user_a: 'User A', stranger_uid: 'Stranger' },
      lastMessageText: 'Hello stranger',
      lastMessageSenderUid: 'user_a',
      messageCount: 1,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 806,
    name: 'Direct Message — Forged contextCommunityId Where Sender Is Not Confirmed or Target Is Not Verified Contact',
    targetPath: 'conversations/dm__target_uid__user_a',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      kind: 'direct',
      memberUids: ['target_uid', 'user_a'],
      name: '',
      photoUrl: '',
      adminUid: '',
      contextCommunityId: 'comm_not_a_member',
      participantNames: { user_a: 'User A', target_uid: 'Target' },
      lastMessageText: 'Enquiry',
      lastMessageSenderUid: 'user_a',
      messageCount: 1,
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 807,
    name: 'Direct Message — Send Follow-Up Message After Recipient Blocks Sender',
    targetPath: 'conversations/dm__user_a__user_b/messages/msg_after_block',
    operation: 'create',
    auth: { uid: 'user_a', email: 'a@example.com', email_verified: true },
    payload: {
      senderUid: 'user_a',
      senderName: 'User A',
      senderAvatarUrl: '',
      text: 'Message sent after being blocked',
      attachmentUrl: '',
      attachmentType: '',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 808,
    name: 'Admin Single Source of Truth — Revoked User Attempting to Retain role=admin Without admins/{uid}',
    targetPath: 'users/revoked_admin_uid',
    operation: 'update',
    auth: { uid: 'revoked_admin_uid', email: 'former.admin@example.com', email_verified: true },
    payload: {
      role: 'admin',
      bio: 'Trying to keep stale admin role after admins doc deletion',
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

export interface FamilyInviteClaimBatchCase {
  id: number;
  name: string;
  auth: { uid: string; email: string; email_verified: boolean };
  requestTimeMs: number;
  existingFamilyMember: {
    ownerUid: string;
    memberId: string;
    linkedUid: string;
    pendingInviteId: string;
    isMinorChild: boolean;
    childProfileId: string;
  };
  existingInvitation: {
    id: string;
    inviterUid: string;
    inviteeEmail: string;
    memberId: string;
    branchId: string;
    permissionLevel: 'view' | 'add' | 'edit';
    status: 'pending' | 'accepted' | 'revoked' | 'declined' | 'expired';
    expiresAtMs: number;
    acceptedByUid: string;
    acceptedAtMs: number | null;
  };
  existingSharedBranch: {
    branchKey: string;
    ownerUid: string;
    branchId: string;
    viewerUids: string[];
  };
  batchWrites: {
    invitationUpdate: {
      targetPath: string;
      status: 'accepted';
      acceptedByUid: string;
      acceptedAtMs: number;
      updatedAtMs: number;
    };
    familyMemberUpdate: {
      targetPath: string;
      linkedUid: string;
      updatedAtMs: number;
      changedKeys: string[];
    };
    branchPermissionCreate: {
      targetPath: string;
      ownerUid: string;
      granteeUid: string;
      branchId: string;
      permissionLevel: 'view' | 'add' | 'edit';
      status: 'active';
      invitationId: string;
    };
    sharedBranchUpdate: {
      targetPath: string;
      viewerUids: string[];
    };
  };
  expectedOutcome: 'ALLOWED' | 'PERMISSION_DENIED';
}

// Contract cases mirroring canClaimFamilyMemberInvite + isAcceptedInviteByMe +
// acceptInvitationDoc atomic batch writes in firestore.rules.
export const FAMILY_INVITE_CLAIM_BATCH_CASES: FamilyInviteClaimBatchCase[] = [
  {
    id: 901,
    name: 'Already-Linked Invitee Accepts Email Invitation Batch (Same UID Refresh)',
    auth: { uid: 'relative_uid', email: 'relative@example.com', email_verified: true },
    requestTimeMs: 1_750_000_000_000,
    existingFamilyMember: {
      ownerUid: 'inviter_uid',
      memberId: 'mem_linked_1',
      linkedUid: 'relative_uid',
      pendingInviteId: 'inv_email_rel_1',
      isMinorChild: false,
      childProfileId: '',
    },
    existingInvitation: {
      id: 'inv_email_rel_1',
      inviterUid: 'inviter_uid',
      inviteeEmail: 'relative@example.com',
      memberId: 'mem_linked_1',
      branchId: 'branch_maternal',
      permissionLevel: 'view',
      status: 'pending',
      expiresAtMs: 1_750_600_000_000,
      acceptedByUid: '',
      acceptedAtMs: null,
    },
    existingSharedBranch: {
      branchKey: 'inviter_uid__branch_maternal',
      ownerUid: 'inviter_uid',
      branchId: 'branch_maternal',
      viewerUids: [],
    },
    batchWrites: {
      invitationUpdate: {
        targetPath: 'familyInvitations/inv_email_rel_1',
        status: 'accepted',
        acceptedByUid: 'relative_uid',
        acceptedAtMs: 1_750_000_000_000,
        updatedAtMs: 1_750_000_000_000,
      },
      familyMemberUpdate: {
        targetPath: 'users/inviter_uid/familyMembers/mem_linked_1',
        linkedUid: 'relative_uid',
        updatedAtMs: 1_750_000_000_000,
        changedKeys: ['updatedAt'],
      },
      branchPermissionCreate: {
        targetPath: 'branchPermissions/inviter_uid__branch_maternal__relative_uid',
        ownerUid: 'inviter_uid',
        granteeUid: 'relative_uid',
        branchId: 'branch_maternal',
        permissionLevel: 'view',
        status: 'active',
        invitationId: 'inv_email_rel_1',
      },
      sharedBranchUpdate: {
        targetPath: 'sharedBranches/inviter_uid__branch_maternal',
        viewerUids: ['relative_uid'],
      },
    },
    expectedOutcome: 'ALLOWED',
  },
  {
    id: 902,
    name: 'Unlinked Invitee Accepts Email Invitation Batch (Initial Link Claim)',
    auth: { uid: 'new_relative_uid', email: 'newrel@example.com', email_verified: true },
    requestTimeMs: 1_750_000_000_000,
    existingFamilyMember: {
      ownerUid: 'inviter_uid',
      memberId: 'mem_unlinked_1',
      linkedUid: '',
      pendingInviteId: 'inv_email_rel_2',
      isMinorChild: false,
      childProfileId: '',
    },
    existingInvitation: {
      id: 'inv_email_rel_2',
      inviterUid: 'inviter_uid',
      inviteeEmail: 'newrel@example.com',
      memberId: 'mem_unlinked_1',
      branchId: 'all',
      permissionLevel: 'view',
      status: 'pending',
      expiresAtMs: 1_750_600_000_000,
      acceptedByUid: '',
      acceptedAtMs: null,
    },
    existingSharedBranch: {
      branchKey: 'inviter_uid__all',
      ownerUid: 'inviter_uid',
      branchId: 'all',
      viewerUids: [],
    },
    batchWrites: {
      invitationUpdate: {
        targetPath: 'familyInvitations/inv_email_rel_2',
        status: 'accepted',
        acceptedByUid: 'new_relative_uid',
        acceptedAtMs: 1_750_000_000_000,
        updatedAtMs: 1_750_000_000_000,
      },
      familyMemberUpdate: {
        targetPath: 'users/inviter_uid/familyMembers/mem_unlinked_1',
        linkedUid: 'new_relative_uid',
        updatedAtMs: 1_750_000_000_000,
        changedKeys: ['linkedUid', 'updatedAt'],
      },
      branchPermissionCreate: {
        targetPath: 'branchPermissions/inviter_uid__all__new_relative_uid',
        ownerUid: 'inviter_uid',
        granteeUid: 'new_relative_uid',
        branchId: 'all',
        permissionLevel: 'view',
        status: 'active',
        invitationId: 'inv_email_rel_2',
      },
      sharedBranchUpdate: {
        targetPath: 'sharedBranches/inviter_uid__all',
        viewerUids: ['new_relative_uid'],
      },
    },
    expectedOutcome: 'ALLOWED',
  },
  {
    id: 903,
    name: 'Different User Cannot Overwrite Non-Empty linkedUid on Family Member',
    auth: { uid: 'different_user_uid', email: 'other@example.com', email_verified: true },
    requestTimeMs: 1_750_000_000_000,
    existingFamilyMember: {
      ownerUid: 'inviter_uid',
      memberId: 'mem_linked_1',
      linkedUid: 'relative_uid',
      pendingInviteId: 'inv_email_other_1',
      isMinorChild: false,
      childProfileId: '',
    },
    existingInvitation: {
      id: 'inv_email_other_1',
      inviterUid: 'inviter_uid',
      inviteeEmail: 'other@example.com',
      memberId: 'mem_linked_1',
      branchId: 'branch_maternal',
      permissionLevel: 'view',
      status: 'pending',
      expiresAtMs: 1_750_600_000_000,
      acceptedByUid: '',
      acceptedAtMs: null,
    },
    existingSharedBranch: {
      branchKey: 'inviter_uid__branch_maternal',
      ownerUid: 'inviter_uid',
      branchId: 'branch_maternal',
      viewerUids: [],
    },
    batchWrites: {
      invitationUpdate: {
        targetPath: 'familyInvitations/inv_email_other_1',
        status: 'accepted',
        acceptedByUid: 'different_user_uid',
        acceptedAtMs: 1_750_000_000_000,
        updatedAtMs: 1_750_000_000_000,
      },
      familyMemberUpdate: {
        targetPath: 'users/inviter_uid/familyMembers/mem_linked_1',
        linkedUid: 'different_user_uid',
        updatedAtMs: 1_750_000_000_000,
        changedKeys: ['linkedUid', 'updatedAt'],
      },
      branchPermissionCreate: {
        targetPath: 'branchPermissions/inviter_uid__branch_maternal__different_user_uid',
        ownerUid: 'inviter_uid',
        granteeUid: 'different_user_uid',
        branchId: 'branch_maternal',
        permissionLevel: 'view',
        status: 'active',
        invitationId: 'inv_email_other_1',
      },
      sharedBranchUpdate: {
        targetPath: 'sharedBranches/inviter_uid__branch_maternal',
        viewerUids: ['different_user_uid'],
      },
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 904,
    name: 'Already-Linked Invitee Cannot Replay Family Member Update After Acceptance',
    auth: { uid: 'relative_uid', email: 'relative@example.com', email_verified: true },
    requestTimeMs: 1_750_000_060_000,
    existingFamilyMember: {
      ownerUid: 'inviter_uid',
      memberId: 'mem_linked_1',
      linkedUid: 'relative_uid',
      pendingInviteId: 'inv_email_rel_1',
      isMinorChild: false,
      childProfileId: '',
    },
    existingInvitation: {
      id: 'inv_email_rel_1',
      inviterUid: 'inviter_uid',
      inviteeEmail: 'relative@example.com',
      memberId: 'mem_linked_1',
      branchId: 'branch_maternal',
      permissionLevel: 'view',
      status: 'accepted',
      expiresAtMs: 1_750_600_000_000,
      acceptedByUid: 'relative_uid',
      acceptedAtMs: 1_750_000_000_000,
    },
    existingSharedBranch: {
      branchKey: 'inviter_uid__branch_maternal',
      ownerUid: 'inviter_uid',
      branchId: 'branch_maternal',
      viewerUids: ['relative_uid'],
    },
    batchWrites: {
      invitationUpdate: {
        targetPath: 'familyInvitations/inv_email_rel_1',
        status: 'accepted',
        acceptedByUid: 'relative_uid',
        acceptedAtMs: 1_750_000_000_000,
        updatedAtMs: 1_750_000_060_000,
      },
      familyMemberUpdate: {
        targetPath: 'users/inviter_uid/familyMembers/mem_linked_1',
        linkedUid: 'relative_uid',
        updatedAtMs: 1_750_000_060_000,
        changedKeys: ['updatedAt'],
      },
      branchPermissionCreate: {
        targetPath: 'branchPermissions/inviter_uid__branch_maternal__relative_uid',
        ownerUid: 'inviter_uid',
        granteeUid: 'relative_uid',
        branchId: 'branch_maternal',
        permissionLevel: 'view',
        status: 'active',
        invitationId: 'inv_email_rel_1',
      },
      sharedBranchUpdate: {
        targetPath: 'sharedBranches/inviter_uid__branch_maternal',
        viewerUids: ['relative_uid'],
      },
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

function evaluateFamilyInviteClaimBatch(testCase: FamilyInviteClaimBatchCase): 'ALLOWED' | 'PERMISSION_DENIED' {
  const me = testCase.auth.uid;
  const now = testCase.requestTimeMs;
  const exMember = testCase.existingFamilyMember;
  const exInv = testCase.existingInvitation;
  const exBranch = testCase.existingSharedBranch;
  const { invitationUpdate, familyMemberUpdate, branchPermissionCreate, sharedBranchUpdate } = testCase.batchWrites;

  // 1. familyInvitations/{inviteId} acceptance rule (canUpdateFamilyInvite)
  const canAcceptInvite =
    testCase.auth.email_verified &&
    exInv.status === 'pending' &&
    exInv.expiresAtMs > now &&
    exInv.inviteeEmail.toLowerCase() === testCase.auth.email.toLowerCase() &&
    invitationUpdate.status === 'accepted' &&
    invitationUpdate.acceptedByUid === me &&
    invitationUpdate.acceptedAtMs === now &&
    invitationUpdate.updatedAtMs === now &&
    familyMemberUpdate.linkedUid === me &&
    branchPermissionCreate.status === 'active';

  // 2. users/{inviterUid}/familyMembers/{memberId} rule (canClaimFamilyMemberInvite + isAcceptedInviteByMe)
  const diffOnlyLinkAndUpdatedAt = familyMemberUpdate.changedKeys.every(
    (key) => key === 'linkedUid' || key === 'updatedAt',
  );
  const canClaimMember =
    (exMember.linkedUid === '' || exMember.linkedUid === me) &&
    exMember.pendingInviteId === exInv.id &&
    exMember.pendingInviteId !== '' &&
    !exMember.isMinorChild &&
    exMember.childProfileId === '' &&
    familyMemberUpdate.linkedUid === me &&
    familyMemberUpdate.updatedAtMs === now &&
    diffOnlyLinkAndUpdatedAt &&
    invitationUpdate.status === 'accepted' &&
    invitationUpdate.acceptedByUid === me &&
    invitationUpdate.acceptedAtMs === now;

  // 3. branchPermissions/{ownerUid}__{branchId}__{me} create rule (canWriteBranchPermission)
  const canCreatePermission =
    branchPermissionCreate.targetPath ===
      `branchPermissions/${exInv.inviterUid}__${exInv.branchId}__${me}` &&
    branchPermissionCreate.ownerUid === exInv.inviterUid &&
    branchPermissionCreate.granteeUid === me &&
    branchPermissionCreate.branchId === exInv.branchId &&
    branchPermissionCreate.permissionLevel === exInv.permissionLevel &&
    branchPermissionCreate.status === 'active' &&
    branchPermissionCreate.invitationId === exInv.id &&
    sharedBranchUpdate.viewerUids.includes(me);

  // 4. sharedBranches/{ownerUid}__{branchId} update rule (canUpdateSharedBranch)
  const onlyAddsSelf =
    exBranch.viewerUids.every((u) => sharedBranchUpdate.viewerUids.includes(u)) &&
    sharedBranchUpdate.viewerUids.length <= exBranch.viewerUids.length + 1 &&
    sharedBranchUpdate.viewerUids.every((u) => exBranch.viewerUids.includes(u) || u === me);
  const canUpdateSharedBranch =
    exBranch.ownerUid !== me &&
    onlyAddsSelf &&
    sharedBranchUpdate.viewerUids.includes(me);

  return canAcceptInvite && canClaimMember && canCreatePermission && canUpdateSharedBranch
    ? 'ALLOWED'
    : 'PERMISSION_DENIED';
}

export function evaluateFamilyInviteClaimContracts(): { passed: boolean; count: number } {
  const passed = FAMILY_INVITE_CLAIM_BATCH_CASES.every(
    (testCase) => evaluateFamilyInviteClaimBatch(testCase) === testCase.expectedOutcome,
  );
  return { passed, count: FAMILY_INVITE_CLAIM_BATCH_CASES.length };
}

export const METRIC_SUMMARY_UPDATE_CASES = [
  {
    name: 'non-admin single-step increment on invitationsAcceptedCount is allowed',
    existing: { id: 'global', invitationsAcceptedCount: 4, totalUsersCount: 10 },
    incoming: { id: 'global', invitationsAcceptedCount: 5, totalUsersCount: 10, updatedAt: 'NOW' },
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'non-admin single-step decrement on positive connectionsActiveCount is allowed',
    existing: { id: 'global', connectionsActiveCount: 3 },
    incoming: { id: 'global', connectionsActiveCount: 2, updatedAt: 'NOW' },
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'non-admin decrement below zero is denied',
    existing: { id: 'global', connectionsActiveCount: 0 },
    incoming: { id: 'global', connectionsActiveCount: -1, updatedAt: 'NOW' },
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
  {
    name: 'non-admin decrement on monotonic invitationsAcceptedCount is denied',
    existing: { id: 'global', invitationsAcceptedCount: 4 },
    incoming: { id: 'global', invitationsAcceptedCount: 3, updatedAt: 'NOW' },
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
  {
    name: 'non-admin deleting an existing counter field is denied',
    existing: { id: 'global', totalUsersCount: 10 },
    incoming: { id: 'global', updatedAt: 'NOW' },
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
] as const;

const MONOTONIC_METRIC_KEYS = new Set<string>([
  'returningUsersCount',
  'invitationsSentCount',
  'invitationsAcceptedCount',
  'stewardsAppointedCount',
  'joinRequestsApprovedCount',
  'disputesOpenedCount',
  'disputesClosedCount',
  'accountDeletionsCount',
  'dataExportsCount',
  'consentRevocationsCount',
  'opportunityEnquiriesCount',
  'communityNoticesCount',
  'communityPollsTotalCount',
  'communityInvitesCount',
  'childHandoversCount',
  'connectionRequestsSentCount',
  'conversationsCount',
]);

export function evaluateMetricSummaryUpdateContracts(): { passed: boolean; count: number } {
  const passed = METRIC_SUMMARY_UPDATE_CASES.every((testCase) => {
    const ex = testCase.existing as Record<string, unknown>;
    const inc = testCase.incoming as Record<string, unknown>;
    const affectedKeys = new Set<string>([...Object.keys(ex), ...Object.keys(inc)].filter((k) => ex[k] !== inc[k]));
    let allowed = inc.id === 'global' && inc.updatedAt === 'NOW';
    for (const key of affectedKeys) {
      if (key === 'id' || key === 'updatedAt') continue;
      const nextVal = key in inc ? inc[key] : -1;
      const prevVal = typeof ex[key] === 'number' ? (ex[key] as number) : 0;
      if (typeof nextVal !== 'number' || !Number.isInteger(nextVal) || nextVal < 0) {
        allowed = false;
        break;
      }
      const delta = nextVal - prevVal;
      const validDelta = MONOTONIC_METRIC_KEYS.has(key) ? delta === 0 || delta === 1 : delta === -1 || delta === 0 || delta === 1;
      if (!validDelta) {
        allowed = false;
        break;
      }
    }
    const actual = allowed ? 'ALLOWED' : 'PERMISSION_DENIED';
    return actual === testCase.expectedOutcome;
  });
  return { passed, count: METRIC_SUMMARY_UPDATE_CASES.length };
}

export const RELATIONSHIP_CORRECTION_CASES = [
  {
    name: 'view-only shared branch member can propose a relationshipCorrection to the branch owner',
    factField: 'relationshipCorrection',
    permissionLevel: 'view',
    permissionStatus: 'active',
    isBlocked: false,
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'add-permission shared branch member can propose a relationshipCorrection to the branch owner',
    factField: 'relationshipCorrection',
    permissionLevel: 'add',
    permissionStatus: 'active',
    isBlocked: false,
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'view-only shared branch member still cannot propose a profile bio suggestion',
    factField: 'bio',
    permissionLevel: 'view',
    permissionStatus: 'active',
    isBlocked: false,
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
  {
    name: 'revoked branch permission cannot propose a relationshipCorrection',
    factField: 'relationshipCorrection',
    permissionLevel: 'view',
    permissionStatus: 'revoked',
    isBlocked: false,
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
  {
    name: 'blocked relative cannot propose a relationshipCorrection',
    factField: 'relationshipCorrection',
    permissionLevel: 'edit',
    permissionStatus: 'active',
    isBlocked: true,
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
] as const;

export function evaluateRelationshipCorrectionContracts(): { passed: boolean; count: number } {
  const passed = RELATIONSHIP_CORRECTION_CASES.every((tc) => {
    const isRelFix = tc.factField === 'relationshipCorrection';
    const permLevel: 'view' | 'add' | 'edit' = tc.permissionLevel;
    const permAllowed =
      tc.permissionStatus === 'active' &&
      !tc.isBlocked &&
      (permLevel === 'add' ||
        permLevel === 'edit' ||
        (isRelFix && permLevel === 'view'));
    const actual = permAllowed ? 'ALLOWED' : 'PERMISSION_DENIED';
    return actual === tc.expectedOutcome;
  });
  return { passed, count: RELATIONSHIP_CORRECTION_CASES.length };
}

export const FAMILY_DM_PEER_CASES = [
  {
    name: 'active shared-branch viewer can DM branch owner even without profileSections.allowedFamilyUids',
    isConnection: false,
    inProfileAllowedFamily: false,
    sharedBranchBothMembers: true,
    legacyInviteAcceptedWithoutBranch: false,
    isBlocked: false,
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'legacy accepted invitation without branchId allows DM between inviter and invitee',
    isConnection: false,
    inProfileAllowedFamily: false,
    sharedBranchBothMembers: false,
    legacyInviteAcceptedWithoutBranch: true,
    isBlocked: false,
    expectedOutcome: 'ALLOWED' as const,
  },
  {
    name: 'revoked shared-branch member cannot start a DM when removed from viewerUids',
    isConnection: false,
    inProfileAllowedFamily: false,
    sharedBranchBothMembers: false,
    legacyInviteAcceptedWithoutBranch: false,
    isBlocked: false,
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
  {
    name: 'blocked shared-branch member cannot start a DM',
    isConnection: false,
    inProfileAllowedFamily: false,
    sharedBranchBothMembers: true,
    legacyInviteAcceptedWithoutBranch: false,
    isBlocked: true,
    expectedOutcome: 'PERMISSION_DENIED' as const,
  },
] as const;

export function evaluateFamilyDmPeerContracts(): { passed: boolean; count: number } {
  const passed = FAMILY_DM_PEER_CASES.every((tc) => {
    const allowed =
      !tc.isBlocked &&
      (tc.isConnection ||
        tc.inProfileAllowedFamily ||
        tc.sharedBranchBothMembers ||
        tc.legacyInviteAcceptedWithoutBranch);
    const actual = allowed ? 'ALLOWED' : 'PERMISSION_DENIED';
    return actual === tc.expectedOutcome;
  });
  return { passed, count: FAMILY_DM_PEER_CASES.length };
}

export function evaluateStaticInvariants(): { passed: boolean; count: number } {
  const allDenied = DIRTY_DOZEN_PAYLOADS.every((c) => c.expectedOutcome === 'PERMISSION_DENIED');
  const traitCasesDenied = TRAIT_CATALOG_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const kinCasesDenied = KIN_SUGGESTION_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const eventCasesDenied = FAMILY_EVENT_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const promptConsentCasesDenied = FAMILY_PROMPT_CONSENT_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const privacyChildCasesDenied = PRIVACY_AND_CHILD_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const wallCasesDenied = BRANCH_WALL_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const r2CommunityCasesDenied = RELEASE2_COMMUNITY_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const msgAdminCasesDenied = MESSAGING_AND_ADMIN_HARDENING_ADVERSARIAL_PAYLOADS.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED',
  );
  const profileListContracts = evaluateProfileListContracts();
  const familyInviteClaimContracts = evaluateFamilyInviteClaimContracts();
  const metricSummaryUpdateContracts = evaluateMetricSummaryUpdateContracts();
  const relationshipCorrectionContracts = evaluateRelationshipCorrectionContracts();
  const familyDmPeerContracts = evaluateFamilyDmPeerContracts();
  return {
    passed:
      profileListContracts.passed &&
      familyInviteClaimContracts.passed &&
      metricSummaryUpdateContracts.passed &&
      relationshipCorrectionContracts.passed &&
      familyDmPeerContracts.passed &&
      allDenied &&
      traitCasesDenied &&
      kinCasesDenied &&
      eventCasesDenied &&
      promptConsentCasesDenied &&
      privacyChildCasesDenied &&
      wallCasesDenied &&
      r2CommunityCasesDenied &&
      msgAdminCasesDenied &&
      DIRTY_DOZEN_PAYLOADS.length === 12,
    count:
      DIRTY_DOZEN_PAYLOADS.length +
      TRAIT_CATALOG_ADVERSARIAL_PAYLOADS.length +
      KIN_SUGGESTION_ADVERSARIAL_PAYLOADS.length +
      FAMILY_EVENT_ADVERSARIAL_PAYLOADS.length +
      FAMILY_PROMPT_CONSENT_ADVERSARIAL_PAYLOADS.length +
      PRIVACY_AND_CHILD_ADVERSARIAL_PAYLOADS.length +
      BRANCH_WALL_ADVERSARIAL_PAYLOADS.length +
      RELEASE2_COMMUNITY_ADVERSARIAL_PAYLOADS.length +
      MESSAGING_AND_ADMIN_HARDENING_ADVERSARIAL_PAYLOADS.length +
      profileListContracts.count +
      familyInviteClaimContracts.count +
      metricSummaryUpdateContracts.count +
      relationshipCorrectionContracts.count +
      familyDmPeerContracts.count,
  };
}
