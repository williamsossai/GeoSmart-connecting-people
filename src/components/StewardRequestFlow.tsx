import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Paperclip,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  addInfoToStewardRequestFs,
  deleteDraftStewardEvidenceFileFs,
  listMyStewardRequestsFs,
  searchCommunityDiscoveriesFs,
  submitStewardRequestFs,
  uploadStewardEvidenceFileFs,
  withdrawStewardRequestFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityDiscovery,
  StewardEvidenceFile,
  StewardRefereeRecord,
  StewardRequestCommunityKind,
  StewardRequestKind,
  StewardRequestRecord,
} from '../types.ts';

export interface StewardRequestPrefill {
  requestKind?: StewardRequestKind;
  communityKind?: StewardRequestCommunityKind;
  communityId?: string;
  communityName?: string;
  placeId?: string;
  placeName?: string;
  country?: string;
  region?: string;
  district?: string;
  village?: string;
  existingRequestId?: string;
}

interface StewardRequestFlowProps {
  prefill?: StewardRequestPrefill;
  stewardRequestsEnabled: boolean;
  onClose: () => void;
  onGoToProfile?: () => void;
  onSubmitted?: (record: StewardRequestRecord) => void;
}

function formatDateLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const StewardRequestFlow: React.FC<StewardRequestFlowProps> = ({
  prefill,
  stewardRequestsEnabled,
  onClose,
  onGoToProfile,
  onSubmitted,
}) => {
  const { currentUser, userOverview } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loadingInit, setLoadingInit] = useState(true);
  const [discoveries, setDiscoveries] = useState<CommunityDiscovery[]>([]);
  const [activeRequest, setActiveRequest] = useState<StewardRequestRecord | null>(null);
  const [viewMode, setViewMode] = useState<'form' | 'status' | 'add_info'>(
    prefill?.existingRequestId ? 'status' : 'form',
  );
  const [step, setStep] = useState<1 | 2>(1);

  // Step 1 fields
  const [requestKind, setRequestKind] = useState<StewardRequestKind>(
    prefill?.requestKind || (prefill?.communityId ? 'join_steward' : 'start_new'),
  );
  const [communityKind, setCommunityKind] = useState<StewardRequestCommunityKind>(
    prefill?.communityKind || 'community',
  );
  const [communityId, setCommunityId] = useState(prefill?.communityId || '');
  const [communityName, setCommunityName] = useState(prefill?.communityName || '');
  const [placeId] = useState(prefill?.placeId || '');
  const [placeName, setPlaceName] = useState(prefill?.placeName || '');
  const [country, setCountry] = useState(prefill?.country || '');
  const [region, setRegion] = useState(prefill?.region || '');
  const [district, setDistrict] = useState(prefill?.district || '');
  const [village, setVillage] = useState(prefill?.village || '');
  const [reason, setReason] = useState('');

  // Step 2 fields
  const [evidenceFiles, setEvidenceFiles] = useState<StewardEvidenceFile[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [ref1Name, setRef1Name] = useState('');
  const [ref1Contact, setRef1Contact] = useState('');
  const [ref2Name, setRef2Name] = useState('');
  const [ref2Contact, setRef2Contact] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);

  // Action states
  const [submitting, setSubmitting] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Eligibility: verified email AND profile with a place of origin
  const emailVerified = Boolean(currentUser?.emailVerified && currentUser?.email);
  const originPlaceSummary = useMemo(() => {
    const places = (userOverview?.places || []) as Array<{
      isPrimaryHome?: boolean;
      placeType?: string;
      name?: string;
      village?: string;
      district?: string;
      region?: string;
      country?: string;
    }>;
    const primary =
      places.find((p) => p.isPrimaryHome) ||
      places.find((p) => p.placeType === 'origin') ||
      places[0];
    if (primary) {
      const parts = [primary.name || primary.village, primary.district, primary.region, primary.country].filter(
        Boolean,
      );
      if (parts.length > 0) return parts.join(', ');
    }
    const profileOrigin = (userOverview?.user as { originPlace?: string } | undefined)?.originPlace;
    return typeof profileOrigin === 'string' ? profileOrigin.trim() : '';
  }, [userOverview]);

  const applicantDisplayName = useMemo(() => {
    const u = userOverview?.user as
      | { displayName?: string; firstName?: string; lastName?: string }
      | undefined;
    const combined = [u?.firstName, u?.lastName].filter(Boolean).join(' ').trim();
    return u?.displayName || combined || currentUser?.displayName || 'Member';
  }, [userOverview, currentUser]);

  const isEligible = emailVerified && Boolean(originPlaceSummary);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!currentUser?.uid) {
        setLoadingInit(false);
        return;
      }
      try {
        const [myReqs, allComms] = await Promise.all([
          listMyStewardRequestsFs(currentUser.uid),
          searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
        ]);
        if (!active) return;
        setDiscoveries(allComms);

        if (prefill?.existingRequestId) {
          const hit = myReqs.find((r) => r.id === prefill.existingRequestId) || null;
          if (hit) {
            setActiveRequest(hit);
            setViewMode('status');
          }
        } else if (prefill?.communityId) {
          const existingForComm = myReqs.find(
            (r) =>
              r.communityId === prefill.communityId &&
              (r.status === 'pending' || r.status === 'needs_info'),
          );
          if (existingForComm) {
            setActiveRequest(existingForComm);
            setViewMode('status');
          }
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [currentUser?.uid, prefill?.existingRequestId, prefill?.communityId]);

  const matchingExistingCommunity = useMemo(() => {
    if (requestKind !== 'start_new') return null;
    const qPlace = (village || placeName).trim().toLowerCase();
    const qName = communityName.trim().toLowerCase();
    if (!qPlace && !qName) return null;
    return (
      discoveries.find((c) => {
        const cn = c.name.trim().toLowerCase();
        const cv = (c.village || '').trim().toLowerCase();
        return (qName && cn === qName) || (qPlace && (cv === qPlace || cn === qPlace));
      }) || null
    );
  }, [requestKind, discoveries, village, placeName, communityName]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (evidenceFiles.length >= 5) {
      setErrorMsg('You can attach up to 5 proof documents.');
      return;
    }
    setUploadingFile(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadStewardEvidenceFileFs(file);
      setEvidenceFiles((prev) => [...prev, uploaded]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not upload this document.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleRemoveFile = async (file: StewardEvidenceFile) => {
    setEvidenceFiles((prev) => prev.filter((f) => f.id !== file.id));
    if (viewMode === 'form') {
      await deleteDraftStewardEvidenceFileFs(file.storagePath);
    }
  };

  const handleNextStep = () => {
    setErrorMsg(null);
    if (requestKind === 'join_steward' && !communityId) {
      setErrorMsg('Choose the community you want to steward.');
      return;
    }
    if (!communityName.trim()) {
      setErrorMsg('Enter the community name.');
      return;
    }
    if (!placeName.trim()) {
      setErrorMsg('Enter the place for this community.');
      return;
    }
    if (reason.trim().length < 10) {
      setErrorMsg('Tell us why you are the right steward (at least 10 characters).');
      return;
    }
    setStep(2);
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (evidenceFiles.length < 1) {
      setErrorMsg('Upload at least one proof document.');
      return;
    }
    if (!ref1Name.trim() || ref1Contact.trim().length < 3 || !ref2Name.trim() || ref2Contact.trim().length < 3) {
      setErrorMsg('Enter a name and phone number or email for both referees.');
      return;
    }
    if (!declarationAccepted) {
      setErrorMsg('Tick the declaration box before sending your request.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitStewardRequestFs({
        requestKind,
        communityKind,
        communityId: requestKind === 'join_steward' ? communityId : '',
        communityName: communityName.trim(),
        placeId,
        placeName: placeName.trim(),
        country: country.trim(),
        region: region.trim(),
        district: district.trim(),
        village: village.trim(),
        reason: reason.trim(),
        evidenceFiles,
        referees: [
          { name: ref1Name.trim(), contact: ref1Contact.trim() },
          { name: ref2Name.trim(), contact: ref2Contact.trim() },
        ],
        declarationAccepted: true,
        applicantName: applicantDisplayName,
        applicantOriginPlace: originPlaceSummary,
        duplicateWarningCommunityId: matchingExistingCommunity?.communityId || '',
      });
      setActiveRequest(created);
      setViewMode('status');
      setNoticeMsg('Your request has been sent for review.');
      onSubmitted?.(created);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send your request right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartAddInfo = () => {
    if (!activeRequest) return;
    setReason(activeRequest.reason);
    setEvidenceFiles(activeRequest.evidenceFiles);
    setRef1Name(activeRequest.referees[0]?.name || '');
    setRef1Contact(activeRequest.referees[0]?.contact || '');
    setRef2Name(activeRequest.referees[1]?.name || '');
    setRef2Contact(activeRequest.referees[1]?.contact || '');
    setErrorMsg(null);
    setNoticeMsg(null);
    setViewMode('add_info');
  };

  const handleSaveAddedInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRequest) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const updatedReferees: StewardRefereeRecord[] = [
        {
          name: ref1Name.trim(),
          contact: ref1Contact.trim(),
          status: activeRequest.referees[0]?.status || 'not_contacted',
        },
        {
          name: ref2Name.trim(),
          contact: ref2Contact.trim(),
          status: activeRequest.referees[1]?.status || 'not_contacted',
        },
      ];
      await addInfoToStewardRequestFs(activeRequest.id, {
        reason: reason.trim(),
        evidenceFiles,
        referees: updatedReferees,
      });
      const refreshed = currentUser?.uid
        ? (await listMyStewardRequestsFs(currentUser.uid)).find((r) => r.id === activeRequest.id)
        : null;
      if (refreshed) {
        setActiveRequest(refreshed);
      } else {
        setActiveRequest({
          ...activeRequest,
          reason: reason.trim(),
          evidenceFiles,
          referees: updatedReferees,
          status: 'pending',
        });
      }
      setNoticeMsg('Your extra information has been sent back to the reviewers.');
      setViewMode('status');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save your updated details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!activeRequest) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await withdrawStewardRequestFs(activeRequest.id);
      setActiveRequest({
        ...activeRequest,
        status: 'withdrawn',
        timeline: [
          ...activeRequest.timeline,
          { label: 'Request withdrawn', atIso: new Date().toISOString() },
        ],
      });
      setConfirmWithdraw(false);
      setNoticeMsg('Your request has been withdrawn.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not withdraw your request.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusMeta = useMemo(() => {
    switch (activeRequest?.status) {
      case 'needs_info':
        return {
          label: 'More information needed',
          bg: 'bg-gs-warning-bg text-gs-warning-fg',
          icon: AlertTriangle,
        };
      case 'approved':
        return {
          label: 'Approved',
          bg: 'bg-gs-success-bg text-gs-success-fg',
          icon: CheckCircle2,
        };
      case 'declined':
        return {
          label: 'Declined',
          bg: 'bg-gs-error-bg text-gs-error-fg',
          icon: XCircle,
        };
      case 'withdrawn':
        return {
          label: 'Withdrawn',
          bg: 'bg-gs-bg text-gs-muted border border-gs-border',
          icon: XCircle,
        };
      default:
        return {
          label: 'Pending',
          bg: 'bg-gs-warning-bg text-gs-warning-fg',
          icon: Clock,
        };
    }
  }, [activeRequest?.status]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Start or steward a community"
      className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto"
    >
      <div className="bg-gs-bg w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl border border-gs-border max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top bar */}
        <div className="bg-gs-surface border-b border-gs-border px-4 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {viewMode === 'form' && step === 2 && (
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setErrorMsg(null);
                }}
                aria-label="Back to step 1"
                className="min-h-11 min-w-11 -ml-2 rounded-full flex items-center justify-center text-gs-text hover:bg-gs-bg shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <h2 className="text-base font-bold text-gs-text truncate">
              {viewMode === 'status'
                ? 'Your request'
                : viewMode === 'add_info'
                  ? 'Add information'
                  : 'Start or steward a community'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-11 min-w-11 rounded-full flex items-center justify-center text-gs-text hover:bg-gs-bg shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {noticeMsg && (
            <div className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loadingInit ? (
            <p className="text-sm text-gs-muted py-10 text-center">Loading…</p>
          ) : viewMode === 'form' && !stewardRequestsEnabled ? (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 space-y-3 text-center">
              <ShieldCheck className="w-8 h-8 text-gs-muted mx-auto" />
              <p className="text-sm font-bold text-gs-text">Community requests are not open yet</p>
              <p className="text-xs text-gs-muted">
                During the pilot, platform administrators create communities and invite stewards directly.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-sm font-semibold"
              >
                Close
              </button>
            </div>
          ) : viewMode === 'form' && !isEligible ? (
            /* Eligibility Gate */
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 space-y-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-gs-warning-fg shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-gs-text">
                    Finish setting up your profile first
                  </p>
                  <p className="text-xs text-gs-muted">
                    To apply as a community steward, you need both of the following:
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 flex items-center gap-2.5 text-xs">
                  {emailVerified ? (
                    <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-gs-error-fg shrink-0" />
                  )}
                  <span className="text-gs-text font-medium">
                    {emailVerified
                      ? 'Verified email address'
                      : 'Verify your email address before applying'}
                  </span>
                </div>
                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 flex items-center gap-2.5 text-xs">
                  {originPlaceSummary ? (
                    <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-gs-error-fg shrink-0" />
                  )}
                  <span className="text-gs-text font-medium">
                    {originPlaceSummary
                      ? `Place of origin added (${originPlaceSummary})`
                      : 'Add your place of origin on your profile'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {!originPlaceSummary && onGoToProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToProfile();
                    }}
                    className="min-h-11 px-5 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold"
                  >
                    Add place of origin
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold"
                >
                  Close
                </button>
              </div>
            </div>
          ) : viewMode === 'status' && activeRequest ? (
            /* ============================================================
               APPLICANT STATUS SCREEN ("Your request")
               ============================================================ */
            <div className="space-y-4">
              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-gs-text break-words">
                      {activeRequest.communityName}
                    </p>
                    <p className="text-xs text-gs-muted break-words">{activeRequest.placeName}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${statusMeta.bg}`}
                  >
                    <statusMeta.icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{statusMeta.label}</span>
                  </span>
                </div>

                {/* Short 3-step timeline */}
                <div className="pt-3 border-t border-gs-border space-y-3">
                  {[
                    {
                      title: 'Request sent',
                      done: true,
                      subtitle: formatDateLabel(activeRequest.createdAt) || 'Sent',
                    },
                    {
                      title: 'In review',
                      done: activeRequest.status !== 'withdrawn',
                      subtitle:
                        activeRequest.status === 'needs_info'
                          ? 'Reviewers asked for more information'
                          : activeRequest.status === 'pending'
                            ? 'A GeoSmart administrator is reviewing your details'
                            : 'Review completed',
                    },
                    {
                      title: 'Decision',
                      done:
                        activeRequest.status === 'approved' ||
                        activeRequest.status === 'declined' ||
                        activeRequest.status === 'withdrawn',
                      subtitle:
                        activeRequest.status === 'approved'
                          ? `Approved ${formatDateLabel(activeRequest.decidedAtIso)}`
                          : activeRequest.status === 'declined'
                            ? `Declined ${formatDateLabel(activeRequest.decidedAtIso)}`
                            : activeRequest.status === 'withdrawn'
                              ? 'Withdrawn by you'
                              : 'Waiting for decision',
                    },
                  ].map((item, idx) => (
                    <div key={item.title} className="flex items-start gap-3">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                          item.done
                            ? 'bg-gs-green text-gs-surface'
                            : 'bg-gs-bg text-gs-muted border border-gs-border'
                        }`}
                      >
                        {idx + 1}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gs-text">{item.title}</p>
                        <p className="text-xs text-gs-muted break-words">{item.subtitle}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {activeRequest.reviewerMessage && (
                <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                    Message from reviewer
                  </p>
                  <p className="text-sm text-gs-text whitespace-pre-wrap break-words leading-relaxed">
                    {activeRequest.reviewerMessage}
                  </p>
                </div>
              )}

              <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
                {activeRequest.status === 'needs_info' && (
                  <button
                    type="button"
                    onClick={handleStartAddInfo}
                    className="min-h-11 px-5 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95"
                  >
                    Add information
                  </button>
                )}

                {(activeRequest.status === 'pending' || activeRequest.status === 'needs_info') &&
                  !confirmWithdraw && (
                    <button
                      type="button"
                      onClick={() => setConfirmWithdraw(true)}
                      className="min-h-11 px-5 py-2.5 rounded-full border border-gs-error-fg bg-gs-surface text-gs-error-fg text-sm font-semibold hover:bg-gs-error-bg"
                    >
                      Withdraw request
                    </button>
                  )}
              </div>

              {confirmWithdraw && (
                <div className="rounded-2xl border border-gs-border bg-gs-error-bg p-4 space-y-3">
                  <p className="text-xs font-semibold text-gs-error-fg">
                    Withdraw your steward request for {activeRequest.communityName}? You can apply again later if needed.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleWithdraw()}
                      className="min-h-11 px-4 py-2 rounded-full bg-gs-error-fg text-gs-surface text-xs font-semibold disabled:opacity-60"
                    >
                      {submitting ? 'Withdrawing…' : 'Yes, withdraw request'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWithdraw(false)}
                      className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-gs-text text-xs font-semibold"
                    >
                      Keep request
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : viewMode === 'add_info' && activeRequest ? (
            /* ============================================================
               ADD INFORMATION MODE (when reviewer asked for more info)
               ============================================================ */
            <form onSubmit={handleSaveAddedInfo} className="space-y-4">
              {activeRequest.reviewerMessage && (
                <div className="rounded-xl border border-gs-border bg-gs-warning-bg p-3.5 text-xs text-gs-warning-fg space-y-1">
                  <p className="font-bold">Reviewer asked:</p>
                  <p className="break-words">{activeRequest.reviewerMessage}</p>
                </div>
              )}

              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1.5">
                    Why you are the right steward
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </div>

                {/* Proof documents */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-gs-text">Proof documents</p>
                  {evidenceFiles.map((file) => (
                    <div
                      key={file.id}
                      className="rounded-xl border border-gs-border bg-gs-bg px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-gs-green shrink-0" />
                        <span className="text-xs font-medium text-gs-text truncate">
                          {file.fileName}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveFile(file)}
                        aria-label={`Remove ${file.fileName}`}
                        className="min-h-11 min-w-11 rounded-full flex items-center justify-center text-gs-error-fg hover:bg-gs-error-bg shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingFile || evidenceFiles.length >= 5}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    <Paperclip className="w-4 h-4" />
                    <span>{uploadingFile ? 'Uploading…' : 'Add a document'}</span>
                  </button>
                </div>

                {/* Referees */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gs-text">Referee 1</p>
                    <input
                      type="text"
                      required
                      value={ref1Name}
                      onChange={(e) => setRef1Name(e.target.value)}
                      placeholder="Full name"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      value={ref1Contact}
                      onChange={(e) => setRef1Contact(e.target.value)}
                      placeholder="Phone number or email"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gs-text">Referee 2</p>
                    <input
                      type="text"
                      required
                      value={ref2Name}
                      onChange={(e) => setRef2Name(e.target.value)}
                      placeholder="Full name"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      value={ref2Contact}
                      onChange={(e) => setRef2Contact(e.target.value)}
                      placeholder="Phone number or email"
                      className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={submitting || uploadingFile}
                  className="min-h-11 px-6 py-2.5 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60"
                >
                  {submitting ? 'Sending…' : 'Send updated details'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('status')}
                  className="min-h-11 px-5 py-2.5 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : step === 1 ? (
            /* ============================================================
               STEP 1 OF 2: DETAILS
               ============================================================ */
            <div className="space-y-4">
              {/* Step progress */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-gs-muted">
                  <span>Step 1 of 2</span>
                  <span>Community details</span>
                </div>
                <div className="h-1.5 rounded-full bg-gs-border overflow-hidden">
                  <div className="h-full w-1/2 bg-gs-green rounded-full" />
                </div>
              </div>

              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-4">
                {/* Start a new one OR Join as a steward */}
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'start_new' as const, label: 'Start a new one' },
                      { id: 'join_steward' as const, label: 'Join as a steward' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(prefill?.communityId && opt.id === 'start_new')}
                      onClick={() => {
                        setRequestKind(opt.id);
                        setErrorMsg(null);
                      }}
                      className={`min-h-11 px-3 py-2 rounded-xl text-xs font-semibold border transition disabled:opacity-50 ${
                        requestKind === opt.id
                          ? 'bg-gs-green-soft text-gs-green border-gs-green'
                          : 'bg-gs-bg text-gs-text border-gs-border'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {requestKind === 'join_steward' && !prefill?.communityId && (
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1.5">
                      Choose community
                    </label>
                    <select
                      value={communityId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setCommunityId(cid);
                        const found = discoveries.find((c) => c.communityId === cid);
                        if (found) {
                          setCommunityName(found.name);
                          setPlaceName(
                            [found.village, found.district, found.region, found.country]
                              .filter(Boolean)
                              .join(', '),
                          );
                          setCountry(found.country);
                          setRegion(found.region);
                          setDistrict(found.district);
                          setVillage(found.village);
                        }
                      }}
                      className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl"
                    >
                      <option value="">Select a community…</option>
                      {discoveries.map((c) => (
                        <option key={c.communityId} value={c.communityId}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Kind chips */}
                <div>
                  <p className="text-xs font-semibold text-gs-text mb-1.5">Kind</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'community' as const, label: 'Community' },
                        { id: 'clan' as const, label: 'Clan' },
                        { id: 'association' as const, label: 'Association' },
                        { id: 'other' as const, label: 'Other' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCommunityKind(opt.id)}
                        className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition ${
                          communityKind === opt.id
                            ? 'bg-gs-green text-gs-surface border-gs-green'
                            : 'bg-gs-bg text-gs-text border-gs-border'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Community Name */}
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1.5">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={Boolean(prefill?.communityId && requestKind === 'join_steward')}
                    value={communityName}
                    onChange={(e) => setCommunityName(e.target.value)}
                    placeholder="e.g. Aboh Town Community"
                    className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green read-only:opacity-80"
                  />
                </div>

                {/* Place */}
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1.5">
                    Place
                  </label>
                  <input
                    type="text"
                    required
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="Town or village, state, country"
                    className="w-full min-h-11 px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </div>

                {matchingExistingCommunity && (
                  <div className="rounded-xl border border-gs-border bg-gs-warning-bg p-3.5 text-xs text-gs-warning-fg space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p>
                        A community already exists for{' '}
                        <strong>{matchingExistingCommunity.village || matchingExistingCommunity.name}</strong>{' '}
                        ({matchingExistingCommunity.name}).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRequestKind('join_steward');
                        setCommunityId(matchingExistingCommunity.communityId);
                        setCommunityName(matchingExistingCommunity.name);
                      }}
                      className="min-h-11 px-3.5 py-1.5 rounded-full bg-gs-surface border border-gs-border text-gs-text font-semibold text-xs"
                    >
                      Ask to join {matchingExistingCommunity.name} as a steward instead
                    </button>
                  </div>
                )}

                {/* Why you are the right steward */}
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1.5">
                    Why are you the right steward?
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Share your connection to this community and any role you hold with elders, town union, or local leaders…"
                    className="w-full px-3.5 py-2.5 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleNextStep}
                className="w-full min-h-12 px-6 py-3 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95"
              >
                Next
              </button>
            </div>
          ) : (
            /* ============================================================
               STEP 2 OF 2: PROOF, REFEREES & DECLARATION
               ============================================================ */
            <form onSubmit={handleSubmitRequest} className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-gs-muted">
                  <span>Step 2 of 2</span>
                  <span>Proof and referees</span>
                </div>
                <div className="h-1.5 rounded-full bg-gs-border overflow-hidden">
                  <div className="h-full w-full bg-gs-green rounded-full" />
                </div>
              </div>

              {/* Proof document uploader */}
              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-3">
                <div>
                  <p className="text-sm font-bold text-gs-text">Proof of your role</p>
                  <p className="text-xs text-gs-muted mt-0.5">
                    Upload at least one document (for example an appointment letter, town union registration, or signed confirmation). PDF, JPG, PNG, or WebP up to 10 MB.
                  </p>
                </div>

                {evidenceFiles.length > 0 && (
                  <div className="space-y-2">
                    {evidenceFiles.map((file) => (
                      <div
                        key={file.id}
                        className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-gs-green shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-gs-text truncate">
                              {file.fileName}
                            </p>
                            <p className="text-[11px] text-gs-muted">
                              {formatBytes(file.sizeBytes)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveFile(file)}
                          aria-label={`Remove ${file.fileName}`}
                          className="min-h-11 min-w-11 rounded-full flex items-center justify-center text-gs-error-fg hover:bg-gs-error-bg shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingFile || evidenceFiles.length >= 5}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text hover:bg-gs-surface inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <Paperclip className="w-4 h-4" />
                  <span>{uploadingFile ? 'Uploading document…' : 'Add a document'}</span>
                </button>
              </div>

              {/* Two Referees */}
              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-4">
                <div>
                  <p className="text-sm font-bold text-gs-text">Two referees</p>
                  <p className="text-xs text-gs-muted mt-0.5">
                    Give two people who know your community role and can confirm it if we contact them.
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-gs-text">Referee 1</p>
                    <input
                      type="text"
                      required
                      value={ref1Name}
                      onChange={(e) => setRef1Name(e.target.value)}
                      placeholder="Full name"
                      className="w-full min-h-11 px-3.5 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                    <input
                      type="text"
                      required
                      value={ref1Contact}
                      onChange={(e) => setRef1Contact(e.target.value)}
                      placeholder="Phone number or email"
                      className="w-full min-h-11 px-3.5 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>

                  <div className="space-y-2 pt-2 border-t border-gs-border">
                    <p className="text-xs font-semibold text-gs-text">Referee 2</p>
                    <input
                      type="text"
                      required
                      value={ref2Name}
                      onChange={(e) => setRef2Name(e.target.value)}
                      placeholder="Full name"
                      className="w-full min-h-11 px-3.5 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                    <input
                      type="text"
                      required
                      value={ref2Contact}
                      onChange={(e) => setRef2Contact(e.target.value)}
                      placeholder="Phone number or email"
                      className="w-full min-h-11 px-3.5 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                </div>
              </div>

              {/* Declaration + Privacy note */}
              <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-3">
                <label className="flex items-start gap-3 text-xs text-gs-text cursor-pointer min-h-11">
                  <input
                    type="checkbox"
                    checked={declarationAccepted}
                    onChange={(e) => setDeclarationAccepted(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-gs-green shrink-0"
                  />
                  <span className="leading-relaxed">
                    I confirm this information is true and I understand that stewards act under published community rules, with every sensitive decision logged and shared between stewards.
                  </span>
                </label>

                <div className="flex items-start gap-2 text-xs text-gs-muted pt-1 border-t border-gs-border">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-gs-green" />
                  <span>
                    Your request and proof documents are private and visible only to you and the reviewers.
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || uploadingFile}
                className="w-full min-h-12 px-6 py-3 rounded-full bg-gs-green text-gs-surface text-sm font-semibold hover:opacity-95 disabled:opacity-60"
              >
                {submitting ? 'Sending request…' : 'Send request'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
