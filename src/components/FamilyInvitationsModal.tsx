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
  Search,
} from 'lucide-react';
import type {
  BranchAuditLogEntry,
  BranchPermissionLevel,
  BranchPermissionRecord,
  ChildHandoverSummary,
  ChildProfileRecord,
  ConnectedRelativeOption,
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
  createMultipleBranchInvitationsFs,
  declineFamilyInvitationFs,
  getBranchAuditLogsFs,
  getConnectedRelativesForSharingFs,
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
  type CreatedFamilyInvitationResult,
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
  onSuccess?: (feedbackMessage?: string) => void | Promise<void>;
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
  const [acceptingAll, setAcceptingAll] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  // Create branch invitation states
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>(['all']);
  const [branchSearch, setBranchSearch] = useState('');
  const [createPermission, setCreatePermission] = useState<BranchPermissionLevel>('view');
  const [createRecipientKey, setCreateRecipientKey] = useState<string>('general');
  const [connectedRelatives, setConnectedRelatives] = useState<ConnectedRelativeOption[]>([]);
  const [createShareMode, setCreateShareMode] = useState<InvitationShareMode>('link');
  const [createInviteeEmail, setCreateInviteeEmail] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createInviteError, setCreateInviteError] = useState<string | null>(null);
  const [createdResults, setCreatedResults] = useState<CreatedFamilyInvitationResult[]>([]);
  const contentContainerRef = React.useRef<HTMLDivElement | null>(null);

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
  const shareableLivingMembers = useMemo(
    () =>
      effectiveMembers.filter(
        (m) => m.isLiving && !m.isMinorChild && !m.childProfileId && !isUnder18Ymd(m.birthDate),
      ),
    [effectiveMembers],
  );
  const linkedTreeMembers = useMemo(
    () => shareableLivingMembers.filter((m) => Boolean(m.linkedUid)),
    [shareableLivingMembers],
  );
  const unclaimedTreeMembers = useMemo(
    () => shareableLivingMembers.filter((m) => !m.linkedUid),
    [shareableLivingMembers],
  );
  const extraConnectedRelatives = useMemo(() => {
    const linkedUids = new Set(linkedTreeMembers.map((m) => m.linkedUid).filter(Boolean));
    return connectedRelatives.filter((r) => !linkedUids.has(r.uid));
  }, [connectedRelatives, linkedTreeMembers]);

  const loadAllInvitationData = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const [sent, discovery, perms, logs, membersList, handovers, connected] = await Promise.all([
        getSentFamilyInvitationsFs(currentUser.uid),
        getKinshipDiscoverySuggestionsFs(currentUser.uid),
        getOwnerBranchPermissionsFs(currentUser.uid).catch(() => [] as BranchPermissionRecord[]),
        getBranchAuditLogsFs(currentUser.uid).catch(() => [] as BranchAuditLogEntry[]),
        existingMembers ? Promise.resolve(existingMembers) : getUserFamilyFs(currentUser.uid).catch(() => [] as FamilyMemberWithPerson[]),
        listIncomingChildHandoversFs(currentUser.uid).catch(() => [] as ChildHandoverSummary[]),
        getConnectedRelativesForSharingFs(currentUser.uid).catch(() => [] as ConnectedRelativeOption[]),
      ]);
      setIncomingHandovers(handovers);
      setInvitations(sent);
      setBranchPermissions(perms);
      setAuditLogs(logs);
      setFamilyMembers(membersList);
      setConnectedRelatives(connected);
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
          console.error('Failed to look up invitation code:', err);
          setPendingCodePreview(null);
          setPendingCodeError('This invitation link is no longer valid. Ask your relative to send a new link.');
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
          console.error('Failed to look up handover code:', err);
          setHandoverPreview(null);
          setRedeemError('This handover link is no longer valid. Ask your relative to send a new link.');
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
      const msg = `Connected! You now have ${formatPermissionLabel(pendingCodePreview.permissionLevel)} access to "${pendingCodePreview.branchLabel || 'Whole Family Tree'}" shared by ${pendingCodePreview.discoveredByName}.`;
      setRedeemSuccess(msg);
      setPendingCodePreview(null);
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      await loadAllInvitationData();
      await onSuccess?.(msg);
    } catch (err: any) {
      console.error('Failed to accept invitation:', err);
      setPendingCodeError("We couldn't accept that invitation right now. Check your connection and try again.");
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
      const msg = `Invitation declined. ${pendingCodePreview.discoveredByName} will see this update in their audit trail.`;
      setPendingCodePreview(null);
      setRedeemSuccess(msg);
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      await loadAllInvitationData();
      await onSuccess?.(msg);
    } catch (err: any) {
      console.error('Failed to decline invitation:', err);
      setPendingCodeError("We couldn't decline that invitation right now. Check your connection and try again.");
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

  const handleClaimInvitation = async (invitation: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid) return;
    setBusyInvitationId(invitation.invitationId);
    setRedeemError(null);
    try {
      await claimDiscoveredPersonFs(currentUser.uid, invitation.invitationId);
      setReceivedInvitations((current) =>
        current.filter((item) => item.invitationId !== invitation.invitationId),
      );
      const msg = `Connected! You now have ${formatPermissionLabel(invitation.permissionLevel)} access to "${invitation.branchLabel || 'Whole Family Tree'}" shared by ${invitation.discoveredByName}.`;
      setRedeemSuccess(msg);
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      await loadAllInvitationData();
      await onSuccess?.(msg);
    } catch (error: any) {
      console.error('Failed to accept received invitation:', error);
      setRedeemError("We couldn't accept that invitation right now. Check your connection and try again.");
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleAcceptAllReceivedInvitations = async () => {
    if (!currentUser?.uid || receivedInvitations.length === 0) return;
    setAcceptingAll(true);
    setRedeemError(null);
    let acceptedCount = 0;
    try {
      for (const invitation of receivedInvitations) {
        await claimDiscoveredPersonFs(currentUser.uid, invitation.invitationId);
        acceptedCount += 1;
      }
      const msg =
        acceptedCount === 1
          ? 'Connected to 1 shared branch.'
          : `Connected! You accepted all ${acceptedCount} shared branches.`;
      setRedeemSuccess(msg);
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      await loadAllInvitationData();
      await onSuccess?.(msg);
    } catch (error: any) {
      console.error('Failed to accept all received invitations:', error);
      setRedeemError(
        acceptedCount > 0
          ? `Accepted ${acceptedCount} branch(es), but one failed. Refresh and try the remaining invitation again.`
          : "We couldn't accept those invitations right now. Check your connection and try again.",
      );
      await loadAllInvitationData();
    } finally {
      setAcceptingAll(false);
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
      console.error('Failed to decline received invitation:', error);
      setRedeemError("We couldn't decline that invitation right now. Check your connection and try again.");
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
      console.error('Failed to hide from preview inviter:', err);
      setPendingCodeError("We couldn't update your privacy setting right now. Check your connection and try again.");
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
      console.error('Failed to hide from received inviter:', error);
      setRedeemError("We couldn't update your privacy setting right now. Check your connection and try again.");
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
      console.error('Failed to claim child handover:', err);
      setRedeemError("We couldn't claim that handover link right now. Check your connection and try again.");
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
      console.error('Failed to look up manual invitation code:', err);
      setRedeemError("We couldn't find that invitation code or link. Check it and try again.");
    } finally {
      setRedeeming(false);
    }
  };

  const selectedCreateMember = createRecipientKey.startsWith('member:')
    ? shareableLivingMembers.find((m) => m.personId === Number(createRecipientKey.slice('member:'.length)))
    : undefined;
  const selectedConnectedRelative = createRecipientKey.startsWith('uid:')
    ? extraConnectedRelatives.find((r) => r.uid === createRecipientKey.slice('uid:'.length))
    : undefined;
  const selectedRecipientUid = selectedCreateMember?.linkedUid || selectedConnectedRelative?.uid || '';
  const selectedRecipientIsGeoSmartAccount = Boolean(selectedRecipientUid);
  const selectedRecipientName = selectedCreateMember
    ? `${selectedCreateMember.firstName} ${selectedCreateMember.lastName}`.trim()
    : selectedConnectedRelative?.displayName || '';

  const activePermissionsByBranchId = useMemo(() => {
    const map = new Map<string, BranchPermissionLevel>();
    if (!selectedRecipientUid) return map;
    for (const perm of branchPermissions) {
      if (perm.granteeUid === selectedRecipientUid && perm.status === 'active') {
        map.set(perm.branchId, perm.permissionLevel);
      }
    }
    return map;
  }, [branchPermissions, selectedRecipientUid]);

  const pendingInviteBranchIdsForRecipient = useMemo(() => {
    const set = new Set<string>();
    if (!selectedRecipientUid) return set;
    const now = Date.now();
    for (const inv of invitations) {
      if (
        inv.status === 'pending' &&
        inv.inviteeUid === selectedRecipientUid &&
        inv.branchId &&
        new Date(inv.expiresAt).getTime() > now
      ) {
        set.add(inv.branchId);
      }
    }
    return set;
  }, [invitations, selectedRecipientUid]);

  const filteredBranchOptions = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    if (!q) return branchOptions;
    return branchOptions.filter(
      (opt) =>
        opt.branchLabel.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q)),
    );
  }, [branchOptions, branchSearch]);

  const toggleBranchSelection = (branchId: string) => {
    setCreateInviteError(null);
    setSelectedBranchIds((prev) => {
      if (branchId === 'all') {
        return prev.includes('all') ? [] : ['all'];
      }
      const withoutAll = prev.filter((id) => id !== 'all');
      if (withoutAll.includes(branchId)) {
        return withoutAll.filter((id) => id !== branchId);
      }
      return [...withoutAll, branchId];
    });
  };

  const handleCreateBranchInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    const chosenBranches = branchOptions.filter((b) => selectedBranchIds.includes(b.branchId));
    if (chosenBranches.length === 0) {
      setCreateInviteError('Select at least one branch to share.');
      return;
    }
    setCreatingInvite(true);
    setCreateInviteError(null);
    try {
      const effectiveShareMode: InvitationShareMode = selectedRecipientIsGeoSmartAccount
        ? 'account'
        : createShareMode;
      const submittedEmail = effectiveShareMode === 'email' ? createInviteeEmail.trim() : '';
      const results = await createMultipleBranchInvitationsFs(currentUser.uid, {
        branches: chosenBranches.map((b) => ({
          branchId: b.branchId,
          branchScope: b.branchScope,
          branchRootPersonId: b.branchRootPersonId,
          branchLabel: b.branchLabel,
        })),
        personId: selectedCreateMember ? selectedCreateMember.personId : undefined,
        memberHasLinkedAccount: Boolean(selectedCreateMember?.linkedUid),
        inviteeUid: selectedRecipientUid || undefined,
        personNameOverride: selectedRecipientName || undefined,
        relationshipType: selectedCreateMember ? selectedCreateMember.relationshipType : 'relative',
        inviteeEmail: submittedEmail,
        shareMode: effectiveShareMode,
        permissionLevel: createPermission,
      });
      setCreatedResults(results);
      setCreateInviteeEmail('');
      setBranchSearch('');
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      console.error('Failed to create branch invitation:', err);
      setCreateInviteError(
        err instanceof Error && !err.message.toLowerCase().includes('permission')
          ? err.message
          : "We couldn't create that invitation right now. Check your details and try again.",
      );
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
      console.error('Failed to revoke sent invitation:', err);
      setPermError("We couldn't cancel that invitation right now. Check your connection and try again.");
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
      setPermSuccess(`Permission updated to ${formatPermissionLabel(nextLevel)} and recorded in your sharing history.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      console.error('Failed to update branch permission:', err);
      setPermError("We couldn't update that branch permission right now. Check your connection and try again.");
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
      setPermSuccess(`Access revoked for ${granteeName} and recorded in your sharing history.`);
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (err: any) {
      console.error('Failed to revoke branch permission:', err);
      setPermError("We couldn't revoke access right now. Check your connection and try again.");
    } finally {
      setUpdatingPermId(null);
    }
  };

  const selectedBranchesCount = selectedBranchIds.length;
  const isWholeTreeSelected = selectedBranchIds.length === 1 && selectedBranchIds[0] === 'all';
  const submitButtonLabel = creatingInvite
    ? selectedBranchesCount > 1
      ? `Sharing ${selectedBranchesCount} branches...`
      : 'Sending...'
    : selectedRecipientIsGeoSmartAccount
      ? isWholeTreeSelected
        ? `Share Whole Family Tree with ${selectedRecipientName}`
        : selectedBranchesCount === 1
          ? `Share 1 branch with ${selectedRecipientName}`
          : `Share ${selectedBranchesCount} branches with ${selectedRecipientName}`
      : createShareMode === 'email'
        ? selectedBranchesCount > 1
          ? `Send ${selectedBranchesCount} Email Invitations`
          : 'Send Email Invitation'
        : selectedBranchesCount > 1
          ? `Create ${selectedBranchesCount} Branch Invitations`
          : 'Create Branch Invitation';

  return (
    <div className={embedded ? 'w-full' : 'fixed inset-0 z-50 bg-gs-text/50 backdrop-blur-xs flex items-center justify-center p-4'}>
      <div className={embedded
        ? 'mx-auto w-full max-w-6xl space-y-6'
        : 'max-h-[90dvh] w-full max-w-3xl overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl flex flex-col'}>
        {/* Header */}
        <div className={embedded
          ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gs-border pb-4'
          : 'flex items-center justify-between bg-gs-green px-6 py-4 text-gs-surface'}>
          <div className="flex items-center space-x-2.5">
            {!embedded && <Mail className="w-5 h-5 text-gs-on-green-body" />}
            <div>
              <h1 className={embedded ? 'text-2xl font-bold tracking-tight text-gs-text sm:text-3xl' : 'text-base font-bold'}>
                {embedded ? 'Invitations & Branch Access' : 'Family Invitations & Branch Access'}
              </h1>
              <p className={embedded ? 'mt-1 text-sm text-gs-muted' : 'text-xs text-gs-on-green-label'}>
                Share one or multiple branches directly with GeoSmart relatives, or invite others by link, SMS, or WhatsApp.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreatePanel((open) => !open);
                setCreatedResults([]);
                setCreateInviteError(null);
              }}
              className={embedded
                ? 'min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center gap-1.5 transition shadow-xs'
                : 'min-h-11 px-4 py-2 rounded-full bg-gs-surface/15 hover:bg-gs-surface/25 text-gs-surface text-xs font-semibold inline-flex items-center gap-1.5 transition'}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{showCreatePanel ? 'Hide Share Form' : 'Share Branches'}</span>
            </button>
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close invitations"
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full p-1 text-gs-on-green-label transition hover:bg-gs-surface/10 hover:text-gs-surface"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>

        {/* Content */}
        <div
          ref={contentContainerRef}
          className={embedded ? 'space-y-6' : 'flex-1 space-y-6 overflow-y-auto p-5 sm:p-6'}
        >
          {/* Top-level acceptance / action feedback banner */}
          {redeemSuccess && (
            <div
              role="status"
              className="flex items-start justify-between gap-3 rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 text-xs text-gs-success-fg"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="font-semibold leading-relaxed">{redeemSuccess}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss confirmation"
                onClick={() => setRedeemSuccess(null)}
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-full text-gs-success-fg hover:bg-gs-surface/60 transition shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Pending Link Invitation Review Card */}
          {(pendingCodePreview || pendingCodeError) && (
            <div className="rounded-2xl border-2 border-gs-green bg-gs-green-tint p-4 sm:p-5 space-y-3 shadow-xs">
              {pendingCodePreview ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-gs-green">
                        Branch Invitation Ready for Your Decision
                      </p>
                      <h2 className="mt-1 text-base font-bold text-gs-text">
                        {pendingCodePreview.discoveredByName} invited you to &ldquo;{pendingCodePreview.branchLabel || 'Whole Family Tree'}&rdquo;
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleDismissPendingNotice}
                      aria-label="Dismiss invitation preview"
                      className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-gs-muted hover:bg-gs-surface hover:text-gs-text"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="rounded-xl border border-gs-border bg-gs-surface p-3.5 text-xs space-y-1.5">
                    <p className="text-gs-muted">
                      <span className="font-semibold text-gs-text">Branch Owner:</span> {pendingCodePreview.discoveredByName}
                    </p>
                    <p className="text-gs-muted">
                      <span className="font-semibold text-gs-text">Branch Shared:</span> {pendingCodePreview.branchLabel || 'Whole Family Tree'}
                    </p>
                    <p className="text-gs-muted">
                      <span className="font-semibold text-gs-text">Permission Offered:</span>{' '}
                      <span className="font-bold text-gs-green">{formatPermissionLabel(pendingCodePreview.permissionLevel)}</span> —{' '}
                      {describePermissionLevel(pendingCodePreview.permissionLevel || 'view')}
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
                    {pendingCodePreview.inviterUid && (
                      <button
                        type="button"
                        disabled={pendingCodeBusy}
                        onClick={() => void handleHideFromPreviewInviter()}
                        className="min-h-11 px-4 py-2 rounded-full border border-gs-error-fg/25 bg-gs-error-bg hover:opacity-90 text-gs-error-fg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60 sm:mr-auto"
                      >
                        <EyeOff className="w-4 h-4" />
                        <span>Hide silently</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pendingCodeBusy}
                      onClick={handleDeclinePreviewInvite}
                      className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-gs-text text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                    >
                      <X className="w-4 h-4" />
                      <span>Decline Invitation</span>
                    </button>
                    <button
                      type="button"
                      disabled={pendingCodeBusy}
                      onClick={handleAcceptPreviewInvite}
                      className="min-h-11 px-5 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition shadow-xs disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{pendingCodeBusy ? 'Processing...' : 'Accept & Connect'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2 text-xs text-gs-error-fg">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pendingCodeError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDismissPendingNotice}
                    className="min-h-11 px-2 text-xs font-semibold text-gs-text hover:underline shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Create Branch Invitation Panel */}
          {showCreatePanel && (
            <div className="rounded-2xl border border-gs-border bg-gs-bg p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-gs-text">Share Branches with a Relative</h3>
                  <p className="text-xs text-gs-muted mt-0.5">
                    Pick a relative, select one or multiple branches, and set their permission (`View`, `Add`, or `Edit`). You remain the owner and can change or revoke access anytime.
                  </p>
                </div>
              </div>

              {createdResults.length > 0 ? (
                <div className="rounded-xl border border-gs-border bg-gs-surface p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-gs-border pb-2">
                    <div>
                      <p className="text-[11px] font-semibold uppercase text-gs-muted">
                        {createdResults[0].shareMode === 'account'
                          ? createdResults.length === 1
                            ? 'Shared Directly in GeoSmart'
                            : `${createdResults.length} Branches Shared Directly in GeoSmart`
                          : createdResults[0].shareMode === 'email'
                            ? createdResults.length === 1
                              ? 'Email Invitation Sent'
                              : `${createdResults.length} Email Invitations Sent`
                            : createdResults.length === 1
                              ? 'Invitation Created'
                              : `${createdResults.length} Invitations Created`}
                      </p>
                      <p className="text-xs font-bold text-gs-green">
                        {createdResults.map((r) => r.branchLabel).join(', ')} · Permission: {formatPermissionLabel(createdResults[0].permissionLevel)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatedResults([])}
                      className="min-h-11 px-2 text-xs font-semibold text-gs-green hover:underline shrink-0"
                    >
                      Share more
                    </button>
                  </div>

                  {createdResults[0].shareMode === 'account' ? (
                    <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 space-y-1.5 text-xs text-gs-success-fg">
                      <div className="flex items-center gap-2 font-semibold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Delivered directly to{' '}
                          <strong className="font-bold">{createdResults[0].personName}&apos;s GeoSmart account</strong>
                        </span>
                      </div>
                      <p className="text-gs-text/85 leading-relaxed">
                        {createdResults[0].personName} will see {createdResults.length === 1 ? 'this branch share' : `all ${createdResults.length} shared branches`} under Invitations inside GeoSmart — no email address, code, or link is needed.
                      </p>
                    </div>
                  ) : createdResults[0].shareMode === 'email' ? (
                    <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 space-y-1.5 text-xs text-gs-success-fg">
                      <div className="flex items-center gap-2 font-semibold">
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Sent directly to{' '}
                          <strong className="font-bold">{createdResults[0].inviteeEmail || 'their account email'}</strong>
                        </span>
                      </div>
                      <p className="text-gs-text/85 leading-relaxed">
                        They will see {createdResults.length === 1 ? 'this invitation' : `all ${createdResults.length} invitations`} inside GeoSmart when signed in with that email address — no share code or link is needed.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {createdResults.map((res, idx) => {
                        const shareText = buildInvitationShareText({
                          inviterName: res.inviterName,
                          personName: res.personName,
                          branchLabel: res.branchLabel,
                          permissionLevel: res.permissionLevel,
                          inviteUrl: res.inviteUrl,
                          inviteCode: res.inviteCode,
                        });
                        const linkKey = `created-link-${res.inviteId}`;
                        const textKey = `created-text-${res.inviteId}`;
                        return (
                          <div
                            key={res.inviteId}
                            className={idx > 0 ? 'pt-3 border-t border-gs-border space-y-2.5' : 'space-y-2.5'}
                          >
                            {createdResults.length > 1 && (
                              <p className="text-xs font-bold text-gs-text">
                                {idx + 1}. {res.branchLabel}
                              </p>
                            )}
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                readOnly
                                value={res.inviteUrl}
                                aria-label={`Generated invitation link for ${res.branchLabel}`}
                                className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border rounded-lg font-mono text-gs-text"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(linkKey, res.inviteUrl, {
                                    channel: 'link',
                                    invitationId: res.inviteId,
                                    branchId: res.branchId,
                                    branchLabel: res.branchLabel,
                                    permissionLevel: res.permissionLevel,
                                    targetName: res.personName,
                                  })
                                }
                                className="min-h-11 px-4 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                              >
                                {copiedId === linkKey ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                                <span>{copiedId === linkKey ? 'Link Copied' : 'Copy Link'}</span>
                              </button>
                            </div>

                            <div className="space-y-1.5">
                              <span className="text-[11px] font-semibold uppercase text-gs-muted block">
                                SMS or WhatsApp Share Message
                              </span>
                              <textarea
                                readOnly
                                rows={3}
                                value={shareText}
                                aria-label={`SMS and WhatsApp share message for ${res.branchLabel}`}
                                className="w-full px-3 py-2 text-xs bg-gs-field border border-gs-border rounded-lg text-gs-text resize-none"
                              />
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(textKey, shareText, {
                                      channel: 'sms',
                                      invitationId: res.inviteId,
                                      branchId: res.branchId,
                                      branchLabel: res.branchLabel,
                                      permissionLevel: res.permissionLevel,
                                      targetName: res.personName,
                                    })
                                  }
                                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text inline-flex items-center justify-center gap-1.5"
                                >
                                  {copiedId === textKey ? <Check className="w-3.5 h-3.5 text-gs-success-fg" /> : <Copy className="w-3.5 h-3.5" />}
                                  <span>{copiedId === textKey ? 'Copied Text' : 'Copy Share Text'}</span>
                                </button>
                                <a
                                  href={buildWhatsAppShareHref(shareText)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => {
                                    if (currentUser?.uid) {
                                      void recordBranchShareChannelFs(currentUser.uid, {
                                        channel: 'whatsapp',
                                        invitationId: res.inviteId,
                                        branchId: res.branchId,
                                        branchLabel: res.branchLabel,
                                        permissionLevel: res.permissionLevel,
                                        targetName: res.personName,
                                      }).then(() => loadAllInvitationData());
                                    }
                                  }}
                                  className="min-h-11 px-3 rounded-full border border-gs-green bg-gs-green-tint hover:opacity-90 text-gs-green text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Share via WhatsApp</span>
                                </a>
                                <a
                                  href={buildSmsShareHref(shareText)}
                                  onClick={() => {
                                    if (currentUser?.uid) {
                                      void recordBranchShareChannelFs(currentUser.uid, {
                                        channel: 'sms',
                                        invitationId: res.inviteId,
                                        branchId: res.branchId,
                                        branchLabel: res.branchLabel,
                                        permissionLevel: res.permissionLevel,
                                        targetName: res.personName,
                                      }).then(() => loadAllInvitationData());
                                    }
                                  }}
                                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text inline-flex items-center justify-center gap-1.5"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Share via SMS</span>
                                </a>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleCreateBranchInvite} className="space-y-4">
                  {/* Step 1: Recipient picker */}
                  <div>
                    <label htmlFor="share-recipient-select" className="block text-xs font-semibold text-gs-text mb-1">
                      Who are you sharing with?
                    </label>
                    <select
                      id="share-recipient-select"
                      value={createRecipientKey}
                      onChange={(e) => {
                        setCreateRecipientKey(e.target.value);
                        setCreateInviteError(null);
                      }}
                      className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    >
                      <option value="general">General branch invitation (any relative)</option>
                      {(linkedTreeMembers.length > 0 || extraConnectedRelatives.length > 0) && (
                        <optgroup label="Already on GeoSmart (no email needed)">
                          {linkedTreeMembers.map((m) => (
                            <option key={`member:${m.personId}`} value={`member:${m.personId}`}>
                              {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)}) · GeoSmart account
                            </option>
                          ))}
                          {extraConnectedRelatives.map((rel) => (
                            <option key={`uid:${rel.uid}`} value={`uid:${rel.uid}`}>
                              {rel.displayName} · GeoSmart account ({rel.source === 'shared_with_me' ? 'shared with you' : 'connected'})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {unclaimedTreeMembers.length > 0 && (
                        <optgroup label="Relatives not yet on GeoSmart">
                          {unclaimedTreeMembers.map((m) => (
                            <option key={`member:${m.personId}`} value={`member:${m.personId}`}>
                              {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {/* Step 2: Multi-branch checklist */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-gs-text">
                        Choose Branches to Share{' '}
                        <span className="font-normal text-gs-muted">
                          ({selectedBranchesCount === 0
                            ? 'none selected'
                            : isWholeTreeSelected
                              ? 'Whole Family Tree'
                              : `${selectedBranchesCount} selected`})
                        </span>
                      </span>
                      {!isWholeTreeSelected && (
                        <button
                          type="button"
                          onClick={() => setSelectedBranchIds(['all'])}
                          className="text-xs font-semibold text-gs-green hover:underline"
                        >
                          Select Whole Family Tree
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-gs-muted">
                      Pick Whole Family Tree, or check several specific branches to share them all in one go.
                    </p>

                    {branchOptions.length > 6 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={branchSearch}
                          onChange={(e) => setBranchSearch(e.target.value)}
                          placeholder="Filter branches by name..."
                          aria-label="Filter branches"
                          className="w-full min-h-11 pl-8 pr-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                        />
                      </div>
                    )}

                    <div className="max-h-60 overflow-y-auto rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                      {filteredBranchOptions.length === 0 ? (
                        <p className="p-3 text-xs text-gs-muted">No branches match &ldquo;{branchSearch}&rdquo;.</p>
                      ) : (
                        filteredBranchOptions.map((option) => {
                          const isChecked = selectedBranchIds.includes(option.branchId);
                          const existingPerm = activePermissionsByBranchId.get(option.branchId);
                          const hasPending = pendingInviteBranchIdsForRecipient.has(option.branchId);
                          return (
                            <label
                              key={option.branchId}
                              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-11 cursor-pointer transition ${
                                isChecked ? 'bg-gs-green-tint/70' : 'hover:bg-gs-bg/70'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleBranchSelection(option.branchId)}
                                  className="h-4 w-4 rounded border-gs-border text-gs-green accent-gs-green shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-gs-text truncate">
                                    {option.branchLabel}
                                  </p>
                                  <p className="text-[11px] text-gs-muted truncate">
                                    {option.memberCount ?? 0} {(option.memberCount ?? 0) === 1 ? 'person' : 'people'}
                                    {option.branchId === 'all' ? ' · Includes every branch' : ''}
                                  </p>
                                </div>
                              </div>
                              {existingPerm ? (
                                <span className="text-[11px] font-medium text-gs-success-fg shrink-0">
                                  Already shared · {formatPermissionLabel(existingPerm)}
                                </span>
                              ) : hasPending ? (
                                <span className="text-[11px] font-medium text-gs-warning-fg shrink-0">
                                  Pending invite
                                </span>
                              ) : null}
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Step 3: Permission Level */}
                  <div>
                    <span className="block text-xs font-semibold text-gs-text mb-1">
                      Permission Level
                    </span>
                    <div className="grid grid-cols-3 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                      {(['view', 'add', 'edit'] as BranchPermissionLevel[]).map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={createPermission === level}
                          onClick={() => setCreatePermission(level)}
                          className={`min-h-11 rounded-[18px] px-1.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                            createPermission === level
                              ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                              : 'text-gs-muted hover:text-gs-text'
                          }`}
                        >
                          {formatPermissionLabel(level)}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-[11px] text-gs-muted">
                      {describePermissionLevel(createPermission)}
                    </p>
                  </div>

                  {/* Step 4: Delivery */}
                  {selectedRecipientIsGeoSmartAccount ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3 text-xs text-gs-success-fg">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          Direct in-app share to {selectedRecipientName}&apos;s GeoSmart account
                        </p>
                        <p className="text-gs-text/80 mt-0.5">
                          No email address, invite link, or code is needed. They will receive this directly under Invitations.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="block text-xs font-semibold text-gs-text mb-1">
                          Delivery Method
                        </span>
                        <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                          <button
                            type="button"
                            aria-pressed={createShareMode === 'link'}
                            onClick={() => setCreateShareMode('link')}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              createShareMode === 'link'
                                ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                                : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Link / SMS / WhatsApp
                          </button>
                          <button
                            type="button"
                            aria-pressed={createShareMode === 'email'}
                            onClick={() => setCreateShareMode('email')}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              createShareMode === 'email'
                                ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                                : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Email only
                          </button>
                        </div>
                      </div>

                      {createShareMode === 'email' && (
                        <div className="space-y-1.5">
                          <label className="block text-xs font-semibold text-gs-text">
                            Account Email
                          </label>
                          <input
                            type="email"
                            required
                            maxLength={254}
                            value={createInviteeEmail}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCreateInviteeEmail(e.target.value)}
                            placeholder="Enter their verified email"
                            className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                          />
                          <p className="text-[11px] text-gs-muted">
                            Email-only invitations appear directly in their GeoSmart account — no share code or link is generated.
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {createInviteError && (
                    <div role="alert" className="flex items-start gap-2 rounded-lg border border-gs-error-fg/25 bg-gs-error-bg p-2.5 text-xs text-gs-error-fg">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{createInviteError}</span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={creatingInvite || selectedBranchesCount === 0}
                    className="w-full min-h-11 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold transition disabled:opacity-60"
                  >
                    {submitButtonLabel}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Invitations addressed to the signed-in user (direct GeoSmart account or verified email) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gs-border pb-2">
              <div>
                <h4 className="text-xs font-bold text-gs-text uppercase tracking-wider">Invitations sent to you</h4>
                <p className="mt-1 text-xs text-gs-muted">Review each branch and permission offered, then choose to accept or decline.</p>
              </div>
              {receivedInvitations.length >= 2 && (
                <button
                  type="button"
                  disabled={acceptingAll || busyInvitationId !== null}
                  onClick={() => void handleAcceptAllReceivedInvitations()}
                  className="min-h-11 rounded-full bg-gs-green px-4 text-xs font-semibold text-gs-surface hover:opacity-95 disabled:opacity-60 shrink-0"
                >
                  {acceptingAll ? 'Connecting all…' : `Accept all (${receivedInvitations.length})`}
                </button>
              )}
            </div>
            {discoveryError ? (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-gs-warning-fg/25 bg-gs-warning-bg p-3 text-xs text-gs-warning-fg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{discoveryError}</span>
              </div>
            ) : receivedInvitations.length === 0 ? (
              <p className="rounded-lg border border-gs-border bg-gs-bg p-3 text-xs text-gs-muted">No pending invitations right now.</p>
            ) : receivedInvitations.map((invitation) => (
              <div key={invitation.invitationId} className="flex flex-col gap-3 rounded-xl border border-gs-border bg-gs-green-tint/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-gs-text">{invitation.personName}</p>
                  <p className="text-xs text-gs-muted">
                    Invited by <span className="font-semibold text-gs-text">{invitation.discoveredByName}</span> · {getRelationshipLabel(invitation.suggestedRelationship, invitation.suggestedGender)}
                  </p>
                  <p className="text-xs font-medium text-gs-green">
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
                      className="min-h-11 inline-flex items-center gap-1 rounded-full border border-gs-error-fg/25 bg-gs-error-bg px-3.5 text-xs font-semibold text-gs-error-fg hover:opacity-90 disabled:opacity-60"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Hide silently</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeclineReceivedInvitation(invitation)}
                    disabled={busyInvitationId !== null}
                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 text-xs font-semibold text-gs-text hover:bg-gs-bg disabled:opacity-60"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClaimInvitation(invitation)}
                    disabled={busyInvitationId !== null}
                    className="min-h-11 rounded-full bg-gs-green px-4 text-xs font-semibold text-gs-surface hover:opacity-95 disabled:opacity-60"
                  >
                    {busyInvitationId === invitation.invitationId ? 'Connecting…' : 'Accept & connect'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* 18+ Childhood Record Handovers Ready to Claim */}
          {(incomingHandovers.length > 0 || handoverPreview) && (
            <div className="space-y-3 rounded-2xl border border-gs-success-fg/25 bg-gs-success-bg p-4">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-gs-success-fg shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gs-success-fg">
                    18+ Childhood Record Handover Ready
                  </h4>
                  <p className="text-xs text-gs-success-fg/90 mt-0.5">
                    Claim ownership of the childhood profile managed for you. You will immediately review every field and viewer choice before keeping or deleting it.
                  </p>
                </div>
              </div>
              {handoverPreview && (
                <div className="rounded-xl border border-gs-border bg-gs-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-gs-text">
                      Childhood profile for {handoverPreview.childFirstName}
                    </p>
                    <p className="text-xs text-gs-muted">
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
                    className="min-h-11 rounded-full bg-gs-green hover:opacity-95 px-4 text-xs font-semibold text-gs-surface whitespace-nowrap disabled:opacity-60"
                  >
                    {busyHandoverId ? 'Claiming…' : 'Claim & review everything'}
                  </button>
                </div>
              )}
              {incomingHandovers.map((h) => (
                <div
                  key={h.id}
                  className="rounded-xl border border-gs-border bg-gs-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-bold text-gs-text">
                      Childhood profile for {h.childFirstName}
                    </p>
                    <p className="text-xs text-gs-muted">
                      Prepared by {h.guardianName}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyHandoverId !== null}
                    onClick={() => void handleClaimChildHandover({ handoverId: h.id })}
                    className="min-h-11 rounded-full bg-gs-green hover:opacity-95 px-4 text-xs font-semibold text-gs-surface whitespace-nowrap disabled:opacity-60"
                  >
                    {busyHandoverId === h.id ? 'Claiming…' : 'Claim & review everything'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Enter Invitation Code or Paste Link */}
          <div className="p-4 rounded-xl bg-gs-green-tint border border-gs-border space-y-3 shadow-2xs">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-lg bg-gs-green text-gs-surface flex items-center justify-center flex-shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-gs-text">
                  Have an invitation link or code from a relative?
                </h4>
                <p className="text-[11px] text-gs-muted">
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
                className="flex-1 min-h-11 px-3.5 py-2 text-sm font-mono bg-gs-surface border border-gs-border text-gs-text rounded-lg focus:ring-2 focus:ring-gs-green focus:outline-none placeholder:font-sans placeholder:tracking-normal"
              />
              <button
                type="submit"
                disabled={redeeming || !manualCode.trim()}
                className="min-h-11 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center space-x-1.5 transition disabled:opacity-50 whitespace-nowrap shadow-xs"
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
              <div role="alert" className="text-xs text-gs-error-fg flex items-center space-x-1.5 pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{redeemError}</span>
              </div>
            )}

            {redeemSuccess && (
              <div role="status" className="text-xs text-gs-success-fg font-semibold flex items-center space-x-1.5 pt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                <span>{redeemSuccess}</span>
              </div>
            )}
          </div>

          {/* Branch Access & Single-Owner Permissions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-gs-border pb-2">
              <div>
                <h4 className="text-xs font-bold text-gs-text uppercase tracking-wider flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-gs-green" />
                  <span>Branch Access &amp; Permissions ({branchPermissions.length})</span>
                </h4>
                <p className="text-xs text-gs-muted mt-0.5">
                  Single owner: <span className="font-semibold text-gs-text">You</span>. Change a relative&apos;s access between View, Add, or Edit, or revoke it anytime.
                </p>
              </div>
            </div>

            {permError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-gs-error-fg/25 bg-gs-error-bg p-2.5 text-xs text-gs-error-fg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{permError}</span>
              </div>
            )}
            {permSuccess && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-gs-success-fg/25 bg-gs-success-bg p-2.5 text-xs font-semibold text-gs-success-fg">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{permSuccess}</span>
              </div>
            )}

            {branchPermissions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                No relatives have accepted access to your branches yet. When a relative accepts an invitation, you can adjust or revoke their permission here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {branchPermissions.map((perm) => (
                  <div
                    key={perm.id}
                    className="p-3.5 rounded-xl border border-gs-border bg-gs-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-bold text-gs-text truncate">{perm.granteeName}</p>
                      <p className="text-xs text-gs-muted">
                        Branch: <span className="font-semibold text-gs-text">{perm.branchLabel}</span> · Owner: You
                      </p>
                      <p className="text-[11px] text-gs-muted">
                        Status:{' '}
                        <span className={perm.status === 'active' ? 'font-semibold text-gs-success-fg' : 'font-semibold text-gs-error-fg'}>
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
                        className="min-h-11 rounded-lg border border-gs-border bg-gs-field px-3 text-xs font-semibold text-gs-text disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-gs-green"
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
                          className="min-h-11 px-4 rounded-full border border-gs-error-fg/25 bg-gs-error-bg hover:opacity-90 text-xs font-semibold text-gs-error-fg inline-flex items-center gap-1 disabled:opacity-60"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={updatingPermId === perm.id}
                          onClick={() => void handleChangePermission(perm.id, perm.permissionLevel)}
                          className="min-h-11 px-4 rounded-full border border-gs-success-fg/30 bg-gs-success-bg hover:opacity-90 text-xs font-semibold text-gs-success-fg disabled:opacity-60"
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
            <div className="flex items-center justify-between border-b border-gs-border pb-2">
              <div>
                <h4 className="text-xs font-bold text-gs-text uppercase tracking-wider">
                  Invitations You Sent ({invitations.length})
                </h4>
                <p className="text-xs text-gs-muted">
                  Track invitation status (`Pending`, `Accepted`, `Declined`, or `Revoked`) and revoke pending invites anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAllInvitationData()}
                title="Refresh invitations"
                className="min-h-11 min-w-11 inline-flex items-center justify-center p-1.5 text-gs-muted hover:text-gs-text rounded-full hover:bg-gs-field transition"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {loading ? (
              <div className="py-8 text-center text-gs-muted text-xs">Loading invitation records...</div>
            ) : invitations.length === 0 ? (
              <div className="py-8 text-center space-y-2 bg-gs-bg rounded-xl border border-dashed border-gs-border">
                <Mail className="w-7 h-7 text-gs-muted mx-auto" />
                <p className="text-xs font-semibold text-gs-text">No invitations sent yet</p>
                <p className="text-[11px] text-gs-muted max-w-sm mx-auto">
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
                      className="p-3.5 rounded-xl border border-gs-border bg-gs-surface shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h4 className="text-sm font-bold text-gs-text">{inv.personName}</h4>
                          {inv.personId > 0 && (
                            <span className="text-xs font-medium text-gs-muted capitalize">
                              · {getRelationshipLabel(inv.relationshipType, inv.gender)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gs-muted">
                          Branch: <span className="font-semibold text-gs-text">{inv.branchLabel || 'Whole Family Tree'}</span> ·{' '}
                          Permission: <span className="font-semibold text-gs-green">{formatPermissionLabel(inv.permissionLevel)}</span> ·{' '}
                          <span>
                            {inv.shareMode === 'account'
                              ? 'Direct to GeoSmart account'
                              : inv.shareMode === 'link'
                                ? 'Share link / SMS / WhatsApp'
                                : `Email: ${inv.inviteeEmail}`}
                          </span>
                        </p>
                        <div className="flex items-center space-x-3 text-[11px] text-gs-muted pt-0.5">
                          <span>Created: {new Date(inv.createdAt).toLocaleDateString()}</span>
                          <span>·</span>
                          <span>Expires: {new Date(inv.expiresAt).toLocaleDateString()}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3">
                        <div className="text-xs">
                          {inv.status === 'accepted' ? (
                            <span className="text-gs-success-fg font-semibold inline-flex items-center space-x-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Accepted</span>
                            </span>
                          ) : inv.status === 'declined' ? (
                            <span className="text-gs-warning-fg font-semibold">Declined</span>
                          ) : inv.status === 'revoked' ? (
                            <span className="text-gs-muted font-medium">Revoked</span>
                          ) : isExpired ? (
                            <span className="text-gs-error-fg font-medium">Expired</span>
                          ) : (
                            <span className="text-gs-warning-fg font-semibold inline-flex items-center space-x-1">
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
                            className="min-h-11 px-4 rounded-full border border-gs-error-fg/25 bg-gs-error-bg hover:opacity-90 text-xs font-semibold text-gs-error-fg disabled:opacity-60"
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
            <div className="border-b border-gs-border pb-2">
              <h4 className="text-xs font-bold text-gs-text uppercase tracking-wider flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-gs-green" />
                <span>Branch Sharing &amp; Permission Audit Trail ({auditLogs.length})</span>
              </h4>
              <p className="text-xs text-gs-muted mt-0.5">
                Immutable owner record of every invitation created, shared, accepted, declined, permission change, and revocation.
              </p>
            </div>

            {auditLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                No branch sharing events recorded yet.
              </p>
            ) : (
              <div className="rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border max-h-72 overflow-y-auto">
                {auditLogs.map((entry) => (
                  <div key={entry.id} className="p-3.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-gs-green">
                        {formatAuditActionLabel(entry.action)}
                      </span>
                      <time className="text-[11px] text-gs-muted" dateTime={entry.createdAt}>
                        {new Date(entry.createdAt).toLocaleString()}
                      </time>
                    </div>
                    <p className="text-gs-text">{entry.summary}</p>
                    <p className="text-[11px] text-gs-muted">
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
          <div className="flex justify-end border-t border-gs-border bg-gs-bg px-6 py-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-5 py-1.5 text-xs font-medium text-gs-text transition hover:bg-gs-field"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
