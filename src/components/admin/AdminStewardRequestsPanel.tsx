import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Mail,
  Plus,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminActivateCommunityFs,
  adminApproveStewardRequestFs,
  adminAskMoreInfoStewardRequestFs,
  adminCreateCommunityFs,
  adminCreateStewardInviteFs,
  adminDeclineStewardRequestFs,
  adminListCommunitiesGovernanceFs,
  adminListCommunityStewardsFs,
  adminListStewardInvitesFs,
  adminListStewardRequestsFs,
  adminRemoveOrHandoverStewardFs,
  adminRevokeStewardInviteFs,
  adminUpdateStewardRequestRefereesFs,
  type AdminCommunityGovernanceItem,
} from '../../lib/admin-repo.ts';
import { fetchStewardEvidenceBlobUrlFs } from '../../lib/firestore-repo.ts';
import type {
  CommunitySteward,
  Release2CommunityKind,
  StewardInviteRecord,
  StewardRefereeStatus,
  StewardRequestRecord,
} from '../../types.ts';

interface AdminStewardRequestsPanelProps {
  initialRequestId?: string | null;
  onChanged?: () => Promise<void> | void;
}

type AdminStewardSubView = 'requests' | 'invite' | 'communities';
type QueueFilter = 'pending' | 'needs_info' | 'decided';

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatKindLabel(kind: string): string {
  if (kind === 'clan') return 'Clan';
  if (kind === 'association') return 'Association';
  if (kind === 'other') return 'Other';
  return 'Community';
}

function findDuplicateCommunityForRequest(
  req: StewardRequestRecord,
  communities: AdminCommunityGovernanceItem[],
): AdminCommunityGovernanceItem | null {
  if (req.requestKind === 'join_steward') return null;
  if (req.duplicateWarningCommunityId) {
    const byId = communities.find((c) => c.id === req.duplicateWarningCommunityId);
    if (byId) return byId;
  }
  const targetPlace = (req.village || req.placeName || '').trim().toLowerCase();
  const targetName = req.communityName.trim().toLowerCase();
  if (!targetPlace && !targetName) return null;
  return (
    communities.find((c) => {
      const cName = c.name.trim().toLowerCase();
      const cVillage = (c.village || '').trim().toLowerCase();
      const cDistrict = (c.district || '').trim().toLowerCase();
      if (targetName && cName === targetName) return true;
      if (targetPlace && (cVillage === targetPlace || cName === targetPlace)) return true;
      if (targetPlace && cDistrict && cDistrict === targetPlace && cName.includes(targetPlace)) return true;
      return false;
    }) || null
  );
}

export const AdminStewardRequestsPanel: React.FC<AdminStewardRequestsPanelProps> = ({
  initialRequestId = null,
  onChanged,
}) => {
  const [subView, setSubView] = useState<AdminStewardSubView>('requests');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('pending');
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState<StewardRequestRecord[]>([]);
  const [invites, setInvites] = useState<StewardInviteRecord[]>([]);
  const [communities, setCommunities] = useState<AdminCommunityGovernanceItem[]>([]);

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(initialRequestId);
  const [reviewerNote, setReviewerNote] = useState('');
  const [activateOnApprove, setActivateOnApprove] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Private evidence preview modal
  const [previewDoc, setPreviewDoc] = useState<{
    fileName: string;
    url: string;
    contentType: string;
  } | null>(null);

  // Invite a steward form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCommunityId, setInviteCommunityId] = useState('');
  const [inviteRole, setInviteRole] = useState<'steward' | 'founding_steward' | 'elder_advisor'>('steward');
  const [inviteMessage, setInviteMessage] = useState('');

  // Create community form (pilot admin creation)
  const [showCreateCommunity, setShowCreateCommunity] = useState(false);
  const [newCommKind, setNewCommKind] = useState<Release2CommunityKind>('village');
  const [newCommName, setNewCommName] = useState('');
  const [newCommCountry, setNewCommCountry] = useState('');
  const [newCommRegion, setNewCommRegion] = useState('');
  const [newCommDistrict, setNewCommDistrict] = useState('');
  const [newCommVillage, setNewCommVillage] = useState('');
  const [newCommDesc, setNewCommDesc] = useState('');
  const [newCommRules, setNewCommRules] = useState('');

  // Expanded community steward roster
  const [expandedCommunityId, setExpandedCommunityId] = useState<string | null>(null);
  const [communityStewardsMap, setCommunityStewardsMap] = useState<Record<string, CommunitySteward[]>>({});
  const [stewardActionReason, setStewardActionReason] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [reqs, invs, comms] = await Promise.all([
        adminListStewardRequestsFs(),
        adminListStewardInvitesFs(),
        adminListCommunitiesGovernanceFs(),
      ]);
      setRequests(reqs);
      setInvites(invs);
      setCommunities(comms);
    } catch {
      setErrorMsg("We couldn't load steward requests right now. Please try refreshing.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (initialRequestId) {
      setSelectedRequestId(initialRequestId);
      setSubView('requests');
    }
  }, [initialRequestId]);

  useEffect(() => {
    return () => {
      if (previewDoc?.url) URL.revokeObjectURL(previewDoc.url);
    };
  }, [previewDoc]);

  const counts = useMemo(() => {
    let pending = 0;
    let needsInfo = 0;
    let decided = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending++;
      else if (r.status === 'needs_info') needsInfo++;
      else decided++;
    }
    return { pending, needsInfo, decided };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      if (queueFilter === 'pending') return r.status === 'pending';
      if (queueFilter === 'needs_info') return r.status === 'needs_info';
      return r.status === 'approved' || r.status === 'declined' || r.status === 'withdrawn';
    });
  }, [requests, queueFilter]);

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedRequestId) || null,
    [requests, selectedRequestId],
  );

  const selectedDuplicate = useMemo(
    () => (selectedRequest ? findDuplicateCommunityForRequest(selectedRequest, communities) : null),
    [selectedRequest, communities],
  );

  const handleOpenEvidence = async (requestId: string, fileId: string, fileName: string) => {
    setBusyKey(`ev_${fileId}`);
    setErrorMsg(null);
    try {
      const { url, contentType } = await fetchStewardEvidenceBlobUrlFs(requestId, fileId);
      setPreviewDoc((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { fileName, url, contentType };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'This document could not be opened.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRefereeStatusChange = async (
    req: StewardRequestRecord,
    idx: number,
    nextStatus: StewardRefereeStatus,
  ) => {
    const updated = req.referees.map((r, i) => (i === idx ? { ...r, status: nextStatus } : r));
    setBusyKey(`ref_${idx}`);
    setErrorMsg(null);
    try {
      await adminUpdateStewardRequestRefereesFs(req.id, updated);
      setRequests((prev) => prev.map((item) => (item.id === req.id ? { ...item, referees: updated } : item)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update referee check.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecision = async (action: 'approve' | 'needs_info' | 'decline') => {
    if (!selectedRequest) return;
    setBusyKey(`decide_${action}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      if (action === 'approve') {
        await adminApproveStewardRequestFs(selectedRequest.id, {
          note: reviewerNote.trim() || undefined,
          activateCommunity: selectedRequest.requestKind === 'start_new' ? activateOnApprove : false,
        });
        setNoticeMsg(
          `Approved ${selectedRequest.applicantName} as a vetted steward for ${selectedRequest.communityName}.`,
        );
      } else if (action === 'needs_info') {
        await adminAskMoreInfoStewardRequestFs(selectedRequest.id, reviewerNote.trim());
        setNoticeMsg(`Sent a request for more information to ${selectedRequest.applicantName}.`);
      } else {
        await adminDeclineStewardRequestFs(selectedRequest.id, reviewerNote.trim());
        setNoticeMsg(`Declined steward request for ${selectedRequest.communityName}.`);
      }
      setReviewerNote('');
      setActivateOnApprove(false);
      setSelectedRequestId(null);
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save this decision.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendStewardInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const comm = communities.find((c) => c.id === inviteCommunityId);
    if (!comm) {
      setErrorMsg('Choose a community before sending an invite.');
      return;
    }
    setBusyKey('send_invite');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminCreateStewardInviteFs({
        communityId: comm.id,
        communityName: comm.name,
        inviteeEmail: inviteEmail.trim(),
        role: inviteRole,
        message: inviteMessage.trim(),
      });
      setInviteEmail('');
      setInviteMessage('');
      setNoticeMsg(
        `Steward invitation sent for ${comm.name}. They will become a vetted steward only after accepting.`,
      );
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send steward invite.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setBusyKey(`revoke_${inviteId}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminRevokeStewardInviteFs(inviteId, 'Revoked via Admin tools');
      setNoticeMsg('Steward invitation revoked.');
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not revoke this invitation.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create_comm');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const created = await adminCreateCommunityFs({
        name: newCommName.trim(),
        communityKind: newCommKind,
        country: newCommCountry.trim(),
        region: newCommRegion.trim(),
        district: newCommDistrict.trim(),
        village: newCommVillage.trim(),
        description: newCommDesc.trim(),
        rulesText: newCommRules.trim(),
      });
      setNewCommName('');
      setNewCommCountry('');
      setNewCommRegion('');
      setNewCommDistrict('');
      setNewCommVillage('');
      setNewCommDesc('');
      setNewCommRules('');
      setShowCreateCommunity(false);
      setNoticeMsg(
        `Created "${created.name}" as Pending. Invite vetted stewards from the Invite a steward tab, then activate when ready.`,
      );
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create community.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleActivateCommunity = async (comm: AdminCommunityGovernanceItem) => {
    setBusyKey(`activate_${comm.id}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminActivateCommunityFs(comm.id, `Activated "${comm.name}" via Admin tools`);
      setNoticeMsg(`"${comm.name}" is now active.`);
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not activate community.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleCommunityStewards = async (communityId: string) => {
    if (expandedCommunityId === communityId) {
      setExpandedCommunityId(null);
      return;
    }
    setExpandedCommunityId(communityId);
    setStewardActionReason('');
    try {
      const list = await adminListCommunityStewardsFs(communityId);
      setCommunityStewardsMap((prev) => ({ ...prev, [communityId]: list }));
    } catch {
      setErrorMsg('Could not load stewards for this community.');
    }
  };

  const handleAdminStewardChange = async (
    communityId: string,
    stew: CommunitySteward,
    mode: 'remove' | 'handover',
  ) => {
    const cleanReason =
      stewardActionReason.trim() ||
      (mode === 'handover'
        ? `Stewardship handover recorded for ${stew.personDisplayName}`
        : `Steward role removed for ${stew.personDisplayName}`);
    setBusyKey(`${mode}_${stew.personUid}`);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminRemoveOrHandoverStewardFs({
        communityId,
        targetUid: stew.personUid,
        mode,
        reason: cleanReason,
      });
      setStewardActionReason('');
      setNoticeMsg(
        mode === 'handover'
          ? `Recorded stewardship handover for ${stew.personDisplayName}.`
          : `Removed steward role for ${stew.personDisplayName}.`,
      );
      const updated = await adminListCommunityStewardsFs(communityId);
      setCommunityStewardsMap((prev) => ({ ...prev, [communityId]: updated }));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update steward role.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {noticeMsg && (
        <div className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="break-words">{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {/* Sub-navigation inside Admin tools -> Steward governance */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSubView('requests');
            setSelectedRequestId(null);
          }}
          className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition ${
            subView === 'requests'
              ? 'bg-gs-green text-gs-surface border-gs-green'
              : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-bg'
          }`}
        >
          Steward requests{counts.pending > 0 ? ` (${counts.pending})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setSubView('invite')}
          className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition ${
            subView === 'invite'
              ? 'bg-gs-green text-gs-surface border-gs-green'
              : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-bg'
          }`}
        >
          Invite a steward
        </button>
        <button
          type="button"
          onClick={() => setSubView('communities')}
          className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition ${
            subView === 'communities'
              ? 'bg-gs-green text-gs-surface border-gs-green'
              : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-bg'
          }`}
        >
          Communities &amp; stewards ({communities.length})
        </button>
      </div>

      {/* ============================================================
          VIEW 1: STEWARD REQUESTS QUEUE & REVIEW SCREEN
         ============================================================ */}
      {subView === 'requests' && !selectedRequest && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-4">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gs-text">Steward requests</h2>
              <p className="text-xs text-gs-muted mt-0.5">
                Review requests to start a community or join as a vetted steward. Requests and proof documents are private to the applicant and reviewers.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'pending' as const, label: 'Pending', count: counts.pending },
                  { id: 'needs_info' as const, label: 'Needs info', count: counts.needsInfo },
                  { id: 'decided' as const, label: 'Decided', count: counts.decided },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setQueueFilter(chip.id)}
                  className={`min-h-11 px-3.5 py-2 rounded-full text-xs font-semibold border transition ${
                    queueFilter === chip.id
                      ? 'bg-gs-green-soft text-gs-green border-gs-green'
                      : 'bg-gs-bg text-gs-text border-gs-border hover:bg-gs-surface'
                  }`}
                >
                  {chip.label} ({chip.count})
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-gs-muted py-8 text-center">Loading steward requests…</p>
          ) : filteredRequests.length === 0 ? (
            <div className="rounded-xl border border-gs-border bg-gs-bg p-8 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-gs-muted mx-auto" />
              <p className="text-sm font-semibold text-gs-text">
                {queueFilter === 'pending'
                  ? 'No pending steward requests'
                  : queueFilter === 'needs_info'
                    ? 'No requests waiting for more information'
                    : 'No decided requests yet'}
              </p>
              <p className="text-xs text-gs-muted max-w-md mx-auto">
                During the pilot, platform administrators can create communities and invite stewards directly using the Invite a steward tab.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
              {filteredRequests.map((req) => {
                const dup = findDuplicateCommunityForRequest(req, communities);
                return (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => {
                      setSelectedRequestId(req.id);
                      setReviewerNote(req.reviewerMessage || '');
                      setActivateOnApprove(false);
                    }}
                    className="w-full text-left p-4 bg-gs-surface hover:bg-gs-bg transition flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-gs-text break-words">
                          {req.communityName}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-bg text-gs-muted border border-gs-border">
                          {req.requestKind === 'join_steward' ? 'Join as steward' : `New ${formatKindLabel(req.communityKind)}`}
                        </span>
                        {req.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-success-bg text-gs-success-fg">
                            <CheckCircle2 className="w-3 h-3" />
                            Approved
                          </span>
                        )}
                        {req.status === 'declined' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-error-bg text-gs-error-fg">
                            <XCircle className="w-3 h-3" />
                            Declined
                          </span>
                        )}
                        {req.status === 'needs_info' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-warning-bg text-gs-warning-fg">
                            <Clock className="w-3 h-3" />
                            Needs info
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gs-muted break-words">
                        <span className="font-semibold text-gs-text">{req.applicantName}</span> · {req.placeName}
                        {req.createdAt ? ` · Sent ${formatShortDate(req.createdAt)}` : ''}
                      </p>
                      <p className="text-xs text-gs-muted">
                        {req.evidenceFiles.length} proof {req.evidenceFiles.length === 1 ? 'document' : 'documents'} · {req.referees.length} referees
                      </p>
                      {dup && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gs-warning-bg text-gs-warning-fg text-xs font-medium mt-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>A community already exists for {dup.village || dup.name}</span>
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-gs-muted shrink-0 mt-1" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          VIEW 1B: STEWARD REQUEST REVIEW DETAIL
         ============================================================ */}
      {subView === 'requests' && selectedRequest && (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => setSelectedRequestId(null)}
            className="min-h-11 inline-flex items-center gap-2 text-sm font-semibold text-gs-green hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to steward requests</span>
          </button>

          {selectedDuplicate && (
            <div className="rounded-2xl border border-gs-border bg-gs-warning-bg p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-gs-warning-fg shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-gs-warning-fg">
                  A community already exists for {selectedDuplicate.village || selectedRequest.placeName}
                </p>
                <p className="text-xs text-gs-warning-fg mt-0.5 break-words">
                  Existing record: <span className="font-semibold">{selectedDuplicate.name}</span> ({selectedDuplicate.status === 'active' ? 'Active' : 'Pending'}, {selectedDuplicate.stewardCount} vetted {selectedDuplicate.stewardCount === 1 ? 'steward' : 'stewards'}). Ask the applicant to join the existing community as a steward instead of creating a duplicate.
                </p>
              </div>
            </div>
          )}

          {/* Applicant Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">Applicant</h3>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-base font-bold text-gs-text break-words">
                  {selectedRequest.applicantName}
                </p>
                <p className="text-xs text-gs-muted break-all">{selectedRequest.applicantEmail}</p>
                <p className="text-xs text-gs-muted mt-1">
                  Origin: <span className="text-gs-text font-medium">{selectedRequest.applicantOriginPlace}</span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gs-success-bg text-gs-success-fg text-xs font-semibold self-start">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified email
              </span>
            </div>
          </div>

          {/* Request Details Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">Request details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-gs-muted">Request type</p>
                <p className="font-semibold text-gs-text">
                  {selectedRequest.requestKind === 'join_steward'
                    ? 'Join an existing community as steward'
                    : 'Start a new community'}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">Kind</p>
                <p className="font-semibold text-gs-text">
                  {formatKindLabel(selectedRequest.communityKind)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">Community name</p>
                <p className="font-semibold text-gs-text break-words">
                  {selectedRequest.communityName}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">Place</p>
                <p className="font-semibold text-gs-text break-words">
                  {selectedRequest.placeName}
                </p>
              </div>
            </div>
            <div className="pt-2 border-t border-gs-border">
              <p className="text-xs text-gs-muted mb-1">Why they are the right steward</p>
              <p className="text-sm text-gs-text whitespace-pre-wrap break-words leading-relaxed">
                {selectedRequest.reason}
              </p>
            </div>
          </div>

          {/* Evidence Files Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              Proof documents ({selectedRequest.evidenceFiles.length})
            </h3>
            <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
              {selectedRequest.evidenceFiles.map((file) => (
                <div
                  key={file.id}
                  className="p-3.5 bg-gs-bg flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-gs-green shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gs-text truncate">{file.fileName}</p>
                      <p className="text-xs text-gs-muted">
                        {formatFileSize(file.sizeBytes)}
                        {file.uploadedAtIso ? ` · Uploaded ${formatShortDate(file.uploadedAtIso)}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === `ev_${file.id}`}
                    onClick={() => void handleOpenEvidence(selectedRequest.id, file.id, file.fileName)}
                    className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-green-soft hover:text-gs-green shrink-0 disabled:opacity-60"
                  >
                    {busyKey === `ev_${file.id}` ? 'Opening…' : 'Open'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Referees Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">Referees</h3>
            <div className="space-y-3">
              {selectedRequest.referees.map((ref, idx) => (
                <div
                  key={`${ref.name}_${idx}`}
                  className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gs-text break-words">{ref.name}</p>
                    <p className="text-xs text-gs-muted break-all">{ref.contact}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'not_contacted' as const, label: 'Not yet contacted' },
                        { id: 'confirmed' as const, label: 'Confirmed' },
                        { id: 'unconfirmed' as const, label: 'Unconfirmed' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={
                          busyKey === `ref_${idx}` ||
                          (selectedRequest.status !== 'pending' && selectedRequest.status !== 'needs_info')
                        }
                        onClick={() => void handleRefereeStatusChange(selectedRequest, idx, opt.id)}
                        className={`min-h-11 px-3 py-1.5 rounded-full text-xs font-semibold border transition disabled:opacity-60 ${
                          ref.status === opt.id
                            ? opt.id === 'confirmed'
                              ? 'bg-gs-success-bg text-gs-success-fg border-gs-success-fg'
                              : opt.id === 'unconfirmed'
                                ? 'bg-gs-error-bg text-gs-error-fg border-gs-error-fg'
                                : 'bg-gs-surface text-gs-text border-gs-text'
                            : 'bg-gs-surface text-gs-muted border-gs-border hover:text-gs-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Decision Controls */}
          {selectedRequest.status === 'pending' || selectedRequest.status === 'needs_info' ? (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">Decision</h3>
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  Message to applicant (required if asking for more information or declining)
                </label>
                <textarea
                  rows={3}
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  placeholder="Write a clear, helpful message for the applicant…"
                  className="w-full px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              {selectedRequest.requestKind === 'start_new' && (
                <label className="flex items-start gap-2.5 text-xs text-gs-text cursor-pointer min-h-11 py-1">
                  <input
                    type="checkbox"
                    checked={activateOnApprove}
                    onChange={(e) => setActivateOnApprove(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-gs-green"
                  />
                  <span>
                    Activate this community immediately on approval (otherwise it starts as{' '}
                    <strong>Pending</strong> until you activate it).
                  </span>
                </label>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('approve')}
                  className="min-h-11 px-5 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  {busyKey === 'decide_approve' ? 'Approving…' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('needs_info')}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-bg disabled:opacity-60"
                >
                  {busyKey === 'decide_needs_info' ? 'Sending…' : 'Ask for more information'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('decline')}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-error-fg bg-gs-surface text-gs-error-fg text-sm font-semibold hover:bg-gs-error-bg disabled:opacity-60"
                >
                  {busyKey === 'decide_decline' ? 'Declining…' : 'Decline'}
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-gs-muted">Recorded decision</p>
              <p className="text-sm font-semibold text-gs-text capitalize">{selectedRequest.status}</p>
              {selectedRequest.reviewerMessage && (
                <p className="text-sm text-gs-muted break-words">{selectedRequest.reviewerMessage}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          VIEW 2: INVITE A STEWARD (Pilot Direct Invitation)
         ============================================================ */}
      {subView === 'invite' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSendStewardInvite}
            className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4"
          >
            <div className="border-b border-gs-border pb-3">
              <h2 className="text-lg font-bold text-gs-text">Invite a steward</h2>
              <p className="text-xs text-gs-muted mt-0.5">
                Invite a vetted person to steward a community. They become a steward only after they sign in with this email address and accept.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="steward@example.com"
                  className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  Community
                </label>
                <select
                  required
                  value={inviteCommunityId}
                  onChange={(e) => setInviteCommunityId(e.target.value)}
                  className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="">Choose a community…</option>
                  {communities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status === 'active' ? 'Active' : 'Pending'} · {c.stewardCount} stewards)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gs-text mb-1.5">
                Steward role
              </label>
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as 'steward' | 'founding_steward' | 'elder_advisor')
                }
                className="w-full sm:w-72 min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="steward">Steward</option>
                <option value="founding_steward">Founding steward</option>
                <option value="elder_advisor">Elder advisor</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gs-text mb-1.5">
                Message (optional)
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={inviteMessage}
                onChange={(e) => setInviteMessage(e.target.value)}
                placeholder="Add a short note welcoming them as a steward…"
                className="w-full px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 text-xs text-gs-muted flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-gs-green shrink-0 mt-0.5" />
              <span>
                The invited person becomes a steward only after they accept in GeoSmart. Communities need at least two vetted stewards before sensitive actions (approving opportunities, publishing leaders, removing members, or handing over stewardship) can go through.
              </span>
            </div>

            <button
              type="submit"
              disabled={busyKey === 'send_invite' || communities.length === 0}
              className="min-h-11 px-6 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-2"
            >
              <Mail className="w-4 h-4" />
              <span>{busyKey === 'send_invite' ? 'Sending invite…' : 'Send invite'}</span>
            </button>
          </form>

          {/* Sent Steward Invitations */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
            <h3 className="text-base font-bold text-gs-text">Sent steward invitations ({invites.length})</h3>
            {invites.length === 0 ? (
              <p className="text-sm text-gs-muted py-4">No steward invitations have been sent yet.</p>
            ) : (
              <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3.5 bg-gs-bg flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-gs-text break-all">{inv.inviteeEmail}</p>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            inv.status === 'accepted'
                              ? 'bg-gs-success-bg text-gs-success-fg'
                              : inv.status === 'pending'
                                ? 'bg-gs-warning-bg text-gs-warning-fg'
                                : 'bg-gs-surface text-gs-muted border border-gs-border'
                          }`}
                        >
                          {inv.status === 'pending'
                            ? 'Waiting for acceptance'
                            : inv.status === 'accepted'
                              ? 'Accepted'
                              : inv.status === 'declined'
                                ? 'Declined'
                                : 'Revoked'}
                        </span>
                      </div>
                      <p className="text-xs text-gs-muted break-words">
                        {inv.communityName} · {inv.role.replace('_', ' ')}
                        {inv.createdAt ? ` · Sent ${formatShortDate(inv.createdAt)}` : ''}
                      </p>
                    </div>
                    {inv.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyKey === `revoke_${inv.id}`}
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="min-h-11 px-4 py-2 rounded-full border border-gs-error-fg bg-gs-surface text-gs-error-fg text-xs font-semibold hover:bg-gs-error-bg shrink-0 disabled:opacity-60"
                      >
                        {busyKey === `revoke_${inv.id}` ? 'Revoking…' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          VIEW 3: COMMUNITIES & VETTED STEWARDS (Pilot Creation + Activation)
         ============================================================ */}
      {subView === 'communities' && (
        <div className="space-y-6">
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gs-text">Communities &amp; vetted stewards</h2>
                <p className="text-xs text-gs-muted mt-0.5">
                  Only platform administrators can create or activate a community. Communities start as Pending until activated and show “Verified by GeoSmart” once a vetted steward is in place.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateCommunity((v) => !v)}
                className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{showCreateCommunity ? 'Close form' : 'Create community'}</span>
              </button>
            </div>

            {showCreateCommunity && (
              <form
                onSubmit={handleCreateCommunity}
                className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
              >
                <p className="text-sm font-bold text-gs-text">Create a new community</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Kind</label>
                    <select
                      value={newCommKind}
                      onChange={(e) => setNewCommKind(e.target.value as Release2CommunityKind)}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    >
                      <option value="village">Community</option>
                      <option value="clan">Clan</option>
                      <option value="association">Association</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Community name</label>
                    <input
                      type="text"
                      required
                      value={newCommName}
                      onChange={(e) => setNewCommName(e.target.value)}
                      placeholder="e.g. Aboh Town Community"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Country</label>
                    <input
                      type="text"
                      required
                      value={newCommCountry}
                      onChange={(e) => setNewCommCountry(e.target.value)}
                      placeholder="e.g. Nigeria"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">State or region</label>
                    <input
                      type="text"
                      value={newCommRegion}
                      onChange={(e) => setNewCommRegion(e.target.value)}
                      placeholder="e.g. Delta State"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">District or LGA</label>
                    <input
                      type="text"
                      value={newCommDistrict}
                      onChange={(e) => setNewCommDistrict(e.target.value)}
                      placeholder="e.g. Ndokwa East"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Town or village</label>
                    <input
                      type="text"
                      value={newCommVillage}
                      onChange={(e) => setNewCommVillage(e.target.value)}
                      placeholder="e.g. Aboh"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={newCommDesc}
                    onChange={(e) => setNewCommDesc(e.target.value)}
                    placeholder="Short overview of this community…"
                    className="w-full px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">Published rules (optional)</label>
                  <textarea
                    rows={2}
                    value={newCommRules}
                    onChange={(e) => setNewCommRules(e.target.value)}
                    placeholder="Leave blank to use the standard two-steward governance rules."
                    className="w-full px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={busyKey === 'create_comm'}
                    className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                  >
                    {busyKey === 'create_comm' ? 'Creating…' : 'Create as Pending'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateCommunity(false)}
                    className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {communities.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-8 text-center space-y-2">
                <Building2 className="w-8 h-8 text-gs-muted mx-auto" />
                <p className="text-sm font-semibold text-gs-text">No communities created yet</p>
                <p className="text-xs text-gs-muted">
                  Use “Create community” above to set up a pilot community, then invite stewards.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
                {communities.map((comm) => {
                  const isExpanded = expandedCommunityId === comm.id;
                  const stews = communityStewardsMap[comm.id] || [];
                  return (
                    <div key={comm.id} className="p-4 bg-gs-surface space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-gs-text break-words">{comm.name}</p>
                            {comm.hasVettedSteward && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-green-soft text-gs-green">
                                <BadgeCheck className="w-3.5 h-3.5" />
                                Verified by GeoSmart
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                comm.status === 'active'
                                  ? 'bg-gs-success-bg text-gs-success-fg'
                                  : 'bg-gs-warning-bg text-gs-warning-fg'
                              }`}
                            >
                              {comm.status === 'active' ? 'Active' : 'Pending'}
                            </span>
                          </div>
                          <p className="text-xs text-gs-muted break-words">
                            {[comm.village, comm.district, comm.region, comm.country]
                              .filter(Boolean)
                              .join(', ')}{' '}
                            · {comm.stewardCount} vetted {comm.stewardCount === 1 ? 'steward' : 'stewards'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {comm.status !== 'active' && (
                            <button
                              type="button"
                              disabled={busyKey === `activate_${comm.id}`}
                              onClick={() => void handleActivateCommunity(comm)}
                              className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                            >
                              {busyKey === `activate_${comm.id}` ? 'Activating…' : 'Activate'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setInviteCommunityId(comm.id);
                              setSubView('invite');
                            }}
                            className="min-h-11 px-3.5 py-2 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface"
                          >
                            Invite steward
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleCommunityStewards(comm.id)}
                            className="min-h-11 px-3.5 py-2 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface inline-flex items-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>{isExpanded ? 'Hide stewards' : 'Stewards'}</span>
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-gs-text">
                              Steward roster ({stews.filter((s) => s.status === 'active').length} active)
                            </p>
                            <input
                              type="text"
                              value={stewardActionReason}
                              onChange={(e) => setStewardActionReason(e.target.value)}
                              placeholder="Optional audit reason for removal or handover…"
                              className="sm:w-72 min-h-11 px-3 py-1.5 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
                            />
                          </div>
                          {stews.length === 0 ? (
                            <p className="text-xs text-gs-muted">
                              No stewards yet. Invite at least two vetted stewards so dual-steward governance can run.
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {stews.map((s) => (
                                <div
                                  key={s.id}
                                  className="rounded-lg border border-gs-border bg-gs-surface p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-xs font-bold text-gs-text break-words">
                                        {s.personDisplayName}
                                      </span>
                                      <span className="text-[11px] text-gs-muted capitalize">
                                        · {s.role.replace('_', ' ')}
                                      </span>
                                      {s.vettedByAdminUid && s.status === 'active' && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gs-green-soft text-gs-green">
                                          <UserCheck className="w-3 h-3" />
                                          Vetted steward
                                        </span>
                                      )}
                                      {s.status !== 'active' && (
                                        <span className="text-[11px] font-semibold text-gs-muted capitalize">
                                          ({s.status.replace('_', ' ')})
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-gs-muted">
                                      {s.vettedAtIso
                                        ? `Vetted ${formatShortDate(s.vettedAtIso)}`
                                        : s.appointedAtIso
                                          ? `Appointed ${formatShortDate(s.appointedAtIso)}`
                                          : ''}
                                    </p>
                                  </div>
                                  {s.status === 'active' && (
                                    <div className="flex flex-wrap gap-2 shrink-0">
                                      <button
                                        type="button"
                                        disabled={Boolean(busyKey)}
                                        onClick={() => void handleAdminStewardChange(comm.id, s, 'handover')}
                                        className="min-h-11 px-3 py-1.5 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface disabled:opacity-60"
                                      >
                                        Hand over
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(busyKey)}
                                        onClick={() => void handleAdminStewardChange(comm.id, s, 'remove')}
                                        className="min-h-11 px-3 py-1.5 rounded-full border border-gs-error-fg bg-gs-surface text-xs font-semibold text-gs-error-fg hover:bg-gs-error-bg inline-flex items-center gap-1 disabled:opacity-60"
                                      >
                                        <UserMinus className="w-3.5 h-3.5" />
                                        <span>Remove</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Private Evidence Document Preview Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Proof document preview"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3 sm:p-6"
        >
          <div className="bg-gs-surface rounded-2xl border border-gs-border w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gs-border">
              <p className="text-sm font-bold text-gs-text truncate">{previewDoc.fileName}</p>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewDoc.url}
                  download={previewDoc.fileName}
                  className="min-h-11 px-3.5 py-2 rounded-full border border-gs-border text-xs font-semibold text-gs-text inline-flex items-center"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewDoc.url);
                    setPreviewDoc(null);
                  }}
                  aria-label="Close document preview"
                  className="min-h-11 min-w-11 rounded-full border border-gs-border flex items-center justify-center text-gs-text hover:bg-gs-bg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-gs-bg p-4 flex items-center justify-center">
              {previewDoc.contentType === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.fileName}
                  className="w-full h-[70vh] rounded-xl border border-gs-border bg-gs-surface"
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.fileName}
                  className="max-w-full max-h-[70vh] object-contain rounded-xl border border-gs-border"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
