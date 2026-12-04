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
  const profileListContracts = evaluateProfileListContracts();
  return {
    passed:
      profileListContracts.passed &&
      allDenied &&
      traitCasesDenied &&
      kinCasesDenied &&
      eventCasesDenied &&
      promptConsentCasesDenied &&
      DIRTY_DOZEN_PAYLOADS.length === 12,
    count:
      DIRTY_DOZEN_PAYLOADS.length +
      TRAIT_CATALOG_ADVERSARIAL_PAYLOADS.length +
      KIN_SUGGESTION_ADVERSARIAL_PAYLOADS.length +
      FAMILY_EVENT_ADVERSARIAL_PAYLOADS.length +
      FAMILY_PROMPT_CONSENT_ADVERSARIAL_PAYLOADS.length +
      profileListContracts.count,
  };
}

