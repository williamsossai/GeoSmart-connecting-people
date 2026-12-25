import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  EyeOff,
  Lock,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { formatPermissionLabel } from '../lib/branch-sharing.ts';
import {
  blockRelativeFs,
  getOwnerBranchPermissionsFs,
  getSentFamilyInvitationsFs,
  getSharingAuditTrailFs,
  getUserFamilyFs,
  listBlockedRelativesFs,
  listConsentRecordsFs,
  listMyCommunityMembershipsFs,
  revokeBranchPermissionFs,
  revokeConsentRecordFs,
  revokeFamilyInvitationFs,
  unblockRelativeFs,
  updateBranchPermissionLevelFs,
  withdrawOrLeaveCommunityFs,
} from '../lib/firestore-repo.ts';
import type {
  BlockedRelativeRecord,
  BranchPermissionLevel,
  BranchPermissionRecord,
  CommunityMembershipSummary,
  ConsentRecord,
  FamilyInvitationRecord,
  FamilyMemberWithPerson,
  SharingAuditCategory,
  SharingAuditEntry,
} from '../types.ts';

export type PrivacyToolScreen =
  | 'hub'
  | 'sharing_history'
  | 'consent_records'
  | 'branch_permissions'
  | 'blocked_relatives';

interface PrivacyToolsViewProps {
  activeTool: PrivacyToolScreen;
  onSelectTool: (tool: PrivacyToolScreen) => void;
}

function formatAuditCategoryLabel(category: SharingAuditCategory): string {
  switch (category) {
    case 'branches':
      return 'Branches';
    case 'memories':
      return 'Memories';
    case 'communities':
      return 'Communities';
    default:
      return 'Profile & places';
  }
}

export const PrivacyToolsView: React.FC<PrivacyToolsViewProps> = ({
  activeTool,
  onSelectTool,
}) => {
  const { currentUser, refreshOverview } = useAuth();

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  // Sharing history (audit trail)
  const [auditEntries, setAuditEntries] = useState<SharingAuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | SharingAuditCategory>('all');
  const [refreshingAudit, setRefreshingAudit] = useState(false);

  // Consent records
  const [consentRecords, setConsentRecords] = useState<ConsentRecord[]>([]);
  const [communityMemberships, setCommunityMemberships] = useState<CommunityMembershipSummary[]>(
    [],
  );
  const [leaveConfirmTarget, setLeaveConfirmTarget] = useState<CommunityMembershipSummary | null>(
    null,
  );

  // Branch permissions & sent invitations
  const [branchPermissions, setBranchPermissions] = useState<BranchPermissionRecord[]>([]);
  const [sentInvitations, setSentInvitations] = useState<FamilyInvitationRecord[]>([]);

  // Blocked relatives
  const [blockedRelatives, setBlockedRelatives] = useState<BlockedRelativeRecord[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [blockMode, setBlockMode] = useState<'tree' | 'email'>('tree');
  const [selectedBlockMemberKey, setSelectedBlockMemberKey] = useState('');
  const [blockEmailInput, setBlockEmailInput] = useState('');
  const [blockEmailName, setBlockEmailName] = useState('');
  const [blockSubmitBusy, setBlockSubmitBusy] = useState(false);
  const [blockSubmitError, setBlockSubmitError] = useState<string | null>(null);

  const showTempFeedback = (kind: 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
    if (kind === 'success') {
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === text ? null : prev));
      }, 3600);
    }
  };

  const loadToolData = useCallback(async () => {
    if (!currentUser?.uid || activeTool === 'hub') return;
    const uid = currentUser.uid;
    setLoading(true);
    setFeedback(null);
    setBlockSubmitError(null);
    setLeaveConfirmTarget(null);
    try {
      if (activeTool === 'sharing_history') {
        const audit = await getSharingAuditTrailFs(uid);
        setAuditEntries(audit);
      } else if (activeTool === 'consent_records') {
        const [consents, memberships] = await Promise.all([
          listConsentRecordsFs(uid),
          listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
        ]);
        setConsentRecords(consents);
        setCommunityMemberships(memberships);
      } else if (activeTool === 'branch_permissions') {
        const [permissions, invitations] = await Promise.all([
          getOwnerBranchPermissionsFs(uid),
          getSentFamilyInvitationsFs(uid),
        ]);
        setBranchPermissions(permissions);
        setSentInvitations(invitations);
      } else if (activeTool === 'blocked_relatives') {
        const [blocked, members] = await Promise.all([
          listBlockedRelativesFs(uid),
          getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
        ]);
        setBlockedRelatives(blocked);
        setFamilyMembers(members);
      }
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't load these records right now. Check your connection and try again.",
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, activeTool]);

  useEffect(() => {
    void loadToolData();
  }, [loadToolData]);

  const filteredAuditEntries = useMemo(() => {
    if (auditFilter === 'all') return auditEntries;
    return auditEntries.filter((entry) => entry.category === auditFilter);
  }, [auditEntries, auditFilter]);

  const activeBranchPermissions = useMemo(
    () => branchPermissions.filter((p) => p.status === 'active'),
    [branchPermissions],
  );

  const pendingInvitations = useMemo(
    () => sentInvitations.filter((inv) => inv.status === 'pending'),
    [sentInvitations],
  );

  const availableRelativesToBlock = useMemo(
    () =>
      familyMembers.filter((m) => {
        const uidHit =
          m.linkedUid && blockedRelatives.some((b) => b.blockedUid === m.linkedUid);
        const memHit =
          m.memberDocId && blockedRelatives.some((b) => b.blockedMemberId === m.memberDocId);
        return !uidHit && !memHit;
      }),
    [familyMembers, blockedRelatives],
  );

  const handleRefreshAudit = async () => {
    if (!currentUser?.uid || refreshingAudit) return;
    setRefreshingAudit(true);
    setFeedback(null);
    try {
      const latest = await getSharingAuditTrailFs(currentUser.uid);
      setAuditEntries(latest);
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't refresh your sharing history right now. Check your connection and try again.",
        ),
      );
    } finally {
      setRefreshingAudit(false);
    }
  };

  const handleConfirmLeaveCommunity = async (summary: CommunityMembershipSummary) => {
    if (!currentUser?.uid) return;
    const key = `leave-comm:${summary.communityId}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      const wasPending = summary.membership.status === 'pending';
      const commName = summary.community?.name || summary.discovery.name;
      await withdrawOrLeaveCommunityFs(currentUser.uid, summary.communityId);
      setLeaveConfirmTarget(null);
      const [consents, memberships] = await Promise.all([
        listConsentRecordsFs(currentUser.uid),
        listMyCommunityMembershipsFs(currentUser.uid).catch(
          () => [] as CommunityMembershipSummary[],
        ),
      ]);
      setConsentRecords(consents);
      setCommunityMemberships(memberships);
      await refreshOverview();
      window.dispatchEvent(new CustomEvent('geosmart:community-privacy-changed'));
      showTempFeedback(
        'success',
        wasPending
          ? `Withdrew your request to join ${commName}.`
          : `You left ${commName}. You were removed from its register, directory and counts, and your personal and family records stayed intact.`,
      );
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't update that community membership right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeConsentRecord = async (consent: ConsentRecord) => {
    if (!currentUser?.uid || consent.status === 'revoked') return;
    if (consent.scope === 'community_membership') {
      const matched = communityMemberships.find(
        (m) => m.communityId === consent.storyId && m.membership.status !== 'left',
      );
      if (matched) {
        setLeaveConfirmTarget(matched);
        return;
      }
    }
    const key = `consent:${consent.id}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      await revokeConsentRecordFs(currentUser.uid, consent.id);
      const nowIso = new Date().toISOString();
      setConsentRecords((curr) =>
        curr.map((c) =>
          c.id === consent.id ? { ...c, status: 'revoked', revokedAtIso: nowIso } : c,
        ),
      );
      window.dispatchEvent(new CustomEvent('geosmart:community-privacy-changed'));
      showTempFeedback(
        'success',
        consent.scope === 'community_membership'
          ? 'Consent withdrawn and community link removed. Your personal and family records remain untouched.'
          : `Permission revoked for ${consent.subjectName}. Any linked story is now private.`,
      );
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't take back that permission right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleBranchPermissionChange = async (
    perm: BranchPermissionRecord,
    nextLevel: BranchPermissionLevel,
  ) => {
    if (!currentUser?.uid || nextLevel === perm.permissionLevel) return;
    const key = `perm:${perm.id}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      await updateBranchPermissionLevelFs(currentUser.uid, perm.id, nextLevel);
      setBranchPermissions((curr) =>
        curr.map((item) =>
          item.id === perm.id
            ? {
                ...item,
                permissionLevel: nextLevel,
                status: 'active',
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );
      showTempFeedback(
        'success',
        `Updated ${perm.granteeName || 'relative'}'s access on ${perm.branchLabel} to ${formatPermissionLabel(nextLevel)}.`,
      );
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't update that branch permission right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeBranchPermission = async (perm: BranchPermissionRecord) => {
    if (!currentUser?.uid) return;
    const key = `revoke-perm:${perm.id}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      await revokeBranchPermissionFs(currentUser.uid, perm.id);
      setBranchPermissions((curr) =>
        curr.map((item) =>
          item.id === perm.id
            ? { ...item, status: 'revoked', revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      showTempFeedback(
        'success',
        `Removed ${perm.granteeName || 'relative'}'s access to ${perm.branchLabel}.`,
      );
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't revoke that access right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeInvitation = async (inv: FamilyInvitationRecord) => {
    if (!currentUser?.uid) return;
    const targetId = inv.inviteId || String(inv.id);
    const key = `revoke-inv:${targetId}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      await revokeFamilyInvitationFs(currentUser.uid, targetId);
      setSentInvitations((curr) =>
        curr.map((item) =>
          (item.inviteId || String(item.id)) === targetId
            ? { ...item, status: 'revoked' }
            : item,
        ),
      );
      showTempFeedback(
        'success',
        `Cancelled the invitation for ${inv.inviteeEmail || inv.personName || 'your relative'}.`,
      );
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't cancel that invitation right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleUnblockRelative = async (rel: BlockedRelativeRecord) => {
    if (!currentUser?.uid) return;
    const key = `unblock:${rel.id}`;
    setBusyActionKey(key);
    setFeedback(null);
    try {
      await unblockRelativeFs(currentUser.uid, rel.id || rel.blockedUid);
      setBlockedRelatives((curr) => curr.filter((b) => b.id !== rel.id));
      showTempFeedback('success', `Unblocked ${rel.blockedName}.`);
    } catch (error) {
      showTempFeedback(
        'error',
        formatFirestoreUiError(
          error,
          "We couldn't unblock this person right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleAddBlockedRelative = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBlockSubmitError(null);
    setBlockSubmitBusy(true);
    try {
      let created: BlockedRelativeRecord;
      if (blockMode === 'tree') {
        const picked = familyMembers.find((m) => m.memberDocId === selectedBlockMemberKey);
        if (!picked) {
          setBlockSubmitError('Choose a relative from your family tree first.');
          setBlockSubmitBusy(false);
          return;
        }
        const name = `${picked.firstName} ${picked.lastName}`.trim() || 'Relative';
        created = await blockRelativeFs(currentUser.uid, {
          blockedUid: picked.linkedUid || undefined,
          blockedMemberId: picked.memberDocId,
          blockedName: name,
          reason: 'Hidden silently from Privacy tools',
        });
        setSelectedBlockMemberKey('');
      } else {
        const cleanEmail = blockEmailInput.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setBlockSubmitError('Enter a valid email address and try again.');
          setBlockSubmitBusy(false);
          return;
        }
        const name = blockEmailName.trim() || cleanEmail.split('@')[0] || 'Relative';
        created = await blockRelativeFs(currentUser.uid, {
          blockedEmail: cleanEmail,
          blockedName: name,
          reason: 'Hidden silently by email from Privacy tools',
        });
        setBlockEmailInput('');
        setBlockEmailName('');
      }
      const updatedBlocked = await listBlockedRelativesFs(currentUser.uid);
      setBlockedRelatives(updatedBlocked);
      showTempFeedback(
        'success',
        `You are now hidden from ${created.blockedName}. No notification was sent.`,
      );
    } catch (error) {
      setBlockSubmitError(
        formatFirestoreUiError(
          error,
          "We couldn't block this relative right now. Check your connection and try again.",
        ),
      );
    } finally {
      setBlockSubmitBusy(false);
    }
  };

  const feedbackBanner = feedback ? (
    <div
      role={feedback.kind === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
        feedback.kind === 'success'
          ? 'bg-gs-success-bg text-gs-success-fg'
          : 'bg-gs-error-bg text-gs-error-fg'
      }`}
    >
      {feedback.kind === 'success' ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">{feedback.text}</span>
      <button
        type="button"
        aria-label="Dismiss message"
        onClick={() => setFeedback(null)}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  ) : null;

  // HUB SCREEN: "Privacy tools" (4 rows matching PrivacyTools.dc_1e67cf62.html)
  if (activeTool === 'hub') {
    const toolRows: Array<{
      id: Exclude<PrivacyToolScreen, 'hub'>;
      title: string;
      description: string;
    }> = [
      {
        id: 'sharing_history',
        title: 'Sharing history',
        description: 'See who has been given parts of your information, and when.',
      },
      {
        id: 'consent_records',
        title: 'Consent records',
        description: 'Permissions you have given, and how to take them back.',
      },
      {
        id: 'branch_permissions',
        title: 'Branch permissions',
        description: 'Who can see which branches of your family tree.',
      },
      {
        id: 'blocked_relatives',
        title: 'Blocked relatives',
        description: 'People you have blocked. You can unblock them here.',
      },
    ];

    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        <p className="text-[13px] text-gs-muted">
          Tools to review and change what you have shared.
        </p>

        <section
          aria-label="Privacy tools"
          className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
        >
          {toolRows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelectTool(row.id)}
              className="flex min-h-[72px] w-full items-center gap-3 py-3 text-left transition hover:opacity-90"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold text-gs-text">{row.title}</span>
                <span className="mt-0.5 block text-[13px] leading-[1.35] text-gs-muted">
                  {row.description}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          ))}
        </section>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-4 space-y-3">
        <div className="h-4 w-56 animate-pulse rounded bg-gs-field" />
        <div className="h-40 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        <div className="h-32 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
      </div>
    );
  }

  // TOOL 1: Sharing history (audit trail)
  if (activeTool === 'sharing_history') {
    const filterOptions: Array<{ key: 'all' | SharingAuditCategory; label: string }> = [
      { key: 'all', label: 'All changes' },
      { key: 'branches', label: 'Branches & invites' },
      { key: 'memories', label: 'Stories & media' },
      { key: 'communities', label: 'Communities' },
      { key: 'profile_places', label: 'Profile & places' },
    ];

    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedbackBanner}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] leading-snug text-gs-muted flex-1 min-w-[200px]">
            Every sharing change, invitation, permission update and revocation recorded on your
            account.
          </p>
          <button
            type="button"
            disabled={refreshingAudit}
            onClick={() => void handleRefreshAudit()}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[22px] border border-gs-border bg-gs-surface px-3.5 text-[13px] font-semibold text-gs-text transition hover:bg-gs-field disabled:opacity-60"
          >
            <RotateCcw
              className={`h-4 w-4 ${refreshingAudit ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{refreshingAudit ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>

        {/* Wrapping category filters (no sideways scroll) */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter sharing history">
          {filterOptions.map((tab) => {
            const active = auditFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setAuditFilter(tab.key)}
                className={`min-h-11 rounded-[22px] px-3.5 text-[13px] transition ${
                  active
                    ? 'border border-gs-green bg-gs-green font-bold text-gs-surface'
                    : 'border border-gs-border bg-gs-surface font-semibold text-gs-text hover:bg-gs-bg'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {filteredAuditEntries.length === 0 ? (
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <ShieldCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-[16px] font-bold text-gs-text">No sharing changes yet</h2>
            <p className="text-[13px] leading-relaxed text-gs-muted">
              Whenever you share a branch, change who can see part of your profile, or revoke
              access, it will be recorded here.
            </p>
          </section>
        ) : (
          <ul className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
            {filteredAuditEntries.slice(0, 60).map((entry) => (
              <li key={entry.id} className="p-4 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14px] font-bold text-gs-text break-words">
                    {entry.actionLabel}
                    <span className="font-normal text-gs-muted">
                      {' '}
                      · {formatAuditCategoryLabel(entry.category)}
                    </span>
                  </p>
                  <time
                    className="shrink-0 text-[12px] text-gs-muted tabular-nums"
                    dateTime={entry.createdAt}
                  >
                    {new Date(entry.createdAt).toLocaleString()}
                  </time>
                </div>
                <p className="text-[13px] leading-relaxed text-gs-text break-words">
                  {entry.summary}
                </p>
                {entry.actorName && entry.actorName !== 'You' && (
                  <p className="text-[12px] text-gs-muted">Changed by: {entry.actorName}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // TOOL 2: Consent records
  if (activeTool === 'consent_records') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedbackBanner}

        <p className="text-[13px] leading-snug text-gs-muted">
          Consents recorded for community memberships or elder story dictation. Taking back a
          permission stops sharing right away while keeping your personal and family records safe.
        </p>

        {/* Inline confirmation when revoking an active/pending community membership consent */}
        {leaveConfirmTarget && (
          <section
            role="alertdialog"
            aria-labelledby="leave-community-consent-title"
            className="rounded-2xl border-2 border-gs-error-fg bg-gs-surface p-4 space-y-3"
          >
            <h2 id="leave-community-consent-title" className="text-[16px] font-bold text-gs-text">
              {leaveConfirmTarget.membership.status === 'pending'
                ? `Withdraw request to join ${leaveConfirmTarget.community?.name || leaveConfirmTarget.discovery.name}?`
                : `Leave ${leaveConfirmTarget.community?.name || leaveConfirmTarget.discovery.name}?`}
            </h2>
            <p className="text-[13px] leading-relaxed text-gs-muted">
              {leaveConfirmTarget.membership.status === 'pending'
                ? 'This cancels your join request and takes back your membership consent. Your personal profile and family tree stay untouched.'
                : 'Taking back this consent removes you from the community register, directory and counts. Your personal profile, family tree and stories stay intact.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`}
                onClick={() => void handleConfirmLeaveCommunity(leaveConfirmTarget)}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg px-4 text-[14px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
              >
                {busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`
                  ? 'Updating…'
                  : leaveConfirmTarget.membership.status === 'pending'
                    ? 'Withdraw request'
                    : 'Leave community'}
              </button>
              <button
                type="button"
                disabled={busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`}
                onClick={() => setLeaveConfirmTarget(null)}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </section>
        )}

        {consentRecords.length === 0 ? (
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-[16px] font-bold text-gs-text">No consent records yet</h2>
            <p className="text-[13px] leading-relaxed text-gs-muted">
              When you join a community or record permission for an elder&rsquo;s story, a record
              will appear here so you can review or take it back at any time.
            </p>
          </section>
        ) : (
          <ul className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
            {consentRecords.map((consent) => {
              const isRevoking = busyActionKey === `consent:${consent.id}`;
              const methodLabel =
                consent.method === 'in_app_opt_in'
                  ? 'In-app opt-in'
                  : consent.method === 'verbal_phone_video'
                    ? 'Verbal permission (phone or video)'
                    : consent.method === 'written_note'
                      ? 'Written permission note'
                      : 'Verbal permission (in person)';
              const scopeLabel =
                consent.scope === 'community_membership'
                  ? 'Community membership'
                  : 'Elder dictation';
              const isRevoked = consent.status === 'revoked';

              return (
                <li
                  key={consent.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-bold text-gs-text break-words">
                        {consent.subjectName}
                      </p>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isRevoked
                            ? 'bg-gs-field text-gs-muted'
                            : 'bg-gs-green-tint text-gs-green'
                        }`}
                      >
                        {isRevoked ? 'Revoked' : 'Active'}
                      </span>
                    </div>
                    <p className="text-[13px] font-medium text-gs-text">
                      {scopeLabel} · {consent.purpose}
                    </p>
                    <p className="text-[12px] text-gs-muted tabular-nums">
                      {methodLabel} · Recorded{' '}
                      {new Date(consent.consentedAtIso || consent.createdAt).toLocaleDateString()}
                      {consent.note ? ` · ${consent.note}` : ''}
                      {isRevoked && consent.revokedAtIso
                        ? ` · Revoked ${new Date(consent.revokedAtIso).toLocaleDateString()}`
                        : ''}
                    </p>
                  </div>
                  {!isRevoked && (
                    <button
                      type="button"
                      disabled={isRevoking}
                      onClick={() => void handleRevokeConsentRecord(consent)}
                      className="min-h-11 shrink-0 self-start rounded-[22px] border border-gs-error-fg bg-gs-surface px-4 text-[13px] font-bold text-gs-error-fg transition hover:bg-gs-error-bg disabled:opacity-60 sm:self-center"
                    >
                      {isRevoking ? 'Revoking…' : 'Revoke permission'}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  // TOOL 3: Branch permissions
  if (activeTool === 'branch_permissions') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedbackBanner}

        <p className="text-[13px] leading-snug text-gs-muted">
          Every person you have given branch access to, what they can do, and any open invitations
          you can cancel in one tap.
        </p>

        {activeBranchPermissions.length === 0 && pendingInvitations.length === 0 ? (
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Lock className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-[16px] font-bold text-gs-text">No shared branches yet</h2>
            <p className="text-[13px] leading-relaxed text-gs-muted">
              You have not shared any family branches or sent pending invitations. Everything in
              your family tree stays private to you.
            </p>
          </section>
        ) : (
          <div className="space-y-3">
            {activeBranchPermissions.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-[14px] font-bold text-gs-text">Active branch access</h2>
                <ul className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                  {activeBranchPermissions.map((perm) => {
                    const isChanging = busyActionKey === `perm:${perm.id}`;
                    const isRevoking = busyActionKey === `revoke-perm:${perm.id}`;
                    const permPlain =
                      perm.permissionLevel === 'edit'
                        ? 'Can view, add and edit relatives in this branch'
                        : perm.permissionLevel === 'add'
                          ? 'Can view this branch and add relatives'
                          : 'Can view this branch only';

                    return (
                      <li key={perm.id} className="p-4 space-y-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[15px] font-bold text-gs-text break-words">
                            {perm.branchLabel} · {perm.granteeName || 'Connected relative'}
                          </p>
                          <p className="text-[13px] text-gs-muted">{permPlain}</p>
                          <p className="text-[12px] text-gs-muted tabular-nums">
                            Active since {new Date(perm.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Permission level for ${perm.granteeName || 'relative'} on ${perm.branchLabel}`}
                            value={perm.permissionLevel}
                            disabled={isChanging || isRevoking}
                            onChange={(e) =>
                              void handleBranchPermissionChange(
                                perm,
                                e.target.value as BranchPermissionLevel,
                              )
                            }
                            className="min-h-11 flex-1 min-w-[150px] rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] font-semibold text-gs-text disabled:opacity-60"
                          >
                            <option value="view">View only</option>
                            <option value="add">View &amp; add</option>
                            <option value="edit">View, add &amp; edit</option>
                          </select>
                          <button
                            type="button"
                            disabled={isChanging || isRevoking}
                            onClick={() => void handleRevokeBranchPermission(perm)}
                            className="min-h-11 shrink-0 rounded-[22px] border border-gs-error-fg bg-gs-surface px-4 text-[13px] font-bold text-gs-error-fg transition hover:bg-gs-error-bg disabled:opacity-60"
                          >
                            {isRevoking ? 'Revoking…' : 'Revoke access'}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {pendingInvitations.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-[14px] font-bold text-gs-text">Pending invitations</h2>
                <ul className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                  {pendingInvitations.map((inv) => {
                    const invKey = inv.inviteId || String(inv.id);
                    const isRevokingInv = busyActionKey === `revoke-inv:${invKey}`;
                    const recipientText = inv.inviteeEmail
                      ? inv.inviteeEmail
                      : inv.shareMode === 'account'
                        ? inv.personName || 'GeoSmart relative'
                        : `${inv.personName || 'Relative'} (invitation link)`;
                    const modeText =
                      inv.shareMode === 'account'
                        ? 'Direct GeoSmart share'
                        : inv.shareMode === 'link'
                          ? 'Pending shareable link'
                          : 'Pending email invitation';

                    return (
                      <li
                        key={invKey}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[15px] font-bold text-gs-text break-words">
                            {inv.branchLabel || 'Whole family tree'} · {recipientText}
                          </p>
                          <p className="text-[13px] text-gs-muted">
                            {modeText} · Grants {formatPermissionLabel(inv.permissionLevel)} access
                            if accepted
                          </p>
                          <p className="text-[12px] text-gs-muted tabular-nums">
                            Sent {new Date(inv.createdAt).toLocaleDateString()} · Expires{' '}
                            {new Date(inv.expiresAt).toLocaleDateString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isRevokingInv}
                          onClick={() => void handleRevokeInvitation(inv)}
                          className="min-h-11 shrink-0 self-start rounded-[22px] border border-gs-error-fg bg-gs-surface px-4 text-[13px] font-bold text-gs-error-fg transition hover:bg-gs-error-bg disabled:opacity-60 sm:self-center"
                        >
                          {isRevokingInv ? 'Cancelling…' : 'Cancel invite'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    );
  }

  // TOOL 4: Blocked relatives
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
      {feedbackBanner}

      <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <EyeOff className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-[15px] font-bold text-gs-text">Hide from a relative silently</h2>
            <p className="text-[13px] leading-relaxed text-gs-muted">
              People you block cannot see your profile, stories, events or branches, cannot find
              you, and cannot invite you. They are never told.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddBlockedRelative} className="space-y-3">
          <div
            role="tablist"
            aria-label="How to choose a relative to block"
            className="flex h-11 items-center gap-1 rounded-[22px] bg-gs-field p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={blockMode === 'tree'}
              onClick={() => {
                setBlockMode('tree');
                setBlockSubmitError(null);
              }}
              className={`h-9 flex-1 rounded-[18px] px-3 text-[13px] transition ${
                blockMode === 'tree'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              From family tree
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={blockMode === 'email'}
              onClick={() => {
                setBlockMode('email');
                setBlockSubmitError(null);
              }}
              className={`h-9 flex-1 rounded-[18px] px-3 text-[13px] transition ${
                blockMode === 'email'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              By email
            </button>
          </div>

          {blockMode === 'tree' ? (
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <select
                value={selectedBlockMemberKey}
                onChange={(e) => setSelectedBlockMemberKey(e.target.value)}
                aria-label="Choose a relative from your family tree"
                className="min-h-11 flex-1 rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
              >
                <option value="">Choose a relative in your tree…</option>
                {availableRelativesToBlock.map((m) => (
                  <option key={m.memberDocId || m.personId} value={m.memberDocId || ''}>
                    {m.firstName} {m.lastName} ({m.hasAccount ? 'Connected account' : 'Unjoined'})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={blockSubmitBusy || !selectedBlockMemberKey}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-50"
              >
                <UserX className="h-4 w-4" aria-hidden="true" />
                <span>{blockSubmitBusy ? 'Blocking…' : 'Block silently'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={blockEmailInput}
                  onChange={(e) => setBlockEmailInput(e.target.value)}
                  placeholder="Relative's email address"
                  aria-label="Relative's email address"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text placeholder:text-gs-muted"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={blockEmailName}
                  onChange={(e) => setBlockEmailName(e.target.value)}
                  placeholder="Name or label (optional)"
                  aria-label="Name or label (optional)"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text placeholder:text-gs-muted"
                />
              </div>
              <button
                type="submit"
                disabled={blockSubmitBusy || !blockEmailInput.trim()}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-50 sm:w-auto"
              >
                <UserX className="h-4 w-4" aria-hidden="true" />
                <span>{blockSubmitBusy ? 'Blocking…' : 'Block silently'}</span>
              </button>
            </div>
          )}

          {blockSubmitError && (
            <p role="alert" className="rounded-xl bg-gs-error-bg px-3 py-2 text-[13px] font-medium text-gs-error-fg">
              {blockSubmitError}
            </p>
          )}
        </form>
      </section>

      {blockedRelatives.length === 0 ? (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <UserCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-[16px] font-bold text-gs-text">No blocked relatives</h2>
          <p className="text-[13px] leading-relaxed text-gs-muted">
            You have not blocked anyone. If you ever block someone, they will appear here and you
            can unblock them at any time.
          </p>
        </section>
      ) : (
        <section className="space-y-2">
          <h2 className="text-[14px] font-bold text-gs-text">People you have blocked</h2>
          <ul className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
            {blockedRelatives.map((rel) => {
              const isUnblocking = busyActionKey === `unblock:${rel.id}`;
              const targetKindLabel = rel.blockedUid
                ? 'Account & tree'
                : rel.blockedMemberId
                  ? 'Family tree'
                  : 'Email';
              return (
                <li
                  key={rel.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-bold text-gs-text break-words">
                        {rel.blockedName}
                      </p>
                      <span className="rounded-full bg-gs-field px-2.5 py-0.5 text-[11px] font-semibold text-gs-muted">
                        {targetKindLabel}
                      </span>
                    </div>
                    <p className="text-[12px] text-gs-muted tabular-nums break-all">
                      Blocked on {new Date(rel.createdAt).toLocaleDateString()}
                      {rel.blockedEmailLower ? ` · ${rel.blockedEmailLower}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isUnblocking}
                    onClick={() => void handleUnblockRelative(rel)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-bold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4 text-gs-green" aria-hidden="true" />
                    <span>{isUnblocking ? 'Unblocking…' : 'Unblock'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
};
