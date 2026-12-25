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
  ArrowLeft,
  ArrowRight,
  Link2,
  MessageSquare,
  UserPlus,
  EyeOff,
  ShieldCheck,
  Search,
  ChevronDown,
} from 'lucide-react';
import type {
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
  getConnectedRelativesForSharingFs,
  getKinshipDiscoverySuggestionsFs,
  getOwnerBranchPermissionsFs,
  getSentFamilyInvitationsFs,
  getUserFamilyFs,
  listIncomingChildHandoversFs,
  lookupChildHandoverByCodeFs,
  lookupInvitationByCodeFs,
  recordBranchShareChannelFs,
  revokeFamilyInvitationFs,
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

type InvitationsTab = 'received' | 'share' | 'sent';
type ShareStep = 1 | 2 | 3 | 4;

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
  const [activeTab, setActiveTab] = useState<InvitationsTab>('received');
  const [invitations, setInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [receivedInvitations, setReceivedInvitations] = useState<KinshipDiscoveryMatch[]>([]);
  const [branchPermissions, setBranchPermissions] = useState<BranchPermissionRecord[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>(existingMembers || []);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Pending link/code preview states
  const [pendingCodePreview, setPendingCodePreview] = useState<KinshipDiscoveryMatch | null>(null);
  const [pendingCodeError, setPendingCodeError] = useState<string | null>(null);
  const [pendingCodeBusy, setPendingCodeBusy] = useState(false);

  // Enter Invitation Code / Link states
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [busyInvitationId, setBusyInvitationId] = useState<number | null>(null);
  const [acceptingAll, setAcceptingAll] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  // Share branch wizard states
  const [shareStep, setShareStep] = useState<ShareStep>(1);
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
      const [sent, discovery, perms, membersList, handovers, connected] = await Promise.all([
        getSentFamilyInvitationsFs(currentUser.uid),
        getKinshipDiscoverySuggestionsFs(currentUser.uid),
        getOwnerBranchPermissionsFs(currentUser.uid).catch(() => [] as BranchPermissionRecord[]),
        existingMembers ? Promise.resolve(existingMembers) : getUserFamilyFs(currentUser.uid).catch(() => [] as FamilyMemberWithPerson[]),
        listIncomingChildHandoversFs(currentUser.uid).catch(() => [] as ChildHandoverSummary[]),
        getConnectedRelativesForSharingFs(currentUser.uid).catch(() => [] as ConnectedRelativeOption[]),
      ]);
      setIncomingHandovers(handovers);
      setInvitations(sent);
      setBranchPermissions(perms);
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
          setActiveTab('received');
        } catch (err: any) {
          console.error('Failed to look up invitation code:', err);
          setPendingCodePreview(null);
          setPendingCodeError('This invitation link is no longer valid. Ask your relative to send a new link.');
          setActiveTab('received');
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
          setActiveTab('received');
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
      setActionBanner(null);
      setRedeemError(null);
      setCreateInviteError(null);
      setCreatedResults([]);
      setCodeDrawerOpen(false);
      setShareStep(1);
      setActiveTab('received');
    }
  }, [isOpen, currentUser?.uid]);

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

  const { pendingSentInvites, pastSentInvites } = useMemo(() => {
    const now = Date.now();
    const pending: FamilyInvitationRecord[] = [];
    const past: FamilyInvitationRecord[] = [];
    for (const inv of invitations) {
      const isExpired =
        inv.status === 'expired' ||
        (inv.status === 'pending' && new Date(inv.expiresAt).getTime() <= now);
      if (inv.status === 'pending' && !isExpired) {
        pending.push(inv);
      } else {
        past.push(inv);
      }
    }
    return { pendingSentInvites: pending, pastSentInvites: past };
  }, [invitations]);

  if (!isOpen) return null;

  const incomingCount =
    receivedInvitations.length +
    incomingHandovers.length +
    (pendingCodePreview ? 1 : 0) +
    (handoverPreview ? 1 : 0);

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
    setActionBanner(null);
    try {
      await acceptFamilyInvitationByCodeFs(currentUser.uid, pendingCodePreview.inviteCode);
      clearPendingInviteCode();
      cleanInviteQueryParam();
      const msg = `Connected! You now have ${formatPermissionLabel(pendingCodePreview.permissionLevel)} access to "${pendingCodePreview.branchLabel || 'Whole Family Tree'}" shared by ${pendingCodePreview.discoveredByName}.`;
      setActionBanner({ kind: 'success', text: msg });
      setPendingCodePreview(null);
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      void Promise.all([loadAllInvitationData(), onSuccess?.(msg)]);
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
      const msg = `Invitation from ${pendingCodePreview.discoveredByName} declined.`;
      setPendingCodePreview(null);
      setActionBanner({ kind: 'success', text: msg });
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      void Promise.all([loadAllInvitationData(), onSuccess?.(msg)]);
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
      setActionBanner({ kind: 'success', text: msg });
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      void Promise.all([loadAllInvitationData(), onSuccess?.(msg)]);
    } catch (error: any) {
      console.error('Failed to accept received invitation:', error);
      setActionBanner({
        kind: 'error',
        text: "We couldn't accept that invitation right now. Check your connection and try again.",
      });
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleAcceptAllReceivedInvitations = async () => {
    if (!currentUser?.uid || receivedInvitations.length === 0) return;
    setAcceptingAll(true);
    setActionBanner(null);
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
      setActionBanner({ kind: 'success', text: msg });
      contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      await loadAllInvitationData();
      await onSuccess?.(msg);
    } catch (error: any) {
      console.error('Failed to accept all received invitations:', error);
      setActionBanner({
        kind: 'error',
        text:
          acceptedCount > 0
            ? `Accepted ${acceptedCount} branch(es), but one failed. Refresh and try the remaining invitation again.`
            : "We couldn't accept those invitations right now. Check your connection and try again.",
      });
      await loadAllInvitationData();
    } finally {
      setAcceptingAll(false);
    }
  };

  const handleDeclineReceivedInvitation = async (invitation: KinshipDiscoveryMatch) => {
    if (!currentUser?.uid) return;
    setBusyInvitationId(invitation.invitationId);
    setActionBanner(null);
    try {
      await declineFamilyInvitationFs(currentUser.uid, {
        inviteId: invitation.inviteId,
        invitationNumericId: invitation.invitationId,
      });
      setReceivedInvitations((current) => current.filter((item) => item.invitationId !== invitation.invitationId));
      setActionBanner({ kind: 'success', text: `Declined invitation from ${invitation.discoveredByName}.` });
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (error: any) {
      console.error('Failed to decline received invitation:', error);
      setActionBanner({
        kind: 'error',
        text: "We couldn't decline that invitation right now. Check your connection and try again.",
      });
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
      setActionBanner({
        kind: 'success',
        text: `Silently hid from ${pendingCodePreview.discoveredByName}. They were not notified.`,
      });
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
    setActionBanner(null);
    try {
      await blockRelativeFs(currentUser.uid, {
        blockedUid: invitation.inviterUid,
        blockedName: invitation.discoveredByName,
        reason: 'Silently hidden from incoming invitation',
      });
      setReceivedInvitations((current) =>
        current.filter((item) => item.inviterUid !== invitation.inviterUid),
      );
      setActionBanner({
        kind: 'success',
        text: `Silently hid from ${invitation.discoveredByName}. They were not notified.`,
      });
      await loadAllInvitationData();
      await onSuccess?.();
    } catch (error: any) {
      console.error('Failed to hide from received inviter:', error);
      setActionBanner({
        kind: 'error',
        text: "We couldn't update your privacy setting right now. Check your connection and try again.",
      });
    } finally {
      setBusyInvitationId(null);
    }
  };

  const handleClaimChildHandover = async (opts: { handoverId?: string; handoverCode?: string }) => {
    if (!currentUser?.uid) return;
    const key = opts.handoverId || opts.handoverCode || 'code';
    setBusyHandoverId(key);
    setActionBanner(null);
    try {
      const claimed = await claimChildHandoverFs(currentUser.uid, opts);
      clearPendingHandoverCode();
      cleanInviteQueryParam();
      setHandoverPreview(null);
      setIncomingHandovers((prev) => prev.filter((h) => h.id !== opts.handoverId));
      setActionBanner({ kind: 'success', text: 'Childhood profile claimed. Complete your privacy review now.' });
      await loadAllInvitationData();
      await onSuccess?.();
      onHandoverClaimed?.(claimed);
    } catch (err: any) {
      console.error('Failed to claim child handover:', err);
      setActionBanner({
        kind: 'error',
        text: "We couldn't claim that handover link right now. Check your connection and try again.",
      });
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
    setActionBanner(null);

    try {
      if (handoverParam) {
        const hPreview = await lookupChildHandoverByCodeFs(currentUser.uid, handoverParam);
        setHandoverPreview(hPreview);
        setPendingCodePreview(null);
        setManualCode('');
        setCodeDrawerOpen(false);
      } else {
        try {
          const preview = await lookupInvitationByCodeFs(currentUser.uid, cleanCode);
          setPendingCodePreview(preview);
          setHandoverPreview(null);
          setPendingCodeError(null);
          setManualCode('');
          setCodeDrawerOpen(false);
        } catch (inviteErr: any) {
          try {
            const hPreview = await lookupChildHandoverByCodeFs(currentUser.uid, cleanCode);
            setHandoverPreview(hPreview);
            setPendingCodePreview(null);
            setPendingCodeError(null);
            setManualCode('');
            setCodeDrawerOpen(false);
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

  const totalShareSteps: 3 | 4 = selectedRecipientIsGeoSmartAccount ? 3 : 4;

  const handleAdvanceShareStep = () => {
    setCreateInviteError(null);
    if (shareStep === 2 && selectedBranchIds.length === 0) {
      setCreateInviteError('Select at least one branch to share.');
      return;
    }
    setShareStep((prev) => (prev < totalShareSteps ? ((prev + 1) as ShareStep) : prev));
    contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePreviousShareStep = () => {
    setCreateInviteError(null);
    setShareStep((prev) => (prev > 1 ? ((prev - 1) as ShareStep) : 1));
    contentContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateBranchInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (shareStep < totalShareSteps) {
      handleAdvanceShareStep();
      return;
    }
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
      void Promise.all([loadAllInvitationData(), onSuccess?.()]);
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
    setActionBanner(null);
    try {
      await revokeFamilyInvitationFs(currentUser.uid, inviteId);
      setInvitations((current) =>
        current.map((item) => (item.inviteId === inviteId ? { ...item, status: 'revoked' } : item)),
      );
      setActionBanner({ kind: 'success', text: 'Pending invitation cancelled.' });
      void Promise.all([loadAllInvitationData(), onSuccess?.()]);
    } catch (err: any) {
      console.error('Failed to revoke sent invitation:', err);
      setActionBanner({
        kind: 'error',
        text: "We couldn't cancel that invitation right now. Check your connection and try again.",
      });
    } finally {
      setRevokingInviteId(null);
    }
  };

  const selectedBranchesCount = selectedBranchIds.length;
  const isWholeTreeSelected = selectedBranchIds.length === 1 && selectedBranchIds[0] === 'all';
  const submitButtonLabel = creatingInvite
    ? selectedBranchesCount > 1
      ? `Sharing ${selectedBranchesCount} branches…`
      : 'Sending…'
    : selectedRecipientIsGeoSmartAccount
      ? isWholeTreeSelected
        ? `Share whole tree with ${selectedRecipientName}`
        : selectedBranchesCount === 1
          ? `Share 1 branch with ${selectedRecipientName}`
          : `Share ${selectedBranchesCount} branches with ${selectedRecipientName}`
      : createShareMode === 'email'
        ? selectedBranchesCount > 1
          ? `Send ${selectedBranchesCount} email invitations`
          : 'Send email invitation'
        : selectedBranchesCount > 1
          ? `Create ${selectedBranchesCount} invite links`
          : 'Create invite link';

  const renderSentRow = (inv: FamilyInvitationRecord, isPending: boolean) => {
    const isExpired =
      inv.status === 'expired' ||
      (inv.status === 'pending' && new Date(inv.expiresAt).getTime() <= Date.now());
    const deliveryText =
      inv.shareMode === 'account'
        ? 'GeoSmart account'
        : inv.shareMode === 'link'
          ? 'Link / SMS / WhatsApp'
          : inv.inviteeEmail || 'Email';
    const statusLabel =
      inv.status === 'accepted'
        ? 'Accepted'
        : inv.status === 'declined'
          ? 'Declined'
          : inv.status === 'revoked'
            ? 'Cancelled'
            : isExpired
              ? 'Expired'
              : 'Pending';
    const statusColor =
      inv.status === 'accepted'
        ? 'text-gs-success-fg'
        : inv.status === 'pending' && !isExpired
          ? 'text-gs-warning-fg'
          : isExpired
            ? 'text-gs-error-fg'
            : 'text-gs-muted';

    return (
      <div
        key={inv.id}
        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h4 className="text-[14px] font-bold text-gs-text truncate">{inv.personName}</h4>
            {inv.personId > 0 && (
              <span className="text-[12px] text-gs-muted capitalize">
                {getRelationshipLabel(inv.relationshipType, inv.gender)}
              </span>
            )}
          </div>
          <p className="text-[13px] text-gs-muted">
            <span className="font-semibold text-gs-text">{inv.branchLabel || 'Whole Family Tree'}</span>
            <span aria-hidden="true"> · </span>
            <span>{formatPermissionLabel(inv.permissionLevel)}</span>
            <span aria-hidden="true"> · </span>
            <span>{deliveryText}</span>
          </p>
          <p className="text-[12px] text-gs-muted tabular-nums">
            <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>Sent {new Date(inv.createdAt).toLocaleDateString()}</span>
            {isPending && (
              <>
                <span aria-hidden="true"> · </span>
                <span>Expires {new Date(inv.expiresAt).toLocaleDateString()}</span>
              </>
            )}
          </p>
        </div>

        {isPending && inv.inviteId && (
          <button
            type="button"
            disabled={revokingInviteId === inv.inviteId}
            onClick={() => void handleRevokeSentInvite(inv.inviteId)}
            className="min-h-11 shrink-0 self-start rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-error-fg transition hover:bg-gs-error-bg disabled:opacity-60 sm:self-center"
          >
            {revokingInviteId === inv.inviteId ? 'Cancelling…' : 'Cancel'}
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      className={
        embedded
          ? 'w-full'
          : 'fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4'
      }
      onClick={(e) => {
        if (!embedded && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role={embedded ? undefined : 'dialog'}
        aria-modal={embedded ? undefined : true}
        aria-labelledby="family-invitations-title"
        className={
          embedded
            ? 'mx-auto w-full max-w-2xl space-y-4'
            : 'flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-gs-border bg-gs-surface shadow-xl sm:rounded-2xl'
        }
      >
        {/* Clean Header */}
        <div
          className={
            embedded
              ? 'space-y-3 border-b border-gs-border pb-4'
              : 'shrink-0 border-b border-gs-border bg-gs-surface px-5 pt-4 pb-3.5 space-y-3 sm:px-6'
          }
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1
                id="family-invitations-title"
                className={embedded ? 'text-[22px] font-bold tracking-tight text-gs-text' : 'text-[18px] font-bold tracking-tight text-gs-text'}
              >
                Invitations
              </h1>
              <p className="mt-0.5 text-[13px] text-gs-muted">
                Accept shared branches or invite relatives to yours.
              </p>
            </div>
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close invitations"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text focus-visible:outline-2 focus-visible:outline-gs-green"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* 3-Tab Segmented Switcher */}
          <div
            role="tablist"
            aria-label="Invitation sections"
            className="grid grid-cols-3 gap-1 rounded-[22px] bg-gs-field p-1"
          >
            {(
              [
                {
                  id: 'received',
                  label: incomingCount > 0 ? `Received (${incomingCount})` : 'Received',
                },
                { id: 'share', label: 'Share' },
                {
                  id: 'sent',
                  label: pendingSentInvites.length > 0 ? `Sent (${pendingSentInvites.length})` : 'Sent',
                },
              ] as Array<{ id: InvitationsTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setActionBanner(null);
                    if (tab.id !== 'share') {
                      setShareStep(1);
                    }
                  }}
                  className={`min-h-10 rounded-[18px] px-2 text-[13px] whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-gs-green ${
                    active
                      ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                      : 'font-medium text-gs-muted hover:text-gs-text'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div
          ref={contentContainerRef}
          className={embedded ? 'space-y-4' : 'min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4 sm:px-6 sm:py-5'}
        >
          {/* Feedback Banner */}
          {actionBanner && (
            <div
              role={actionBanner.kind === 'error' ? 'alert' : 'status'}
              className={`flex items-start justify-between gap-3 rounded-xl px-3.5 py-3 text-[13px] ${
                actionBanner.kind === 'success'
                  ? 'border border-gs-success-fg/25 bg-gs-success-bg text-gs-success-fg'
                  : 'border border-gs-error-fg/25 bg-gs-error-bg text-gs-error-fg'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {actionBanner.kind === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="font-semibold leading-snug">{actionBanner.text}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss message"
                onClick={() => setActionBanner(null)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* ==================== RECEIVED TAB ==================== */}
          {activeTab === 'received' && (
            <div className="space-y-4">
              {/* Pending Link Invitation Review Card */}
              {(pendingCodePreview || pendingCodeError) && (
                <div className="rounded-2xl border-2 border-gs-green bg-gs-green-tint p-4 space-y-3">
                  {pendingCodePreview ? (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-gs-green">
                            Invitation ready to review
                          </p>
                          <h2 className="mt-0.5 text-[16px] font-bold text-gs-text">
                            {pendingCodePreview.discoveredByName} invited you to &ldquo;{pendingCodePreview.branchLabel || 'Whole Family Tree'}&rdquo;
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={handleDismissPendingNotice}
                          aria-label="Dismiss invitation preview"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-surface hover:text-gs-text"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="text-[13px] leading-relaxed text-gs-muted">
                        Permission offered:{' '}
                        <strong className="font-semibold text-gs-text">
                          {formatPermissionLabel(pendingCodePreview.permissionLevel)}
                        </strong>{' '}
                        — {describePermissionLevel(pendingCodePreview.permissionLevel || 'view')}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={pendingCodeBusy}
                          onClick={handleAcceptPreviewInvite}
                          className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[13px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>{pendingCodeBusy ? 'Connecting…' : 'Accept & connect'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={pendingCodeBusy}
                          onClick={handleDeclinePreviewInvite}
                          className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                        >
                          Decline
                        </button>
                        {pendingCodePreview.inviterUid && (
                          <button
                            type="button"
                            disabled={pendingCodeBusy}
                            onClick={() => void handleHideFromPreviewInviter()}
                            className="min-h-11 px-2 text-[13px] font-medium text-gs-error-fg hover:underline disabled:opacity-60 inline-flex items-center gap-1 sm:ml-auto"
                          >
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hide silently</span>
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2 text-[13px] text-gs-error-fg">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{pendingCodeError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleDismissPendingNotice}
                        className="min-h-10 px-2 text-[13px] font-semibold text-gs-text hover:underline shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 18+ Childhood Record Handovers Ready to Claim */}
              {(incomingHandovers.length > 0 || handoverPreview) && (
                <section className="rounded-2xl border border-gs-success-fg/25 bg-gs-success-bg p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="h-5 w-5 text-gs-success-fg shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <h2 className="text-[14px] font-bold text-gs-success-fg">
                        Childhood record ready to claim
                      </h2>
                      <p className="text-[13px] text-gs-text/80 mt-0.5">
                        Claim ownership of the childhood profile managed for you and review every detail before keeping or deleting it.
                      </p>
                    </div>
                  </div>
                  {handoverPreview && (
                    <div className="flex flex-col gap-3 rounded-xl border border-gs-border bg-gs-surface p-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-[14px] font-bold text-gs-text">
                          Childhood profile for {handoverPreview.childFirstName}
                        </p>
                        <p className="text-[12px] text-gs-muted">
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
                        className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface whitespace-nowrap hover:opacity-95 disabled:opacity-60"
                      >
                        {busyHandoverId ? 'Claiming…' : 'Claim & review'}
                      </button>
                    </div>
                  )}
                  {incomingHandovers.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-col gap-3 rounded-xl border border-gs-border bg-gs-surface p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-[14px] font-bold text-gs-text">
                          Childhood profile for {h.childFirstName}
                        </p>
                        <p className="text-[12px] text-gs-muted">Prepared by {h.guardianName}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busyHandoverId !== null}
                        onClick={() => void handleClaimChildHandover({ handoverId: h.id })}
                        className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface whitespace-nowrap hover:opacity-95 disabled:opacity-60"
                      >
                        {busyHandoverId === h.id ? 'Claiming…' : 'Claim & review'}
                      </button>
                    </div>
                  ))}
                </section>
              )}

              {/* Incoming Branch Invitations */}
              <section className="space-y-3">
                {receivedInvitations.length >= 2 && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] text-gs-muted">
                      {receivedInvitations.length} invitations waiting for you
                    </p>
                    <button
                      type="button"
                      disabled={acceptingAll || busyInvitationId !== null}
                      onClick={() => void handleAcceptAllReceivedInvitations()}
                      className="min-h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
                    >
                      {acceptingAll ? 'Connecting all…' : `Accept all (${receivedInvitations.length})`}
                    </button>
                  </div>
                )}

                {loading ? (
                  <div className="py-10 text-center text-[13px] text-gs-muted">
                    Loading invitations…
                  </div>
                ) : discoveryError ? (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg p-3.5 text-[13px] text-gs-warning-fg"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{discoveryError}</span>
                  </div>
                ) : receivedInvitations.length === 0 && !pendingCodePreview && incomingHandovers.length === 0 && !handoverPreview ? (
                  <div className="rounded-2xl border border-gs-border bg-gs-bg px-5 py-8 text-center space-y-2.5">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                      <Mail className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <h2 className="text-[15px] font-bold text-gs-text">No invitations waiting</h2>
                      <p className="mx-auto max-w-sm text-[13px] text-gs-muted">
                        When a relative shares a family branch with you, it will appear right here.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {receivedInvitations.map((invitation) => (
                      <article
                        key={invitation.invitationId}
                        className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
                      >
                        <div className="space-y-1">
                          <h3 className="text-[15px] font-bold text-gs-text">
                            {invitation.branchLabel || 'Whole Family Tree'}
                          </h3>
                          <p className="text-[13px] text-gs-muted">
                            Shared by{' '}
                            <span className="font-semibold text-gs-text">
                              {invitation.discoveredByName}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {getRelationshipLabel(invitation.suggestedRelationship, invitation.suggestedGender)}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span className="font-semibold text-gs-green">
                              {formatPermissionLabel(invitation.permissionLevel)}
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleClaimInvitation(invitation)}
                            disabled={busyInvitationId !== null || acceptingAll}
                            className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
                          >
                            {busyInvitationId === invitation.invitationId ? 'Connecting…' : 'Accept & connect'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeclineReceivedInvitation(invitation)}
                            disabled={busyInvitationId !== null || acceptingAll}
                            className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                          >
                            Decline
                          </button>
                          {invitation.inviterUid && (
                            <button
                              type="button"
                              onClick={() => void handleHideFromReceivedInviter(invitation)}
                              disabled={busyInvitationId !== null || acceptingAll}
                              title="Silently hide so this relative cannot see, invite, or suggest anything about you"
                              className="min-h-11 px-2 text-[13px] font-medium text-gs-muted transition hover:text-gs-error-fg disabled:opacity-60 inline-flex items-center gap-1 sm:ml-auto"
                            >
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hide silently</span>
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Compact Collapsible Code / Link Entry */}
              <div className="rounded-2xl border border-gs-border bg-gs-surface overflow-hidden">
                <button
                  type="button"
                  aria-expanded={codeDrawerOpen}
                  onClick={() => setCodeDrawerOpen((v) => !v)}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-gs-bg"
                >
                  <span className="flex items-center gap-2.5 text-[14px] font-semibold text-gs-text">
                    <KeyRound className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                    <span>Have an invitation link or code?</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-gs-muted transition-transform duration-150 ${
                      codeDrawerOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {codeDrawerOpen && (
                  <div className="border-t border-gs-border bg-gs-bg px-4 py-3.5 space-y-2.5">
                    <p className="text-[12px] text-gs-muted">
                      Paste the link or one-time code from a relative to review and accept their branch.
                    </p>
                    <form onSubmit={handleLookupManualCode} className="flex flex-col gap-2 sm:flex-row">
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
                        aria-label="Invitation link or code"
                        className="flex-1 min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3.5 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green/30"
                      />
                      <button
                        type="submit"
                        disabled={redeeming || !manualCode.trim()}
                        className="min-h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface inline-flex items-center justify-center gap-1.5 transition hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                      >
                        {redeeming ? (
                          <span>Checking…</span>
                        ) : (
                          <>
                            <span>Review</span>
                            <ArrowRight className="h-4 w-4" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </form>
                    {redeemError && (
                      <div role="alert" className="flex items-center gap-1.5 text-[12px] text-gs-error-fg">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{redeemError}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== SHARE TAB ==================== */}
          {activeTab === 'share' && (
            <div className="space-y-4">
              {createdResults.length > 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3.5">
                  <div className="flex items-start justify-between gap-3 border-b border-gs-border pb-3">
                    <div className="space-y-0.5">
                      <p className="text-[15px] font-bold text-gs-text">
                        {createdResults[0].shareMode === 'account'
                          ? createdResults.length === 1
                            ? 'Shared directly in GeoSmart'
                            : `${createdResults.length} branches shared in GeoSmart`
                          : createdResults[0].shareMode === 'email'
                            ? createdResults.length === 1
                              ? 'Email invitation sent'
                              : `${createdResults.length} email invitations sent`
                            : createdResults.length === 1
                              ? 'Invitation link ready'
                              : `${createdResults.length} invitation links ready`}
                      </p>
                      <p className="text-[13px] text-gs-muted">
                        {createdResults.map((r) => r.branchLabel).join(', ')} ·{' '}
                        <span className="font-semibold text-gs-green">
                          {formatPermissionLabel(createdResults[0].permissionLevel)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatedResults([]);
                        setShareStep(1);
                      }}
                      className="min-h-10 shrink-0 text-[13px] font-semibold text-gs-green hover:underline"
                    >
                      Share more
                    </button>
                  </div>

                  {createdResults[0].shareMode === 'account' ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 text-[13px] text-gs-success-fg">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Delivered to {createdResults[0].personName}&apos;s GeoSmart account
                        </p>
                        <p className="text-gs-text/80">
                          They will see {createdResults.length === 1 ? 'this share' : `all ${createdResults.length} shared branches`} under Invitations — no link or email needed.
                        </p>
                      </div>
                    </div>
                  ) : createdResults[0].shareMode === 'email' ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 text-[13px] text-gs-success-fg">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          Sent to {createdResults[0].inviteeEmail || 'their account email'}
                        </p>
                        <p className="text-gs-text/80">
                          They will see {createdResults.length === 1 ? 'this invitation' : `all ${createdResults.length} invitations`} when signed in with that email address.
                        </p>
                      </div>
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
                            className={idx > 0 ? 'pt-3.5 border-t border-gs-border space-y-2.5' : 'space-y-2.5'}
                          >
                            {createdResults.length > 1 && (
                              <p className="text-[13px] font-bold text-gs-text">
                                {idx + 1}. {res.branchLabel}
                              </p>
                            )}
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                readOnly
                                value={res.inviteUrl}
                                aria-label={`Generated invitation link for ${res.branchLabel}`}
                                className="flex-1 min-h-11 rounded-xl border border-gs-border bg-gs-field px-3 text-[12px] font-mono text-gs-text"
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
                                className="min-h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface inline-flex items-center justify-center gap-1.5 hover:opacity-95"
                              >
                                {copiedId === linkKey ? (
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                  <Link2 className="h-4 w-4" aria-hidden="true" />
                                )}
                                <span>{copiedId === linkKey ? 'Copied' : 'Copy link'}</span>
                              </button>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
                                className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-3 text-[13px] font-semibold text-gs-text inline-flex items-center justify-center gap-1.5 hover:bg-gs-bg"
                              >
                                {copiedId === textKey ? (
                                  <Check className="h-4 w-4 text-gs-success-fg" aria-hidden="true" />
                                ) : (
                                  <Copy className="h-4 w-4" aria-hidden="true" />
                                )}
                                <span>{copiedId === textKey ? 'Copied message' : 'Copy message'}</span>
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
                                className="min-h-11 rounded-[22px] border border-gs-green bg-gs-green-tint px-3 text-[13px] font-semibold text-gs-green inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                              >
                                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                                <span>WhatsApp</span>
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
                                className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-3 text-[13px] font-semibold text-gs-text inline-flex items-center justify-center gap-1.5 hover:bg-gs-bg"
                              >
                                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                                <span>SMS</span>
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleCreateBranchInvite} className="space-y-5">
                  {/* Step progress header */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px] text-gs-muted tabular-nums">
                      <span className="font-semibold text-gs-text">
                        Step {shareStep} of {totalShareSteps}
                      </span>
                      <span className="truncate">
                        {shareStep === 1
                          ? 'Recipient'
                          : shareStep === 2
                            ? 'Branches'
                            : shareStep === 3
                              ? 'Permission'
                              : 'Delivery'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      {Array.from({ length: totalShareSteps }, (_, idx) => {
                        const stepNum = idx + 1;
                        return (
                          <div
                            key={stepNum}
                            className={`h-1.5 flex-1 rounded-full transition-colors ${
                              stepNum <= shareStep ? 'bg-gs-green' : 'bg-gs-field'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* STEP 1: Who are you sharing with? */}
                  {shareStep === 1 && (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="share-recipient-select"
                          className="block text-[16px] font-bold text-gs-text"
                        >
                          Who are you sharing with?
                        </label>
                        <p className="text-[13px] text-gs-muted">
                          Choose a relative already on GeoSmart for direct delivery, or create an invite link for anyone.
                        </p>
                      </div>

                      <select
                        id="share-recipient-select"
                        value={createRecipientKey}
                        onChange={(e) => {
                          setCreateRecipientKey(e.target.value);
                          setCreateInviteError(null);
                        }}
                        className="w-full min-h-12 rounded-xl border border-gs-border bg-gs-surface px-3.5 text-[14px] font-medium text-gs-text focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green/30"
                      >
                        <option value="general">Anyone with the invite link</option>
                        {(linkedTreeMembers.length > 0 || extraConnectedRelatives.length > 0) && (
                          <optgroup label="Already on GeoSmart (no email needed)">
                            {linkedTreeMembers.map((m) => (
                              <option key={`member:${m.personId}`} value={`member:${m.personId}`}>
                                {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)}) · GeoSmart account
                              </option>
                            ))}
                            {extraConnectedRelatives.map((rel) => (
                              <option key={`uid:${rel.uid}`} value={`uid:${rel.uid}`}>
                                {rel.displayName} · GeoSmart account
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

                      {selectedRecipientIsGeoSmartAccount && (
                        <div className="flex items-start gap-2 rounded-xl border border-gs-success-fg/25 bg-gs-success-bg px-3.5 py-2.5 text-[13px] text-gs-success-fg">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            Delivers straight to{' '}
                            <strong className="font-bold">{selectedRecipientName}&apos;s</strong> GeoSmart
                            account — no email or link needed.
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* STEP 2: Branches to share */}
                  {shareStep === 2 && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="space-y-0.5">
                          <h2 className="text-[16px] font-bold text-gs-text">Branches to share</h2>
                          <p className="text-[13px] text-gs-muted">
                            For{' '}
                            <span className="font-semibold text-gs-text">
                              {selectedRecipientName || 'anyone with the invite link'}
                            </span>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {selectedBranchesCount === 0
                                ? 'None selected'
                                : isWholeTreeSelected
                                  ? 'Whole Family Tree'
                                  : `${selectedBranchesCount} selected`}
                            </span>
                          </p>
                        </div>
                        {!isWholeTreeSelected && (
                          <button
                            type="button"
                            onClick={() => setSelectedBranchIds(['all'])}
                            className="min-h-10 text-[13px] font-semibold text-gs-green hover:underline"
                          >
                            Select whole tree
                          </button>
                        )}
                      </div>

                      {branchOptions.length > 6 && (
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gs-muted"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={branchSearch}
                            onChange={(e) => setBranchSearch(e.target.value)}
                            placeholder="Filter branches…"
                            aria-label="Filter branches"
                            className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface pl-9 pr-3 text-[13px] text-gs-text focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green/30"
                          />
                        </div>
                      )}

                      <div className="max-h-64 overflow-y-auto rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                        {filteredBranchOptions.length === 0 ? (
                          <p className="p-3.5 text-[13px] text-gs-muted">
                            No branches match &ldquo;{branchSearch}&rdquo;.
                          </p>
                        ) : (
                          filteredBranchOptions.map((option) => {
                            const isChecked = selectedBranchIds.includes(option.branchId);
                            const existingPerm = activePermissionsByBranchId.get(option.branchId);
                            const hasPending = pendingInviteBranchIdsForRecipient.has(option.branchId);
                            return (
                              <label
                                key={option.branchId}
                                className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 transition ${
                                  isChecked ? 'bg-gs-green-tint/70' : 'hover:bg-gs-bg/70'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleBranchSelection(option.branchId)}
                                    className="h-4 w-4 shrink-0 rounded border-gs-border text-gs-green accent-gs-green"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate text-[14px] font-semibold text-gs-text">
                                      {option.branchLabel}
                                    </p>
                                    <p className="truncate text-[12px] text-gs-muted">
                                      {option.memberCount ?? 0}{' '}
                                      {(option.memberCount ?? 0) === 1 ? 'person' : 'people'}
                                      {option.branchId === 'all' ? ' · Every branch' : ''}
                                    </p>
                                  </div>
                                </div>
                                {existingPerm ? (
                                  <span className="shrink-0 text-[12px] font-medium text-gs-success-fg">
                                    Shared · {formatPermissionLabel(existingPerm)}
                                  </span>
                                ) : hasPending ? (
                                  <span className="shrink-0 text-[12px] font-medium text-gs-warning-fg">
                                    Pending
                                  </span>
                                ) : null}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* STEP 3: What can they do? */}
                  {shareStep === 3 && (
                    <div className="space-y-3">
                      <div className="space-y-0.5">
                        <h2 className="text-[16px] font-bold text-gs-text">What can they do?</h2>
                        <p className="text-[13px] text-gs-muted">
                          {selectedRecipientName || 'Anyone with the link'} ·{' '}
                          {isWholeTreeSelected
                            ? 'Whole Family Tree'
                            : `${selectedBranchesCount} ${selectedBranchesCount === 1 ? 'branch' : 'branches'}`}
                        </p>
                      </div>

                      <div className="space-y-2" role="radiogroup" aria-label="Branch permission level">
                        {(['view', 'add', 'edit'] as BranchPermissionLevel[]).map((level) => {
                          const selected = createPermission === level;
                          return (
                            <button
                              key={level}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setCreatePermission(level)}
                              className={`flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition ${
                                selected
                                  ? 'border-2 border-gs-green bg-gs-green-tint'
                                  : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                              }`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[14px] font-bold text-gs-text">
                                  {formatPermissionLabel(level)}
                                </span>
                                <span className="mt-0.5 block text-[12px] leading-snug text-gs-muted">
                                  {describePermissionLevel(level)}
                                </span>
                              </span>
                              <span
                                aria-hidden="true"
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                  selected ? 'border-gs-green' : 'border-gs-muted'
                                }`}
                              >
                                {selected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[12px] text-gs-muted">
                        You stay the owner and can change or revoke access anytime in Settings → Privacy.
                      </p>
                    </div>
                  )}

                  {/* STEP 4: How to send (only for non-GeoSmart recipients) */}
                  {shareStep === 4 && !selectedRecipientIsGeoSmartAccount && (
                    <div className="space-y-3">
                      <div className="space-y-0.5">
                        <h2 className="text-[16px] font-bold text-gs-text">How would you like to send it?</h2>
                        <p className="text-[13px] text-gs-muted">
                          {selectedRecipientName || 'Anyone with the link'} ·{' '}
                          {isWholeTreeSelected
                            ? 'Whole Family Tree'
                            : `${selectedBranchesCount} ${selectedBranchesCount === 1 ? 'branch' : 'branches'}`}{' '}
                          · {formatPermissionLabel(createPermission)}
                        </p>
                      </div>

                      <div className="space-y-2" role="radiogroup" aria-label="Delivery method">
                        {(
                          [
                            {
                              id: 'link',
                              title: 'Link, SMS or WhatsApp',
                              description: 'Generate a private invite link you can copy or share directly.',
                            },
                            {
                              id: 'email',
                              title: 'By email',
                              description: 'Deliver directly to their GeoSmart account using their email address.',
                            },
                          ] as Array<{ id: InvitationShareMode; title: string; description: string }>
                        ).map((opt) => {
                          const selected = createShareMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setCreateShareMode(opt.id)}
                              className={`flex min-h-[68px] w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition ${
                                selected
                                  ? 'border-2 border-gs-green bg-gs-green-tint'
                                  : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                              }`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[14px] font-bold text-gs-text">
                                  {opt.title}
                                </span>
                                <span className="mt-0.5 block text-[12px] leading-snug text-gs-muted">
                                  {opt.description}
                                </span>
                              </span>
                              <span
                                aria-hidden="true"
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                                  selected ? 'border-gs-green' : 'border-gs-muted'
                                }`}
                              >
                                {selected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {createShareMode === 'email' && (
                        <div className="space-y-1.5 pt-1">
                          <label
                            htmlFor="share-invitee-email"
                            className="block text-[13px] font-semibold text-gs-text"
                          >
                            Account email
                          </label>
                          <input
                            id="share-invitee-email"
                            type="email"
                            required
                            maxLength={254}
                            value={createInviteeEmail}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                              setCreateInviteeEmail(e.target.value)
                            }
                            placeholder="Enter their GeoSmart email"
                            className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3.5 text-[14px] text-gs-text focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green/30"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {createInviteError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-gs-error-fg/25 bg-gs-error-bg p-3 text-[13px] text-gs-error-fg"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{createInviteError}</span>
                    </div>
                  )}

                  {/* Step navigation footer */}
                  <div className="flex items-center justify-between gap-2.5 pt-1">
                    {shareStep > 1 ? (
                      <button
                        type="button"
                        onClick={handlePreviousShareStep}
                        disabled={creatingInvite}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-[24px] border border-gs-border bg-gs-surface px-5 text-[14px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        <span>Back</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    {shareStep < totalShareSteps ? (
                      <button
                        type="button"
                        onClick={handleAdvanceShareStep}
                        disabled={shareStep === 2 && selectedBranchesCount === 0}
                        className="inline-flex min-h-12 items-center gap-1.5 rounded-[24px] bg-gs-green px-6 text-[14px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-50"
                      >
                        <span>Next</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={
                          creatingInvite ||
                          selectedBranchesCount === 0 ||
                          (!selectedRecipientIsGeoSmartAccount &&
                            createShareMode === 'email' &&
                            !createInviteeEmail.trim())
                        }
                        className="inline-flex min-h-12 flex-1 sm:flex-initial items-center justify-center rounded-[24px] bg-gs-green px-6 text-[14px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
                      >
                        {submitButtonLabel}
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          )}

          {/* ==================== SENT TAB ==================== */}
          {activeTab === 'sent' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[13px] text-gs-muted">
                  Manage branch permissions and full history anytime in Settings → Privacy.
                </p>
                <button
                  type="button"
                  onClick={() => void loadAllInvitationData()}
                  aria-label="Refresh sent invitations"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              </div>

              {loading ? (
                <div className="py-10 text-center text-[13px] text-gs-muted">
                  Loading sent invitations…
                </div>
              ) : invitations.length === 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-bg px-5 py-8 text-center space-y-3">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <Clock className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-[15px] font-bold text-gs-text">No invitations sent yet</h2>
                    <p className="mx-auto max-w-sm text-[13px] text-gs-muted">
                      Share your whole family tree or selected branches with a relative to get started.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('share')}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[13px] font-bold text-gs-surface transition hover:opacity-95"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>Share a branch</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingSentInvites.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[14px] font-bold text-gs-text">
                        Pending ({pendingSentInvites.length})
                      </h2>
                      <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 divide-y divide-gs-border">
                        {pendingSentInvites.map((inv) => renderSentRow(inv, true))}
                      </div>
                    </section>
                  )}

                  {pastSentInvites.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[14px] font-bold text-gs-text">
                        Past invitations ({pastSentInvites.length})
                      </h2>
                      <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 divide-y divide-gs-border">
                        {pastSentInvites.map((inv) => renderSentRow(inv, false))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
