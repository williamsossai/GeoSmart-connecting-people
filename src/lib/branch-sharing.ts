import type {
  BranchAuditAction,
  BranchOption,
  BranchPermissionLevel,
  BranchScope,
  FamilyEventType,
  FamilyMemberWithPerson,
} from '../types.ts';
import { formatFriendlyDateYmd } from './profile-visibility.ts';

export const PENDING_INVITE_STORAGE_KEY = 'geosmart_pending_invite_code';

export function getPendingInviteCode(): string | null {
  try {
    const val = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    return val && /^[A-Za-z0-9_-]{8,64}$/.test(val.trim()) ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setPendingInviteCode(code: string): void {
  const clean = code.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clean)) return;
  try {
    window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean);
  } catch {
    // Ignore storage unavailability in restricted contexts
  }
}

export function clearPendingInviteCode(): void {
  try {
    window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function extractInviteCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('invite') || params.get('code') || '';
    const clean = raw.trim();
    if (/^[A-Za-z0-9_-]{8,64}$/.test(clean)) {
      return clean;
    }
  } catch {
    // Ignore malformed query
  }
  return null;
}

export function buildInvitationLink(inviteCode: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/family/invitations?invite=${encodeURIComponent(inviteCode.trim())}`;
}

export const PENDING_HANDOVER_STORAGE_KEY = 'geosmart_pending_handover_code';

export function getPendingHandoverCode(): string | null {
  try {
    const val = window.sessionStorage.getItem(PENDING_HANDOVER_STORAGE_KEY);
    return val && /^[A-Za-z0-9_-]{8,64}$/.test(val.trim()) ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setPendingHandoverCode(code: string): void {
  const clean = code.trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clean)) return;
  try {
    window.sessionStorage.setItem(PENDING_HANDOVER_STORAGE_KEY, clean);
  } catch {
    // Ignore storage unavailability in restricted contexts
  }
}

export function clearPendingHandoverCode(): void {
  try {
    window.sessionStorage.removeItem(PENDING_HANDOVER_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function extractHandoverCodeFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('handover') || '';
    const clean = raw.trim();
    if (/^[A-Za-z0-9_-]{8,64}$/.test(clean)) {
      return clean;
    }
  } catch {
    // Ignore malformed query
  }
  return null;
}

export function buildChildHandoverLink(handoverCode: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/family/invitations?handover=${encodeURIComponent(handoverCode.trim())}`;
}

export function formatPermissionLabel(level: BranchPermissionLevel | undefined | null): string {
  switch (level) {
    case 'edit':
      return 'Edit';
    case 'add':
      return 'Add';
    default:
      return 'View';
  }
}

export function describePermissionLevel(level: BranchPermissionLevel): string {
  switch (level) {
    case 'view':
      return 'Can view relatives and story notes in this branch (read-only).';
    case 'add':
      return 'Can view this branch and add new relatives to it.';
    case 'edit':
      return 'Can view, add, and edit relatives in this branch.';
  }
}

export function buildInvitationShareText(opts: {
  inviterName: string;
  personName?: string | null;
  branchLabel: string;
  permissionLevel: BranchPermissionLevel;
  inviteUrl: string;
  inviteCode: string;
}): string {
  const permissionText =
    opts.permissionLevel === 'edit'
      ? 'View, add & edit'
      : opts.permissionLevel === 'add'
      ? 'View & add relatives'
      : 'View only';
  const greeting = opts.personName ? `Hi ${opts.personName.split(' ')[0]},` : 'Hi,';
  return [
    `${greeting} ${opts.inviterName} invited you to join their GeoSmart family branch "${opts.branchLabel}" (${permissionText}).`,
    `Create your own GeoSmart account to review and accept or decline:`,
    opts.inviteUrl,
    `Or enter invitation code: ${opts.inviteCode}`,
  ].join('\n');
}

export function buildWhatsAppShareHref(shareText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
}

export function buildSmsShareHref(shareText: string): string {
  return `sms:?&body=${encodeURIComponent(shareText)}`;
}

export function buildFamilyEventsLink(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/family/events`;
}

export function formatFamilyEventTypeLabel(eventType: FamilyEventType): string {
  switch (eventType) {
    case 'birthday':
      return 'Birthday';
    case 'wedding':
      return 'Wedding';
    case 'reunion':
      return 'Reunion';
    case 'memorial':
      return 'Memorial';
    default:
      return 'Family event';
  }
}

export function buildEventInvitationShareText(opts: {
  title: string;
  eventType: FamilyEventType;
  date: string;
  place?: string | null;
  branchLabel: string;
  description?: string | null;
  inviterName?: string | null;
  eventsUrl?: string;
}): string {
  const cleanDate = formatFriendlyDateYmd(opts.date) || opts.date;
  const cleanPlace = (opts.place || '').trim();
  const cleanDesc = (opts.description || '').trim().slice(0, 180);
  const url = opts.eventsUrl || buildFamilyEventsLink();

  if (opts.eventType === 'memorial') {
    const lines = [
      `Family memorial notice: ${opts.title}`,
      `Date: ${cleanDate}`,
      ...(cleanPlace ? [`Place: ${cleanPlace}`] : []),
      `Branch: ${opts.branchLabel}`,
      ...(cleanDesc ? ['', cleanDesc] : []),
      '',
      `Kindly share your attendance (Attending, May attend, or Unable to attend) in GeoSmart: ${url}`,
    ];
    return lines.join('\n');
  }

  const header = opts.inviterName
    ? `${opts.inviterName} invited you to a family ${formatFamilyEventTypeLabel(opts.eventType).toLowerCase()}: ${opts.title}`
    : `Family ${formatFamilyEventTypeLabel(opts.eventType).toLowerCase()} invitation: ${opts.title}`;

  const lines = [
    header,
    `Date: ${cleanDate}`,
    ...(cleanPlace ? [`Place: ${cleanPlace}`] : []),
    `Branch: ${opts.branchLabel}`,
    ...(cleanDesc ? ['', cleanDesc] : []),
    '',
    `Reply Going, Maybe, or No in GeoSmart Family Events: ${url}`,
  ];
  return lines.join('\n');
}

export function filterMembersForBranch(
  members: FamilyMemberWithPerson[],
  branchScope: BranchScope,
  branchRootPersonId: number,
): FamilyMemberWithPerson[] {
  if (branchScope === 'all') return members;

  const byId = new Map<number, FamilyMemberWithPerson>();
  for (const m of members) byId.set(m.personId, m);

  const reachesAncestor = (m: FamilyMemberWithPerson): boolean => {
    if ((m.generation ?? 0) >= 1) return true;
    if (m.relationshipType === 'parent' || m.relationshipType === 'grandparent') return true;
    let cursor = m.anchorPersonNumericId || 0;
    const seen = new Set<number>([m.personId]);
    while (cursor > 0 && !seen.has(cursor)) {
      seen.add(cursor);
      const anchor = byId.get(cursor);
      if (!anchor) break;
      if ((anchor.generation ?? 0) >= 1 || anchor.relationshipType === 'parent' || anchor.relationshipType === 'grandparent') {
        return true;
      }
      cursor = anchor.anchorPersonNumericId || 0;
    }
    return false;
  };

  if (branchScope === 'ancestors') {
    return members.filter((m) => reachesAncestor(m));
  }

  if (branchScope === 'descendants') {
    return members.filter(
      (m) => (m.generation ?? 0) <= -1 || m.relationshipType === 'child' || m.relationshipType === 'grandchild',
    );
  }

  if (branchScope === 'spouse_children') {
    return members.filter(
      (m) =>
        m.relationshipType === 'spouse' ||
        m.relationshipType === 'child' ||
        m.relationshipType === 'grandchild' ||
        (m.generation ?? 0) <= -1,
    );
  }

  if (branchScope === 'siblings') {
    const siblingIds = new Set(
      members.filter((m) => m.relationshipType === 'sibling').map((m) => m.personId),
    );
    return members.filter((m) => {
      if (m.relationshipType === 'sibling') return true;
      let cursor = m.anchorPersonNumericId || 0;
      const seen = new Set<number>([m.personId]);
      while (cursor > 0 && !seen.has(cursor)) {
        if (siblingIds.has(cursor)) return true;
        seen.add(cursor);
        cursor = byId.get(cursor)?.anchorPersonNumericId || 0;
      }
      return false;
    });
  }

  if (branchScope === 'person' && branchRootPersonId > 0) {
    const includedIds = new Set<number>([branchRootPersonId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const m of members) {
        if (includedIds.has(m.personId)) continue;
        if (
          (m.anchorPersonNumericId && includedIds.has(m.anchorPersonNumericId)) ||
          (m.coAnchorPersonNumericId && includedIds.has(m.coAnchorPersonNumericId))
        ) {
          includedIds.add(m.personId);
          changed = true;
        }
      }
    }
    // Also include co-parents of included children
    for (const m of members) {
      if (includedIds.has(m.personId) && m.coAnchorPersonNumericId && m.coAnchorPersonNumericId > 0) {
        includedIds.add(m.coAnchorPersonNumericId);
      }
    }
    return members.filter((m) => includedIds.has(m.personId));
  }

  return members;
}

export function buildBranchOptions(
  members: FamilyMemberWithPerson[],
  focusPerson?: { personId: number; firstName: string; lastName: string } | null,
): BranchOption[] {
  const options: BranchOption[] = [];

  if (focusPerson && focusPerson.personId > 0) {
    const count = filterMembersForBranch(members, 'person', focusPerson.personId).length;
    options.push({
      branchId: `person_${focusPerson.personId}`,
      branchScope: 'person',
      branchRootPersonId: focusPerson.personId,
      branchLabel: `${focusPerson.firstName}'s Branch`,
      description: `${focusPerson.firstName} and relatives connected through ${focusPerson.firstName}.`,
      memberCount: count,
    });
  }

  options.push(
    {
      branchId: 'all',
      branchScope: 'all',
      branchRootPersonId: 0,
      branchLabel: 'Whole Family Tree',
      description: 'Every recorded branch in your family tree.',
      memberCount: members.length,
    },
    {
      branchId: 'ancestors',
      branchScope: 'ancestors',
      branchRootPersonId: 0,
      branchLabel: 'Parents & Ancestors Branch',
      description: 'Parents, grandparents, and ancestral relatives.',
      memberCount: filterMembersForBranch(members, 'ancestors', 0).length,
    },
    {
      branchId: 'spouse_children',
      branchScope: 'spouse_children',
      branchRootPersonId: 0,
      branchLabel: 'Spouse & Children Branch',
      description: 'Spouse or partner, children, and grandchildren.',
      memberCount: filterMembersForBranch(members, 'spouse_children', 0).length,
    },
    {
      branchId: 'siblings',
      branchScope: 'siblings',
      branchRootPersonId: 0,
      branchLabel: 'Siblings Branch',
      description: 'Brothers, sisters, and their immediate branches.',
      memberCount: filterMembersForBranch(members, 'siblings', 0).length,
    },
    {
      branchId: 'descendants',
      branchScope: 'descendants',
      branchRootPersonId: 0,
      branchLabel: 'Children & Descendants Branch',
      description: 'Children, grandchildren, and younger generations.',
      memberCount: filterMembersForBranch(members, 'descendants', 0).length,
    },
  );

  if (!focusPerson) {
    for (const m of members) {
      if (options.some((o) => o.branchId === `person_${m.personId}`)) continue;
      options.push({
        branchId: `person_${m.personId}`,
        branchScope: 'person',
        branchRootPersonId: m.personId,
        branchLabel: `${m.firstName} ${m.lastName}`.trim() + "'s Branch",
        description: `Relatives connected through ${m.firstName}.`,
        memberCount: filterMembersForBranch(members, 'person', m.personId).length,
      });
    }
  }

  return options;
}

export function formatAuditActionLabel(action: BranchAuditAction): string {
  switch (action) {
    case 'INVITE_CREATED':
      return 'Invitation created';
    case 'INVITE_SHARED_LINK':
      return 'Link copied';
    case 'INVITE_SHARED_SMS':
      return 'Shared via SMS';
    case 'INVITE_SHARED_WHATSAPP':
      return 'Shared via WhatsApp';
    case 'INVITE_ACCEPTED':
      return 'Invitation accepted';
    case 'INVITE_DECLINED':
      return 'Invitation declined';
    case 'INVITE_REVOKED':
      return 'Invitation revoked';
    case 'PERMISSION_CHANGED':
      return 'Permission changed';
    case 'PERMISSION_REVOKED':
      return 'Access revoked';
    case 'BRANCH_MEMBER_ADDED':
      return 'Relative added to branch';
    case 'BRANCH_MEMBER_EDITED':
      return 'Branch relative edited';
    case 'BRANCH_MEMBER_REMOVED':
      return 'Branch relative removed';
    case 'BRANCH_LEFT':
      return 'Left shared branch';
    default:
      return action;
  }
}
