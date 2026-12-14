import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Mail,
  Copy,
  Check,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  KeyRound,
  ArrowRight,
  Link2,
  MessageSquare,
  Shield,
  History,
  UserPlus,
  Ban,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import type {
  BranchAuditLogEntry,
  BranchPermissionLevel,
  BranchPermissionRecord,
  ChildHandoverSummary,
  ChildProfileRecord,
  FamilyInvitationRecord,
  FamilyMemberWithPerson,
  InvitationShareMode,
  KinshipDiscoveryMatch,
} from '../types.ts';
import { isUnder18Ymd } from '../lib/age-utils.ts';
import { getDisplayRelationshipLabel, getRelationshipLabel } from '../lib/family-relationships.ts';
import { useAuth } from './AuthContext.tsx';
import {
  acceptFamilyInvitationByCodeFs,
  blockRelativeFs,
  claimChildHandoverFs,
  claimDiscoveredPersonFs,
  createFamilyInvitationFs,
  declineFamilyInvitationFs,
  getBranchAuditLogsFs,
  getKinshipDiscoverySuggestionsFs,
  getOwnerBranchPermissionsFs,
  getSentFamilyInvitationsFs,
  getUserFamilyFs,
  listIncomingChildHandoversFs,
  lookupChildHandoverByCodeFs,
  lookupInvitationByCodeFs,
  recordBranchShareChannelFs,
  revokeBranchPermissionFs,
  revokeFamilyInvitationFs,
  updateBranchPermissionLevelFs,
} from '../lib/firestore-repo.ts';
import {
  buildBranchOptions,
  buildInvitationShareText,
  buildSmsShareHref,
  buildWhatsAppShareHref,
  clearPendingHandoverCode,
  clearPendingInviteCode,
  describePermissionLevel,
  formatAuditActionLabel,
  formatPermissionLabel,
  getPendingHandoverCode,
  getPendingInviteCode,
} from '../lib/branch-sharing.ts';

interface FamilyInvitationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  idToken: string | null;
  onSuccess?: () => void;
  onOpened?: () => void;
  embedded?: boolean;
  existingMembers?: FamilyMemberWithPerson[];
  onHandoverClaimed?: (claimed: ChildProfileRecord) => void;
}

function cleanInviteQueryParam() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('invite') || url.searchParams.has('code') || url.searchParams.has('handover')) {
      url.searchParams.delete('invite');
      url.searchParams.delete('code');
      url.searchParams.delete('handover');
      const nextSearch = url.searchParams.toString();
      window.history.replaceState(null, '', `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
    }
  } catch {
    // Ignore
  }
}

function parseCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('invite=') || trimmed.includes('code=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://geosmart.local/${trimmed.replace(/^\/+/, '')}`);
      const extracted = url.searchParams.get('invite') || url.searchParams.get('code');
      if (extracted) return extracted.trim();
    }
  } catch {
    // Fallback to raw trimmed code
  }
  return trimmed;
}

export const FamilyInvitationsModal: React.FC<FamilyInvitationsModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onOpened,
  embedded = false,
  existingMembers,
  onHandoverClaimed,
}) => {
  const { currentUser } = useAuth();
  const [invitations, setInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [receivedInvitations, setReceivedInvitations] = useState<KinshipDiscoveryMatch[]>([]);
  const [branchPermissions, setBranchPermissions] = useState<BranchPermissionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<BranchAuditLogEntry[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>(existingMembers || []);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Pending link/code preview states
  const [pendingCodePreview, setPendingCodePreview] = useState<KinshipDiscoveryMatch | null>(null);
  const [pendingCodeError, setPendingCodeError] = useState<string | null>(null);
  const [pendingCodeBusy, setPendingCodeBusy] = useState(false);

  // Enter Invitation Code / Link states
  const [manualCode, setManualCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<number | null>(null);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  // Create branch invitation states
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [createBranchId, setCreateBranchId] = useState('all');
  const [createPermission, setCreatePermission] = useState<BranchPermissionLevel>('view');
  const [createMemberPersonId, setCreateMemberPersonId] = useState<number>(0);
  const [createShareMode, setCreateShareMode] = useState<InvitationShareMode>('link');
  const [createInviteeEmail, setCreateInviteeEmail] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createInviteError, setCreateInviteError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    inviteCode: string;
    inviteId: string;
    inviteUrl: string;
    shareMode: InvitationShareMode;
    branchId: string;
    branchLabel: string;
    permissionLevel: BranchPermissionLevel;
    inviterName: string;
    personName: string;
  } | null>(null);

  // Permission management states
  const [updatingPermId, setUpdatingPermId] = useState<string | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [permSuccess, setPermSuccess] = useState<string | null>(null);

  // Pending 18+ childhood handovers
  const [incomingHandovers, setIncomingHandovers] = useState<ChildHandoverSummary[]>([]);
  const [handoverPreview, setHandoverPreview] = useState<ChildHandoverSummary | null>(null);
  const [busyHandoverId, setBusyHandoverId] = useState<string | null>(null);

  const effectiveMembers = existingMembers && existingMembers.length > 0 ? existingMembers : familyMembers;
  const branchOptions = useMemo(() => buildBranchOptions(effectiveMembers), [effectiveMembers]);
  const unlinkedLivingMembers = useMemo(
    () =>
      effectiveMembers.filter(
        (m) => m.isLiving && !m.hasAccount && !m.isMinorChild && !m.childProfileId && !isUnder18Ymd(m.birthDate),
      ),
    [effectiveMembers],
  );

  const loadAllInvitationData = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const [sent, discovery, perms, logs, membersList, handovers] = await Promise.all([
        getSentFamilyInvitationsFs(currentUser.uid),
        getKinshipDiscoverySuggestionsFs(currentUser.uid),
        getOwnerBranchPermissionsFs(currentUser.uid).catch(() => [] as BranchPermissionRecord[]),
        getBranchAuditLogsFs(currentUser.uid).catch(() => [] as BranchAuditLogEntry[]),
        existingMembers ? Promise.resolve(existingMembers) : getUserFamilyFs(currentUser.uid).catch(() => [] as FamilyMemberWithPerson[]),
        listIncomingChildHandoversFs(currentUser.uid).catch(() => [] as ChildHandoverSummary[]),
      ]);
      setIncomingHandovers(handovers);
      setInvitations(sent);
      setBranchPermissions(perms);
      setAuditLogs(logs);
      setFamilyMembers(membersList);
      if (discovery.emailVerified) {
        setReceivedInvitations(discovery.suggestions);
        setDiscoveryError(null);
      } else {
        setReceivedInvitations([]);
        setDiscoveryError('Verify your email address to view invitations sent to you.');
      }

      const storedCode = getPendingInviteCode();
      if (storedCode) {
        try {
          const preview = await lookupInvitationByCodeFs(currentUser.uid, storedCode);
          setPendingCodePreview(preview);
          setPendingCodeError(null);
        } catch (err: any) {
          setPendingCodePreview(null);
          setPendingCodeError(err?.message || 'This invitation link is no longer valid.');
        }
      } else {
        setPendingCodePreview(null);
        setPendingCodeError(null);
      }

      const storedHandover = getPendingHandoverCode();
      if (storedHandover) {
        try {
          const hPreview = await lookupChildHandoverByCodeFs(currentUser.uid, storedHandover);
          setHandoverPreview(hPreview);
          setPendingCodeError(null);
        } catch (err: any) {
          setHandoverPreview(null);
          setRedeemError(err?.message || 'This 18+ handover link is no longer valid.');
        }
      }
    } catch (err) {
      console.error('Failed to load invitations:', err);
      setDiscoveryError('Could not load invitations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadAllInvitationData();
      onOpened?.();
      setManualCode('');
      setRedeemSuccess(null);
      setRedeemError(null);
      setPermError(null);
      setPermSuccess(null);
    }
  }, [isOpen, currentUser?.uid]);

  if (!isOpen) return null;

  const copyText = (
    key: string,
    value: string,
    auditMeta?: {
      channel: 'link' | 'sms';
      invitationId: string;
      branchId: string;
      branchLabel: string;
      permissionLevel: BranchPermissionLevel;
      targetName?: string;
    },
  ) => {
    navigator.clipboard.writeText(value);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 2500);
    if (currentUser?.uid && auditMeta) {
      void recordBranchShareChannelFs(currentUser.uid, auditMeta).then(() => loadAllInvitationData());
    }
  };

  const handleAcceptPreviewInvite = async () => {
    if (!currentUser?.uid || !pendingCodePreview?.inviteCode) return;
    setPendingCodeBusy(true);
    setRedeemError(null);
    setRedeemSuccess(null);
    try {
      await acceptFamilyInvitationByCodeFs(currentUser.uid, pendingCodePreview.inviteCode);
      clearPendingInviteCode();
      cleanInviteQueryParam();
      setRedeemSuccess(
        `Invitation accepted! You now have ${formatPermissionLabel(pendingCodePreview.permissionLevel)} access to "${pendingCodePreview.branchLabel || 'Whole Family Tree'}".`,
      );
      setPendingCodePreview(null);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPendingCodeError(err.message || 'Failed to accept invitation.');
    } finally {
      setPendingCodeBusy(false);
    }
  };

  const handleDeclinePreviewInvite = async () => {
    if (!currentUser?.uid || !pendingCodePreview) return;
    setPendingCodeBusy(true);
    setRedeemError(null);
    try {
      await declineFamilyInvitationFs(currentUser.uid, {
        inviteId: pendingCodePreview.inviteId,
        inviteCode: pendingCodePreview.inviteCode,
      });
      clearPendingInviteCode();
      cleanInviteQueryParam();
      setPendingCodePreview(null);
      setRedeemSuccess(`Invitation declined. ${pendingCodePreview.discoveredByName} will see this update in their audit trail.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPendingCodeError(err.message || 'Failed to decline invitation.');
    } finally {
      setPendingCodeBusy(false);
    }
  };

  const handleDismissPendingNotice = () => {
    clearPendingInviteCode();
    cleanInviteQueryParam();
    setPendingCodePreview(null);
    setPendingCodeError(null);
  };

  const handleClaimInvitation = async (invitationId: number) => {
    if (!currentUser?.uid) return;
    setBusyInvitationId(invitationId);
    setRedeemError(null);
    try {
      await claimDiscoveredPersonFs(currentUser.uid, invitationId);
      setReceivedInvitations((current) => current.filter((invitation) => invitation.invitationId !== invitationId));
      setRedeemSuccess('Invitation accepted! Branch access is now active.');
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (error: any) {
      setRedeemError(error.message || 'Failed to accept invitation.');
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleDeclineReceivedInvitation = async (invitation: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid) return;
    setBusyInvitationId(invitation.invitationId);
    setRedeemError(null);
    try {
      await declineFamilyInvitationFs(currentUser.uid, {
        inviteId: invitation.inviteId,
        invitationNumericId: invitation.invitationId,
      });
      setReceivedInvitations((current) => current.filter((item) => item.invitationId !== invitation.invitationId));
      setRedeemSuccess(`Declined invitation from ${invitation.discoveredByName}.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (error: any) {
      setRedeemError(error.message || 'Failed to decline invitation.');
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleHideFromPreviewInviter = async () => {
    if (!currentUser?.uid || !pendingCodePreview?.inviterUid) return;
    setPendingCodeBusy(true);
    setPendingCodeError(null);
    try {
      await blockRelativeFs(currentUser.uid, {
        blockedUid: pendingCodePreview.inviterUid,
        blockedName: pendingCodePreview.discoveredByName,
        reason: 'Silently hidden from invitation link',
      });
      clearPendingInviteCode();
      cleanInviteQueryParam();
      setPendingCodePreview(null);
      setRedeemSuccess(`Silently hid from ${pendingCodePreview.discoveredByName}. They were not notified.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPendingCodeError(err.message || 'Could not hide from this relative.');
    } finally {
      setPendingCodeBusy(false);
    }
  };

  const handleHideFromReceivedInviter = async (invitation: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid || !invitation.inviterUid) return;
    setBusyInvitationId(invitation.invitationId);
    setRedeemError(null);
    try {
      await blockRelativeFs(currentUser.uid, {
        blockedUid: invitation.inviterUid,
        blockedName: invitation.discoveredByName,
        reason: 'Silently hidden from incoming invitation',
      });
      setReceivedInvitations((current) =>
        current.filter((item) => item.inviterUid !== invitation.inviterUid),
      );
      setRedeemSuccess(`Silently hid from ${invitation.discoveredByName}. They were not notified.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (error: any) {
      setRedeemError(error.message || 'Could not hide from this relative.');
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleClaimChildHandover = async (opts: { handoverId?: string; handoverCode?: string }) => {
    if (!currentUser?.uid) return;
    const key = opts.handoverId || opts.handoverCode || 'code';
    setBusyHandoverId(key);
    setRedeemError(null);
    try {
      const claimed = await claimChildHandoverFs(currentUser.uid, opts);
      clearPendingHandoverCode();
      cleanInviteQueryParam();
      setHandoverPreview(null);
      setIncomingHandovers((prev) => prev.filter((h) => h.id !== opts.handoverId));
      setRedeemSuccess('Childhood profile claimed. Complete your privacy review now.');
      await loadAllInvitationData();
      await onSuccess?.();
      onHandoverClaimed?.(claimed);
    } catch (err: any) {
      setRedeemError(err.message || 'Could not claim this 18+ handover.');
    } finally {
      setBusyHandoverId(null);
    }
  };

  const handleLookupManualCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!currentUser?.uid || !trimmed) return;
    let handoverParam = '';
    try {
      if (trimmed.includes('handover=')) {
        const u = new URL(trimmed.startsWith('http') ? trimmed : `https://geosmart.local/${trimmed.replace(/^\/+/, '')}`);
        handoverParam = (u.searchParams.get('handover') || '').trim();
      }
    } catch {
      // Ignore
    }
    const cleanCode = handoverParam || parseCodeInput(trimmed);
    setRedeeming(true);
    setRedeemError(null);
    setRedeemSuccess(null);

    try {
      if (handoverParam) {
        const hPreview = await lookupChildHandoverByCodeFs(currentUser.uid, handoverParam);
        setHandoverPreview(hPreview);
        setPendingCodePreview(null);
        setManualCode('');
      } else {
        try {
          const preview = await lookupInvitationByCodeFs(currentUser.uid, cleanCode);
          setPendingCodePreview(preview);
          setHandoverPreview(null);
          setPendingCodeError(null);
          setManualCode('');
        } catch (inviteErr: any) {
          try {
            const hPreview = await lookupChildHandoverByCodeFs(currentUser.uid, cleanCode);
            setHandoverPreview(hPreview);
            setPendingCodePreview(null);
            setPendingCodeError(null);
            setManualCode('');
          } catch {
            throw inviteErr;
          }
        }
      }
    } catch (err: any) {
      setRedeemError(err.message || 'Could not find that invitation code or link.');
    } finally {
      setRedeeming(false);
    }
  };

  const handleCreateBranchInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setCreatingInvite(true);
    setCreateInviteError(null);
    try {
      const branch = branchOptions.find((b) => b.branchId === createBranchId) || branchOptions[0];
      const member = unlinkedLivingMembers.find((m) => m.personId === createMemberPersonId);
      const data = await createFamilyInvitationFs(currentUser.uid, {
        personId: member ? member.personId : undefined,
        relationshipType: member ? member.relationshipType : 'relative',
        inviteeEmail: createShareMode === 'email' ? createInviteeEmail.trim() : '',
        shareMode: createShareMode,
        branchId: branch?.branchId || 'all',
        branchScope: branch?.branchScope || 'all',
        branchRootPersonId: branch?.branchRootPersonId || 0,
        branchLabel: branch?.branchLabel || 'Whole Family Tree',
        permissionLevel: createPermission,
      });
      setCreatedResult(data);
      setCreateInviteeEmail('');
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setCreateInviteError(err.message || 'Failed to create branch invitation.');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeSentInvite = async (inviteId?: string) => {
    if (!currentUser?.uid || !inviteId) return;
    setRevokingInviteId(inviteId);
    setPermError(null);
    try {
      await revokeFamilyInvitationFs(currentUser.uid, inviteId);
      setPermSuccess('Pending invitation revoked and logged.');
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPermError(err.message || 'Failed to revoke invitation.');
    } finally {
      setRevokingInviteId(null);
    }
  };

  const handleChangePermission = async (permId: string, nextLevel: BranchPermissionLevel) => {
    if (!currentUser?.uid) return;
    setUpdatingPermId(permId);
    setPermError(null);
    setPermSuccess(null);
    try {
      await updateBranchPermissionLevelFs(currentUser.uid, permId, nextLevel);
      setPermSuccess(`Permission updated to ${formatPermissionLabel(nextLevel)} and recorded in the audit trail.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPermError(err.message || 'Could not update branch permission.');
    } finally {
      setUpdatingPermId(null);
    }
  };

  const handleRevokePermission = async (permId: string, granteeName: string) => {
    if (!currentUser?.uid) return;
    setUpdatingPermId(permId);
    setPermError(null);
    setPermSuccess(null);
    try {
      await revokeBranchPermissionFs(currentUser.uid, permId);
      setPermSuccess(`Access revoked for ${granteeName} and recorded in the audit trail.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      setPermError(err.message || 'Could not revoke access.');
    } finally {
      setUpdatingPermId(null);
    }
  };

  const createdShareText = createdResult
    ? buildInvitationShareText({
        inviterName: createdResult.inviterName,
        personName: createdResult.personName,
        branchLabel: createdResult.branchLabel,
        permissionLevel: createdResult.permissionLevel,
        inviteUrl: createdResult.inviteUrl,
        inviteCode: createdResult.inviteCode,
      })
    : '';

  return (
    <div className={embedded ? 'w-full' : 'fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4'}>
      <div className={embedded
        ? 'mx-auto w-full max-w-6xl space-y-6'
        : 'max-h-[90dvh] w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl flex flex-col'}>
        {/* Header */}
        <div className={embedded
          ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4'
          : 'flex items-center justify-between bg-[#05224C] px-6 py-4 text-white'}>
          <div className="flex items-center space-x-2.5">
            {!embedded && <Mail className="w-5 h-5 text-sky-300" />}
            <div>
              <h1 className={embedded ? 'text-2xl font-bold tracking-tight text-[#05224C] sm:text-3xl' : 'text-base font-bold'}>
                {embedded ? 'Invitations & Branch Access' : 'Family Invitations & Branch Access'}
              </h1>
              <p className={embedded ? 'mt-1 text-sm text-slate-500' : 'text-xs text-sky-200'}>
                Invite relatives by link, SMS, or WhatsApp, accept or decline invitations, and manage branch permissions.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreatePanel((open) => !open);
                setCreatedResult(null);
                setCreateInviteError(null);
              }}
              className={embedded
                ? 'min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition shadow-xs'
                : 'min-h-10 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition'}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{showCreatePanel ? 'Hide Invite Form' : 'Invite Relative'}</span>
            </button>
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close invitations"
                className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-md p-1 text-slate-300 transition hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Content */}
        <div className={embedded ? 'space-y-6' : 'flex-1 space-y-6 overflow-y-auto p-5 sm:p-6'}>
          {/* Pending Link Invitation Review Card */}
          {(pendingCodePreview || pendingCodeError) && (
            <div className="rounded-2xl border-2 border-[#05224C] bg-sky-50/70 p-4 sm:p-5 space-y-3 shadow-xs">
              {pendingCodePreview ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-sky-900">
                        Branch Invitation Ready for Your Decision
                      </p>
                      <h2 className="mt-1 text-base font-bold text-[#05224C]">
                        {pendingCodePreview.discoveredByName} invited you to &ldquo;{pendingCodePreview.branchLabel || 'Whole Family Tree'}&rdquo;
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleDismissPendingNotice}
                      aria-label="Dismiss invitation preview"
                      className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="rounded-xl border border-sky-200 bg-white p-3.5 text-xs space-y-1.5">
                    <p className="text-slate-700">
                      <span className="font-semibold text-slate-900">Branch Owner:</span> {pendingCodePreview.discoveredByName}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold text-slate-900">Branch Shared:</span> {pendingCodePreview.branchLabel || 'Whole Family Tree'}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold text-slate-900">Permission Offered:</span>{' '}
                      <span className="font-bold text-[#05224C]">{formatPermissionLabel(pendingCodePreview.permissionLevel)}</span> —{' '}
                      {describePermissionLevel(pendingCodePreview.permissionLevel || 'view')}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
                    {pendingCodePreview.inviterUid && (
                      <button
                        type="button"
                        disabled={pendingCodeBusy}
                        onClick={() => void handleHideFromPreviewInviter()}
                        className="min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60 sm:mr-auto"
                      >
                        <EyeOff className="w-4 h-4" />
                        <span>Hide silently</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pendingCodeBusy}
                      onClick={handleDeclinePreviewInvite}
                      className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                    >
                      <X className="w-4 h-4" />
                      <span>Decline Invitation</span>
                    </button>
                    <button
                      type="button"
                      disabled={pendingCodeBusy}
                      onClick={handleAcceptPreviewInvite}
                      className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition shadow-xs disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{pendingCodeBusy ? 'Processing...' : 'Accept & Connect'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pendingCodeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDismissPendingNotice}
                    className="text-xs font-semibold text-slate-600 hover:underline shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Create Branch Invitation Panel */}
          {showCreatePanel && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#05224C]">Invite a Relative to a Branch</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pick the branch and permission level (`View`, `Add`, or `Edit`). You remain the branch owner and can change or revoke access at any time.
                  </p>
                </div>
              </div>

              {createdResult ? (
                <div className="rounded-xl border border-sky-300 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-slate-500">Invitation Created</p>
                      <p className="text-xs font-bold text-[#05224C]">
                        {createdResult.branchLabel} · Permission: {formatPermissionLabel(createdResult.permissionLevel)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatedResult(null)}
                      className="text-xs font-semibold text-sky-700 hover:underline"
                    >
                      Create another
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      readOnly
                      value={createdResult.inviteUrl}
                      aria-label="Generated invitation link"
                      className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        copyText('created-link', createdResult.inviteUrl, {
                          channel: 'link',
                          invitationId: createdResult.inviteId,
                          branchId: createdResult.branchId,
                          branchLabel: createdResult.branchLabel,
                          permissionLevel: createdResult.permissionLevel,
                          targetName: createdResult.personName,
                        })
                      }
                      className="min-h-11 px-4 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      {copiedId === 'created-link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'created-link' ? 'Link Copied' : 'Copy Link'}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold uppercase text-slate-500 block">
                      SMS or WhatsApp Share Message
                    </span>
                    <textarea
                      readOnly
                      rows={3}
                      value={createdShareText}
                      aria-label="SMS and WhatsApp share message"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 resize-none"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          copyText('created-text', createdShareText, {
                            channel: 'sms',
                            invitationId: createdResult.inviteId,
                            branchId: createdResult.branchId,
                            branchLabel: createdResult.branchLabel,
                            permissionLevel: createdResult.permissionLevel,
                            targetName: createdResult.personName,
                          })
                        }
                        className="min-h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5"
                      >
                        {copiedId === 'created-text' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === 'created-text' ? 'Copied Text' : 'Copy Share Text'}</span>
                      </button>
                      <a
                        href={buildWhatsAppShareHref(createdShareText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (currentUser?.uid) {
                            void recordBranchShareChannelFs(currentUser.uid, {
                              channel: 'whatsapp',
                              invitationId: createdResult.inviteId,
                              branchId: createdResult.branchId,
                              branchLabel: createdResult.branchLabel,
                              permissionLevel: createdResult.permissionLevel,
                              targetName: createdResult.personName,
                            }).then(() => loadAllInvitationData());
                          }
                        }}
                        className="min-h-11 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Share via WhatsApp</span>
                      </a>
                      <a
                        href={buildSmsShareHref(createdShareText)}
                        onClick={() => {
                          if (currentUser?.uid) {
                            void recordBranchShareChannelFs(currentUser.uid, {
                              channel: 'sms',
                              invitationId: createdResult.inviteId,
                              branchId: createdResult.branchId,
                              branchLabel: createdResult.branchLabel,
                              permissionLevel: createdResult.permissionLevel,
                              targetName: createdResult.personName,
                            }).then(() => loadAllInvitationData());
                          }
                        }}
                        className="min-h-11 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Share via SMS</span>
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateBranchInvite} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Choose Branch
                      </label>
                      <select
                        value={createBranchId}
                        onChange={(e) => setCreateBranchId(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C]"
                      >
                        {branchOptions.map((option) => (
                          <option key={option.branchId} value={option.branchId}>
                            {option.branchLabel} ({option.memberCount ?? 0})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Link to Relative Record (Optional)
                      </label>
                      <select
                        value={createMemberPersonId}
                        onChange={(e) => setCreateMemberPersonId(Number(e.target.value))}
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C]"
                      >
                        <option value={0}>General branch invitation (any relative)</option>
                        {unlinkedLivingMembers.map((m) => (
                          <option key={m.personId} value={m.personId}>
                            {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1">
                      Permission Level
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
                      {(['view', 'add', 'edit'] as BranchPermissionLevel[]).map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={createPermission === level}
                          onClick={() => setCreatePermission(level)}
                          className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                            createPermission === level
                              ? 'bg-[#05224C] text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {formatPermissionLabel(level)}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      {describePermissionLevel(createPermission)}
                    </p>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1">
                      Delivery Method
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1">
                      <button
                        type="button"
                        aria-pressed={createShareMode === 'link'}
                        onClick={() => setCreateShareMode('link')}
                        className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                          createShareMode === 'link'
                            ? 'bg-[#05224C] text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Share Link / SMS / WhatsApp
                      </button>
                      <button
                        type="button"
                        aria-pressed={createShareMode === 'email'}
                        onClick={() => setCreateShareMode('email')}
                        className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                          createShareMode === 'email'
                            ? 'bg-[#05224C] text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        Verified Email Only
                      </button>
                    </div>
                  </div>

                  {createShareMode === 'email' && (
                    <input
                      type="email"
                      required
                      maxLength={254}
                      value={createInviteeEmail}
                      onChange={(e) => setCreateInviteeEmail(e.target.value)}
                      placeholder="Enter their verified email"
                      className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C]"
                    />
                  )}

                  {createInviteError && <p className="text-xs text-red-600">{createInviteError}</p>}
                  <button
                    type="submit"
                    disabled={creatingInvite}
                    className="w-full min-h-11 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold transition disabled:opacity-60"
                  >
                    {creatingInvite ? 'Creating Invitation...' : 'Create Branch Invitation'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Invitations addressed to the signed-in user's verified email */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Invitations sent to your email</h4>
              <p className="mt-1 text-xs text-slate-500">Review the branch and permission offered, then choose to accept or decline.</p>
            </div>
            {discoveryError ? (
              <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{discoveryError}</p>
            ) : receivedInvitations.length === 0 ? (
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">No pending email-addressed invitations right now.</p>
            ) : receivedInvitations.map((invitation) => (
              <div key={invitation.invitationId} className="flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">{invitation.personName}</p>
                  <p className="text-xs text-slate-700">
                    Invited by <span className="font-semibold">{invitation.discoveredByName}</span> · {getRelationshipLabel(invitation.suggestedRelationship, invitation.suggestedGender)}
                  </p>
                  <p className="text-xs font-medium text-[#05224C]">
                    Branch: {invitation.branchLabel || 'Whole Family Tree'} · Permission: {formatPermissionLabel(invitation.permissionLevel)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {invitation.inviterUid && (
                    <button
                      type="button"
                      onClick={() => void handleHideFromReceivedInviter(invitation)}
                      disabled={busyInvitationId !== null}
                      title="Silently hide so this relative cannot see, invite, or suggest anything about you (no notification sent)"
                      className="min-h-11 inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hide silently</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeclineReceivedInvitation(invitation)}
                    disabled={busyInvitationId !== null}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClaimInvitation(invitation.invitationId)}
                    disabled={busyInvitationId !== null}
                    className="min-h-11 rounded-lg bg-[#05224C] px-4 text-xs font-semibold text-white hover:bg-[#07306b] disabled:opacity-60"
                  >
                    {busyInvitationId === invitation.invitationId ? 'Connecting…' : 'Accept & connect'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* 18+ Childhood Record Handovers Ready to Claim */}
          {(incomingHandovers.length > 0 || handoverPreview) && (
            <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900">
                    18+ Childhood Record Handover Ready
                  </h4>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Claim ownership of the childhood profile managed for you. You will immediately review every field and viewer choice before keeping or deleting it.
                  </p>
                </div>
              </div>
              {handoverPreview && (
                <div className="rounded-xl border border-emerald-300 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Childhood profile for {handoverPreview.childFirstName}
                    </p>
                    <p className="text-xs text-slate-600">
                      Handed over by {handoverPreview.guardianName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyHandoverId !== null}
                    onClick={() =>
                      void handleClaimChildHandover({
                        handoverId: handoverPreview.id,
                        handoverCode: handoverPreview.handoverCode,
                      })
                    }
                    className="min-h-11 rounded-lg bg-[#05224C] hover:bg-[#07306b] px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60"
                  >
                    {busyHandoverId ? 'Claiming…' : 'Claim & review everything'}
                  </button>
                </div>
              )}
              {incomingHandovers.map((h) => (
                <div
                  key={h.id}
                  className="rounded-xl border border-emerald-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Childhood profile for {h.childFirstName}
                    </p>
                    <p className="text-xs text-slate-600">
                      Prepared by {h.guardianName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyHandoverId !== null}
                    onClick={() => void handleClaimChildHandover({ handoverId: h.id })}
                    className="min-h-11 rounded-lg bg-[#05224C] hover:bg-[#07306b] px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60"
                  >
                    {busyHandoverId === h.id ? 'Claiming…' : 'Claim & review everything'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Enter Invitation Code or Paste Link */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-sky-50 via-slate-50 to-indigo-50/40 border border-sky-200 space-y-3 shadow-2xs">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#05224C] text-white flex items-center justify-center flex-shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-[#05224C]">
                  Have an invitation link or code from a relative?
                </h4>
                <p className="text-[11px] text-slate-500">
                  Paste the invite link or enter the one-time code to review the branch and accept or decline.
                </p>
              </div>
            </div>

            <form onSubmit={handleLookupManualCode} className="flex flex-col sm:flex-row gap-2 pt-1">
              <input
                type="text"
                required
                maxLength={320}
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value);
                  setRedeemError(null);
                }}
                placeholder="Paste invite link or code"
                className="flex-1 min-h-11 px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none placeholder:font-sans placeholder:tracking-normal"
              />
              <button
                type="submit"
                disabled={redeeming || !manualCode.trim()}
                className="min-h-11 px-4 py-2 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center justify-center space-x-1.5 transition disabled:opacity-50 whitespace-nowrap shadow-xs"
              >
                {redeeming ? (
                  <span>Checking...</span>
                ) : (
                  <>
                    <span>Review Invitation</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>

            {redeemError && (
              <div className="text-xs text-red-600 flex items-center space-x-1.5 pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{redeemError}</span>
              </div>
            )}

            {redeemSuccess && (
              <div className="text-xs text-emerald-700 font-semibold flex items-center space-x-1.5 pt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{redeemSuccess}</span>
              </div>
            )}
          </div>

          {/* Branch Access & Single-Owner Permissions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[#05224C]" />
                  <span>Branch Access &amp; Permissions ({branchPermissions.length})</span>
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Single owner: <span className="font-semibold text-slate-700">You</span>. Change a relative&apos;s access between View, Add, or Edit, or revoke it anytime.
                </p>
              </div>
            </div>

            {permError && <p className="text-xs text-red-600">{permError}</p>}
            {permSuccess && <p className="text-xs font-semibold text-emerald-700">{permSuccess}</p>}

            {branchPermissions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                No relatives have accepted access to your branches yet. When a relative accepts an invitation, you can adjust or revoke their permission here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {branchPermissions.map((perm) => (
                  <div
                    key={perm.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{perm.granteeName}</p>
                      <p className="text-xs text-slate-600">
                        Branch: <span className="font-semibold text-slate-800">{perm.branchLabel}</span> · Owner: You
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Status:{' '}
                        <span className={perm.status === 'active' ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                          {perm.status === 'active' ? `Active (${formatPermissionLabel(perm.permissionLevel)})` : 'Revoked'}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Permission level for ${perm.granteeName} on ${perm.branchLabel}`}
                        value={perm.permissionLevel}
                        disabled={updatingPermId === perm.id}
                        onChange={(e) => void handleChangePermission(perm.id, e.target.value as BranchPermissionLevel)}
                        className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 disabled:opacity-60"
                      >
                        <option value="view">View</option>
                        <option value="add">Add</option>
                        <option value="edit">Edit</option>
                      </select>

                      {perm.status === 'active' ? (
                        <button
                          type="button"
                          disabled={updatingPermId === perm.id}
                          onClick={() => void handleRevokePermission(perm.id, perm.granteeName)}
                          className="min-h-11 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 inline-flex items-center gap-1 disabled:opacity-60"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={updatingPermId === perm.id}
                          onClick={() => void handleChangePermission(perm.id, perm.permissionLevel)}
                          className="min-h-11 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 disabled:opacity-60"
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Invitations You Sent */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Invitations You Sent ({invitations.length})
                </h4>
                <p className="text-xs text-slate-500">
                  Track invitation status (`Pending`, `Accepted`, `Declined`, or `Revoked`) and revoke pending invites anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAllInvitationData()}
                title="Refresh invitations"
                className="min-h-10 min-w-10 inline-flex items-center justify-center p-1.5 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-100 transition"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {loading ? (
              <div className="py-8 text-center text-slate-400 text-xs">Loading invitation records...</div>
            ) : invitations.length === 0 ? (
              <div className="py-8 text-center space-y-2 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <Mail className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-700">No invitations sent yet</p>
                <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                  Click &ldquo;Invite Relative&rdquo; above or open any living relative&apos;s card in your family tree to generate a link, SMS, or WhatsApp invite.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {invitations.map((inv) => {
                  const isExpired = inv.status === 'expired' || (inv.status === 'pending' && new Date(inv.expiresAt).getTime() <= Date.now());
                  return (
                    <div
                      key={inv.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h4 className="text-sm font-bold text-slate-900">{inv.personName}</h4>
                          {inv.personId > 0 && (
                            <span className="text-xs font-medium text-slate-500 capitalize">
                              · {getRelationshipLabel(inv.relationshipType, inv.gender)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">
                          Branch: <span className="font-semibold text-slate-800">{inv.branchLabel || 'Whole Family Tree'}</span> ·{' '}
                          Permission: <span className="font-semibold text-[#05224C]">{formatPermissionLabel(inv.permissionLevel)}</span> ·{' '}
                          <span>{inv.shareMode === 'link' ? 'Share link / SMS / WhatsApp' : `Email: ${inv.inviteeEmail}`}</span>
                        </p>
                        <div className="flex items-center space-x-3 text-[11px] text-slate-400 pt-0.5">
                          <span>Created: {new Date(inv.createdAt).toLocaleDateString()}</span>
                          <span>·</span>
                          <span>Expires: {new Date(inv.expiresAt).toLocaleDateString()}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3">
                        <div className="text-xs">
                          {inv.status === 'accepted' ? (
                            <span className="text-emerald-700 font-semibold inline-flex items-center space-x-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Accepted</span>
                            </span>
                          ) : inv.status === 'declined' ? (
                            <span className="text-amber-800 font-semibold">Declined</span>
                          ) : inv.status === 'revoked' ? (
                            <span className="text-slate-600 font-medium">Revoked</span>
                          ) : isExpired ? (
                            <span className="text-red-600 font-medium">Expired</span>
                          ) : (
                            <span className="text-amber-700 font-semibold inline-flex items-center space-x-1">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Pending</span>
                            </span>
                          )}
                        </div>

                        {inv.status === 'pending' && !isExpired && inv.inviteId && (
                          <button
                            type="button"
                            disabled={revokingInviteId === inv.inviteId}
                            onClick={() => void handleRevokeSentInvite(inv.inviteId)}
                            className="min-h-11 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 disabled:opacity-60"
                          >
                            {revokingInviteId === inv.inviteId ? 'Revoking...' : 'Revoke'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sharing & Permission Audit Trail (Owner Only) */}
          <div className="space-y-3">
            <div className="border-b border-slate-200 pb-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#05224C]" />
                <span>Branch Sharing &amp; Permission Audit Trail ({auditLogs.length})</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable owner record of every invitation created, shared, accepted, declined, permission change, and revocation.
              </p>
            </div>

            {auditLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
                No branch sharing events recorded yet.
              </p>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {auditLogs.map((entry) => (
                  <div key={entry.id} className="p-3.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#05224C]">
                        {formatAuditActionLabel(entry.action)}
                      </span>
                      <time className="text-[11px] text-slate-400" dateTime={entry.createdAt}>
                        {new Date(entry.createdAt).toLocaleString()}
                      </time>
                    </div>
                    <p className="text-slate-700">{entry.summary}</p>
                    <p className="text-[11px] text-slate-500">
                      Branch: {entry.branchLabel} · By: {entry.actorName}
                      {entry.previousPermission && entry.newPermission && entry.previousPermission !== entry.newPermission
                        ? ` · ${formatPermissionLabel(entry.previousPermission)} → ${formatPermissionLabel(entry.newPermission)}`
                        : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        {!embedded && (
          <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-6 py-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
