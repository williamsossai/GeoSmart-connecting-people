import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Filter,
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
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface AdminStewardRequestsPanelProps {
  initialRequestId?: string | null;
  initialSubView?: AdminStewardSubView;
  openCreateCommunity?: boolean;
  preselectedCommunityId?: string | null;
  launchNonce?: number;
  refreshNonce?: number;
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
  initialSubView,
  openCreateCommunity = false,
  preselectedCommunityId = null,
  launchNonce = 0,
  refreshNonce = 0,
  onChanged,
}) => {
  const { t } = useTranslation();

  const [subView, setSubView] = useState<AdminStewardSubView>(
    initialRequestId ? 'requests' : initialSubView || 'requests',
  );
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('pending');
  const [queueFiltersOpen, setQueueFiltersOpen] = useState(false);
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
  const [inviteCommunityId, setInviteCommunityId] = useState(preselectedCommunityId || '');
  const [inviteRole, setInviteRole] = useState<'steward' | 'founding_steward' | 'elder_advisor'>('steward');
  const [inviteMessage, setInviteMessage] = useState('');

  // Create community form (pilot admin creation)
  const [showCreateCommunity, setShowCreateCommunity] = useState(openCreateCommunity);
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

  const formatKindLabel = (kind: string): string => {
    if (kind === 'clan') return t('admin.communities.kindClan');
    if (kind === 'association') return t('admin.communities.kindAssociation');
    if (kind === 'other') return t('admin.communities.kindOther');
    return t('admin.communities.kindCommunity');
  };

  const formatStewardRoleLabel = (role: string): string => {
    if (role === 'founding_steward') return t('admin.stewards.roleFounding');
    if (role === 'elder_advisor') return t('admin.stewards.roleElder');
    if (role === 'steward') return t('admin.stewards.roleSteward');
    return role.replace('_', ' ');
  };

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
      setErrorMsg(t('admin.stewards.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshNonce]);

  useEffect(() => {
    if (initialRequestId) {
      setSelectedRequestId(initialRequestId);
      setSubView('requests');
      setShowCreateCommunity(false);
    }
  }, [initialRequestId]);

  useEffect(() => {
    if (!launchNonce) return;
    if (initialSubView) {
      setSubView(initialSubView);
      if (initialSubView !== 'requests') {
        setSelectedRequestId(null);
      }
    }
    if (preselectedCommunityId) {
      setInviteCommunityId(preselectedCommunityId);
    }
    setShowCreateCommunity(Boolean(openCreateCommunity));
  }, [launchNonce, initialSubView, openCreateCommunity, preselectedCommunityId]);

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
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.openDocError'));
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
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.refereeUpdateError'));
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
          t('admin.stewards.approvedNotice', {
            applicant: selectedRequest.applicantName,
            community: selectedRequest.communityName,
          }),
        );
      } else if (action === 'needs_info') {
        await adminAskMoreInfoStewardRequestFs(selectedRequest.id, reviewerNote.trim());
        setNoticeMsg(
          t('admin.stewards.needsInfoNotice', { applicant: selectedRequest.applicantName }),
        );
      } else {
        await adminDeclineStewardRequestFs(selectedRequest.id, reviewerNote.trim());
        setNoticeMsg(
          t('admin.stewards.declinedNotice', { community: selectedRequest.communityName }),
        );
      }
      setReviewerNote('');
      setActivateOnApprove(false);
      setSelectedRequestId(null);
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.saveDecisionError'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendStewardInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const comm = communities.find((c) => c.id === inviteCommunityId);
    if (!comm) {
      setErrorMsg(t('admin.stewards.chooseCommunityError'));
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
      setNoticeMsg(t('admin.stewards.inviteSentNotice', { community: comm.name }));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.inviteSendError'));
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
      setNoticeMsg(t('admin.stewards.inviteRevokedNotice'));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.inviteRevokeError'));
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
      setNoticeMsg(t('admin.stewards.createdPendingNotice', { name: created.name }));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.communities.errorCreateFailed'));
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
      setNoticeMsg(t('admin.stewards.activatedNotice', { name: comm.name }));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.communities.activateError'));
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
      setErrorMsg(t('admin.stewards.loadStewardsError'));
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
          ? t('admin.stewards.handoverNotice', { name: stew.personDisplayName })
          : t('admin.stewards.removedNotice', { name: stew.personDisplayName }),
      );
      const updated = await adminListCommunityStewardsFs(communityId);
      setCommunityStewardsMap((prev) => ({ ...prev, [communityId]: updated }));
      await loadAll();
      await onChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('admin.stewards.updateRoleError'));
    } finally {
      setBusyKey(null);
    }
  };

  const pendingInvitesCount = invites.filter((inv) => inv.status === 'pending').length;

  const stewardTabs = [
    {
      id: 'requests' as const,
      label: t('admin.stewards.tabRequests'),
      count: counts.pending,
      tone: 'warning' as const,
    },
    {
      id: 'invite' as const,
      label: t('admin.stewards.tabInvite'),
      count: pendingInvitesCount,
      tone: 'green' as const,
    },
    {
      id: 'communities' as const,
      label: t('admin.stewards.tabRosters'),
      count: 0,
      tone: 'green' as const,
    },
  ];

  const queueFilterOptions = [
    { id: 'pending' as const, label: t('admin.stewards.filterPending'), count: counts.pending },
    { id: 'needs_info' as const, label: t('admin.stewards.filterNeedsInfo'), count: counts.needsInfo },
    { id: 'decided' as const, label: t('admin.stewards.filterDecided'), count: counts.decided },
  ];

  const activeQueueFilterOption = queueFilterOptions.find((o) => o.id === queueFilter);

  const requestsCountLabel =
    filteredRequests.length === 1
      ? t('admin.stewards.requestsCountSingular', { count: filteredRequests.length })
      : t('admin.stewards.requestsCountPlural', { count: filteredRequests.length });

  return (
    <div className="space-y-3">
      {/* Full-width 3-column segmented control matching Content > Approvals */}
      {!selectedRequest && (
        <div
          role="tablist"
          aria-label={t('admin.stewards.tabListAria')}
          className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-gs-field border border-gs-border/60"
        >
          {stewardTabs.map((tab) => {
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedRequestId(null);
                  setSubView(tab.id);
                }}
                className={`min-h-11 px-1.5 rounded-xl text-[12px] sm:text-[13px] whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green ${
                  active
                    ? 'bg-gs-surface text-gs-text font-bold shadow-xs border border-gs-border/70'
                    : 'text-gs-muted font-medium hover:text-gs-text border border-transparent'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-none font-bold inline-flex items-center justify-center tabular-nums shrink-0 ${
                      tab.tone === 'warning'
                        ? 'bg-gs-warning-bg text-gs-warning-fg'
                        : 'bg-gs-green-tint text-gs-green'
                    }`}
                  >
                    {tab.count > 99 ? '99+' : tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {noticeMsg && (
        <div
          role="status"
          className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {/* ============================================================
          VIEW 1: STEWARD REQUESTS QUEUE & REVIEW SCREEN
         ============================================================ */}
      {subView === 'requests' && !selectedRequest && (
        <div className="space-y-3">
          {/* Clean single-line toolbar: count on left, filter sheet button on right */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gs-muted tabular-nums min-w-0 truncate">
              {requestsCountLabel}
            </p>
            <button
              type="button"
              onClick={() => setQueueFiltersOpen(true)}
              aria-expanded={queueFiltersOpen}
              aria-label={t('admin.stewards.filterRequestsAria')}
              className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
                queueFilter !== 'pending'
                  ? 'bg-gs-green-tint border-gs-green text-gs-green'
                  : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
              }`}
            >
              <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {activeQueueFilterOption
                  ? activeQueueFilterOption.label
                  : t('admin.stewards.filterPending')}
              </span>
            </button>
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 space-y-2 animate-pulse"
                >
                  <div className="h-4 w-44 rounded bg-gs-field" />
                  <div className="h-3 w-64 rounded bg-gs-field" />
                  <div className="h-3 w-36 rounded bg-gs-field" />
                </div>
              ))}
            </div>
          ) : filteredRequests.length === 0 ? (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
              <div
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto"
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-gs-text">
                {queueFilter === 'pending'
                  ? t('admin.stewards.emptyPending')
                  : queueFilter === 'needs_info'
                    ? t('admin.stewards.emptyNeedsInfo')
                    : t('admin.stewards.emptyDecided')}
              </p>
              <p className="text-xs text-gs-muted max-w-md mx-auto">
                {t('admin.stewards.emptyHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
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
                    className="w-full text-left p-4 rounded-2xl border border-gs-border bg-gs-surface hover:bg-gs-field/50 transition flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-bold text-gs-text break-words">
                          {req.communityName}
                        </span>
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gs-bg text-gs-muted border border-gs-border">
                          {req.requestKind === 'join_steward'
                            ? t('admin.stewards.joinAsSteward')
                            : t('admin.stewards.newKind', { kind: formatKindLabel(req.communityKind) })}
                        </span>
                        {req.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gs-warning-bg text-gs-warning-fg">
                            {t('admin.stewards.statusPendingReview')}
                          </span>
                        )}
                        {req.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gs-success-bg text-gs-success-fg">
                            <CheckCircle2 className="w-3 h-3" />
                            {t('admin.stewards.statusApproved')}
                          </span>
                        )}
                        {req.status === 'declined' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gs-error-bg text-gs-error-fg">
                            <XCircle className="w-3 h-3" />
                            {t('admin.stewards.statusDeclined')}
                          </span>
                        )}
                        {req.status === 'needs_info' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gs-warning-bg text-gs-warning-fg">
                            <Clock className="w-3 h-3" />
                            {t('admin.stewards.statusNeedsInfo')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gs-muted break-words">
                        <span className="font-semibold text-gs-text">{req.applicantName}</span> · {req.placeName}
                        {req.createdAt
                          ? ` · ${t('admin.stewards.sentDate', { date: formatShortDate(req.createdAt) })}`
                          : ''}
                      </p>
                      <p className="text-xs text-gs-muted">
                        {t(
                          req.evidenceFiles.length === 1
                            ? 'admin.stewards.evidenceAndRefereesSingular'
                            : 'admin.stewards.evidenceAndRefereesPlural',
                          { docs: req.evidenceFiles.length, refs: req.referees.length },
                        )}
                      </p>
                      {dup && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gs-warning-bg text-gs-warning-fg text-xs font-medium mt-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('admin.stewards.duplicateBanner', { place: dup.village || dup.name })}</span>
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-gs-muted shrink-0 mt-1" />
                  </button>
                );
              })}
            </div>
          )}

          {/* Subtle full-width privacy note below the queue */}
          <p className="text-[11px] text-gs-muted leading-relaxed px-1">
            {t('admin.stewards.subtitle')}
          </p>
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
            <span>{t('admin.stewards.backToRequests')}</span>
          </button>

          {selectedDuplicate && (
            <div className="rounded-2xl border border-gs-border bg-gs-warning-bg p-4 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-gs-warning-fg shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-gs-warning-fg">
                  {t('admin.stewards.duplicateBanner', {
                    place: selectedDuplicate.village || selectedRequest.placeName,
                  })}
                </p>
                <p className="text-xs text-gs-warning-fg mt-0.5 break-words">
                  {t('admin.stewards.duplicateDetail', {
                    name: selectedDuplicate.name,
                    status:
                      selectedDuplicate.status === 'active'
                        ? t('admin.communities.statusActive')
                        : t('admin.communities.statusPending'),
                    count: selectedDuplicate.stewardCount,
                    stewardWord:
                      selectedDuplicate.stewardCount === 1
                        ? t('admin.stewards.stewardSingular')
                        : t('admin.stewards.stewardPlural'),
                  })}
                </p>
              </div>
            </div>
          )}

          {/* Applicant Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              {t('admin.stewards.applicantHeading')}
            </h3>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-base font-bold text-gs-text break-words">
                  {selectedRequest.applicantName}
                </p>
                <p className="text-xs text-gs-muted break-all">{selectedRequest.applicantEmail}</p>
                <p className="text-xs text-gs-muted mt-1">
                  {t('admin.stewards.originLabel')}{' '}
                  <span className="text-gs-text font-medium">{selectedRequest.applicantOriginPlace}</span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gs-success-bg text-gs-success-fg text-xs font-semibold self-start">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('admin.stewards.verifiedEmail')}
              </span>
            </div>
          </div>

          {/* Request Details Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              {t('admin.stewards.detailsHeading')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-gs-muted">{t('admin.stewards.requestTypeLabel')}</p>
                <p className="font-semibold text-gs-text">
                  {selectedRequest.requestKind === 'join_steward'
                    ? t('admin.stewards.requestTypeJoin')
                    : t('admin.stewards.requestTypeStart')}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">{t('admin.communities.fieldKind')}</p>
                <p className="font-semibold text-gs-text">
                  {formatKindLabel(selectedRequest.communityKind)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">{t('admin.communities.fieldName')}</p>
                <p className="font-semibold text-gs-text break-words">
                  {selectedRequest.communityName}
                </p>
              </div>
              <div>
                <p className="text-xs text-gs-muted">{t('admin.stewards.placeLabel')}</p>
                <p className="font-semibold text-gs-text break-words">
                  {selectedRequest.placeName}
                </p>
              </div>
            </div>
            <div className="pt-2 border-t border-gs-border">
              <p className="text-xs text-gs-muted mb-1">{t('admin.stewards.whyStewardLabel')}</p>
              <p className="text-sm text-gs-text whitespace-pre-wrap break-words leading-relaxed">
                {selectedRequest.reason}
              </p>
            </div>
          </div>

          {/* Evidence Files Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              {t('admin.stewards.proofDocsHeading', { count: selectedRequest.evidenceFiles.length })}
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
                        {file.uploadedAtIso
                          ? ` · ${t('admin.stewards.uploadedDate', { date: formatShortDate(file.uploadedAtIso) })}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === `ev_${file.id}`}
                    onClick={() => void handleOpenEvidence(selectedRequest.id, file.id, file.fileName)}
                    className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-green-tint hover:text-gs-green shrink-0 disabled:opacity-60"
                  >
                    {busyKey === `ev_${file.id}` ? t('admin.stewards.opening') : t('admin.stewards.open')}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Referees Card */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              {t('admin.stewards.refereesHeading')}
            </h3>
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
                        { id: 'not_contacted' as const, label: t('admin.stewards.refNotContacted') },
                        { id: 'confirmed' as const, label: t('admin.stewards.refConfirmed') },
                        { id: 'unconfirmed' as const, label: t('admin.stewards.refUnconfirmed') },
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
              <h3 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                {t('admin.stewards.decisionHeading')}
              </h3>
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  {t('admin.stewards.messageLabel')}
                </label>
                <textarea
                  rows={3}
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  placeholder={t('admin.stewards.messagePlaceholder')}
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
                  <span>{t('admin.stewards.activateOnApproveLabel')}</span>
                </label>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('approve')}
                  className="min-h-11 px-5 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  {busyKey === 'decide_approve'
                    ? t('admin.stewards.approving')
                    : t('admin.stewards.approve')}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('needs_info')}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-bg disabled:opacity-60"
                >
                  {busyKey === 'decide_needs_info'
                    ? t('admin.stewards.sending')
                    : t('admin.stewards.askMoreInfo')}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => void handleDecision('decline')}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-error-fg bg-gs-surface text-gs-error-fg text-sm font-semibold hover:bg-gs-error-bg disabled:opacity-60"
                >
                  {busyKey === 'decide_decline'
                    ? t('admin.stewards.declining')
                    : t('admin.stewards.decline')}
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                {t('admin.stewards.recordedDecision')}
              </p>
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
        <div className="space-y-3">
          <form
            onSubmit={handleSendStewardInvite}
            className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-4"
          >
            <div className="border-b border-gs-border pb-3">
              <h2 className="text-[15px] font-bold text-gs-text">{t('admin.stewards.inviteHeading')}</h2>
              <p className="text-xs text-gs-muted mt-0.5">{t('admin.stewards.inviteSubtitle')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  {t('admin.stewards.emailLabel')}
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder={t('admin.stewards.emailPlaceholder')}
                  className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1.5">
                  {t('admin.stewards.communityLabel')}
                </label>
                <select
                  required
                  value={inviteCommunityId}
                  onChange={(e) => setInviteCommunityId(e.target.value)}
                  className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="">{t('admin.stewards.chooseCommunity')}</option>
                  {communities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {t('admin.stewards.communityOption', {
                        name: c.name,
                        status:
                          c.status === 'active'
                            ? t('admin.communities.statusActive')
                            : t('admin.communities.statusPending'),
                        count: c.stewardCount,
                      })}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gs-text mb-1.5">
                {t('admin.stewards.roleLabel')}
              </label>
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as 'steward' | 'founding_steward' | 'elder_advisor')
                }
                className="w-full sm:w-72 min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="steward">{t('admin.stewards.roleSteward')}</option>
                <option value="founding_steward">{t('admin.stewards.roleFounding')}</option>
                <option value="elder_advisor">{t('admin.stewards.roleElder')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gs-text mb-1.5">
                {t('admin.stewards.optionalMessageLabel')}
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={inviteMessage}
                onChange={(e) => setInviteMessage(e.target.value)}
                placeholder={t('admin.stewards.optionalMessagePlaceholder')}
                className="w-full px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 text-xs text-gs-muted flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-gs-green shrink-0 mt-0.5" />
              <span>{t('admin.stewards.dualStewardNote')}</span>
            </div>

            <button
              type="submit"
              disabled={busyKey === 'send_invite' || communities.length === 0}
              className="min-h-11 px-6 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60 inline-flex items-center gap-2"
            >
              <Mail className="w-4 h-4" />
              <span>
                {busyKey === 'send_invite'
                  ? t('admin.stewards.sendingInvite')
                  : t('admin.stewards.sendInvite')}
              </span>
            </button>
          </form>

          {/* Sent Steward Invitations */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
            <h3 className="text-[15px] font-bold text-gs-text">
              {t('admin.stewards.sentInvitesHeading', { count: invites.length })}
            </h3>
            {invites.length === 0 ? (
              <p className="text-sm text-gs-muted py-4">{t('admin.stewards.noInvitesYet')}</p>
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
                            ? t('admin.stewards.inviteWaiting')
                            : inv.status === 'accepted'
                              ? t('admin.stewards.inviteAccepted')
                              : inv.status === 'declined'
                                ? t('admin.stewards.inviteDeclined')
                                : t('admin.stewards.inviteRevoked')}
                        </span>
                      </div>
                      <p className="text-xs text-gs-muted break-words">
                        {inv.communityName} · {formatStewardRoleLabel(inv.role)}
                        {inv.createdAt
                          ? ` · ${t('admin.stewards.sentDate', { date: formatShortDate(inv.createdAt) })}`
                          : ''}
                      </p>
                    </div>
                    {inv.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyKey === `revoke_${inv.id}`}
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="min-h-11 px-4 py-2 rounded-full border border-gs-error-fg bg-gs-surface text-gs-error-fg text-xs font-semibold hover:bg-gs-error-bg shrink-0 disabled:opacity-60"
                      >
                        {busyKey === `revoke_${inv.id}`
                          ? t('admin.stewards.revoking')
                          : t('admin.stewards.revoke')}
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
        <div className="space-y-3">
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-bold text-gs-text">{t('admin.stewards.rostersHeading')}</h2>
                <p className="text-xs text-gs-muted mt-0.5">{t('admin.stewards.rostersSubtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateCommunity((v) => !v)}
                className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {showCreateCommunity
                    ? t('admin.stewards.closeForm')
                    : t('admin.communities.createFull')}
                </span>
              </button>
            </div>

            {showCreateCommunity && (
              <form
                onSubmit={handleCreateCommunity}
                className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
              >
                <p className="text-sm font-bold text-gs-text">{t('admin.stewards.createNewHeading')}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldKind')}
                    </label>
                    <select
                      value={newCommKind}
                      onChange={(e) => setNewCommKind(e.target.value as Release2CommunityKind)}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    >
                      <option value="village">{t('admin.communities.kindCommunity')}</option>
                      <option value="clan">{t('admin.communities.kindClan')}</option>
                      <option value="association">{t('admin.communities.kindAssociation')}</option>
                      <option value="other">{t('admin.communities.kindOther')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldName')}
                    </label>
                    <input
                      type="text"
                      required
                      value={newCommName}
                      onChange={(e) => setNewCommName(e.target.value)}
                      placeholder={t('admin.stewards.nameExample')}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldCountry')}
                    </label>
                    <input
                      type="text"
                      required
                      value={newCommCountry}
                      onChange={(e) => setNewCommCountry(e.target.value)}
                      placeholder={t('admin.stewards.countryExample')}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldRegion')}
                    </label>
                    <input
                      type="text"
                      value={newCommRegion}
                      onChange={(e) => setNewCommRegion(e.target.value)}
                      placeholder={t('admin.stewards.regionExample')}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldDistrict')}
                    </label>
                    <input
                      type="text"
                      value={newCommDistrict}
                      onChange={(e) => setNewCommDistrict(e.target.value)}
                      placeholder={t('admin.stewards.districtExample')}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      {t('admin.communities.fieldVillage')}
                    </label>
                    <input
                      type="text"
                      value={newCommVillage}
                      onChange={(e) => setNewCommVillage(e.target.value)}
                      placeholder={t('admin.stewards.villageExample')}
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    {t('admin.communities.fieldDescription')}
                  </label>
                  <textarea
                    rows={2}
                    value={newCommDesc}
                    onChange={(e) => setNewCommDesc(e.target.value)}
                    placeholder={t('admin.stewards.descExample')}
                    className="w-full px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    {t('admin.communities.fieldRules')}
                  </label>
                  <textarea
                    rows={2}
                    value={newCommRules}
                    onChange={(e) => setNewCommRules(e.target.value)}
                    placeholder={t('admin.stewards.rulesExample')}
                    className="w-full px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={busyKey === 'create_comm'}
                    className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                  >
                    {busyKey === 'create_comm'
                      ? t('admin.communities.creating')
                      : t('admin.stewards.createAsPending')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateCommunity(false)}
                    className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}

            {communities.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-8 text-center space-y-2">
                <Building2 className="w-8 h-8 text-gs-muted mx-auto" />
                <p className="text-sm font-semibold text-gs-text">
                  {t('admin.stewards.noCommunitiesYet')}
                </p>
                <p className="text-xs text-gs-muted">{t('admin.stewards.noCommunitiesHint')}</p>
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
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gs-green-tint text-gs-green">
                                <BadgeCheck className="w-3.5 h-3.5" />
                                {t('admin.stewards.verifiedByGeoSmart')}
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                comm.status === 'active'
                                  ? 'bg-gs-success-bg text-gs-success-fg'
                                  : 'bg-gs-warning-bg text-gs-warning-fg'
                              }`}
                            >
                              {comm.status === 'active'
                                ? t('admin.communities.statusActive')
                                : t('admin.communities.statusPending')}
                            </span>
                          </div>
                          <p className="text-xs text-gs-muted break-words">
                            {[comm.village, comm.district, comm.region, comm.country]
                              .filter(Boolean)
                              .join(', ')}{' '}
                            ·{' '}
                            {t('admin.stewards.vettedStewardCount', {
                              count: comm.stewardCount,
                              stewardWord:
                                comm.stewardCount === 1
                                  ? t('admin.stewards.stewardSingular')
                                  : t('admin.stewards.stewardPlural'),
                            })}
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
                              {busyKey === `activate_${comm.id}`
                                ? t('admin.communities.activating')
                                : t('admin.communities.activate')}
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
                            {t('admin.stewards.inviteStewardShort')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleCommunityStewards(comm.id)}
                            className="min-h-11 px-3.5 py-2 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface inline-flex items-center gap-1.5"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>
                              {isExpanded
                                ? t('admin.stewards.hideStewards')
                                : t('admin.stewards.stewardsButton')}
                            </span>
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-gs-text">
                              {t('admin.stewards.rosterActiveCount', {
                                count: stews.filter((s) => s.status === 'active').length,
                              })}
                            </p>
                            <input
                              type="text"
                              value={stewardActionReason}
                              onChange={(e) => setStewardActionReason(e.target.value)}
                              placeholder={t('admin.stewards.rosterReasonPlaceholder')}
                              className="sm:w-72 min-h-11 px-3 py-1.5 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl"
                            />
                          </div>
                          {stews.length === 0 ? (
                            <p className="text-xs text-gs-muted">
                              {t('admin.stewards.noStewardsRoster')}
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
                                        · {formatStewardRoleLabel(s.role)}
                                      </span>
                                      {s.vettedByAdminUid && s.status === 'active' && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gs-green-tint text-gs-green">
                                          <UserCheck className="w-3 h-3" />
                                          {t('admin.stewards.vettedStewardBadge')}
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
                                        ? t('admin.stewards.vettedDate', {
                                            date: formatShortDate(s.vettedAtIso),
                                          })
                                        : s.appointedAtIso
                                          ? t('admin.stewards.appointedDate', {
                                              date: formatShortDate(s.appointedAtIso),
                                            })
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
                                        {t('admin.stewards.handOver')}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(busyKey)}
                                        onClick={() => void handleAdminStewardChange(comm.id, s, 'remove')}
                                        className="min-h-11 px-3 py-1.5 rounded-full border border-gs-error-fg bg-gs-surface text-xs font-semibold text-gs-error-fg hover:bg-gs-error-bg inline-flex items-center gap-1 disabled:opacity-60"
                                      >
                                        <UserMinus className="w-3.5 h-3.5" />
                                        <span>{t('admin.stewards.remove')}</span>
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
          aria-label={t('admin.stewards.previewAria')}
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
                  {t('admin.stewards.download')}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(previewDoc.url);
                    setPreviewDoc(null);
                  }}
                  aria-label={t('admin.stewards.closePreviewAria')}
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
      {/* Request Status Filter Bottom Sheet */}
      {queueFiltersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="steward-queue-filters-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => setQueueFiltersOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3 id="steward-queue-filters-title" className="text-base font-bold text-gs-text">
                {t('admin.stewards.filtersSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setQueueFiltersOpen(false)}
                aria-label={t('admin.stewards.filtersCloseAria')}
                className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5">
              {queueFilterOptions.map((opt) => {
                const selected = queueFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setQueueFilter(opt.id);
                      setQueueFiltersOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                      selected
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>
                      {opt.label}
                      {opt.count > 0 ? ` (${opt.count})` : ''}
                    </span>
                    {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
