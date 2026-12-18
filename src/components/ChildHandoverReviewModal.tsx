import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { ChildProfileRecord } from '../types.ts';
import { familyGenderOptions } from '../lib/family-relationships.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { completeChildHandoverReviewFs } from '../lib/firestore-repo.ts';
import { UserAvatar } from './UserAvatar.tsx';

interface ChildHandoverReviewModalProps {
  isOpen: boolean;
  profile: ChildProfileRecord | null;
  uid: string;
  viewerNameLookup?: Record<string, string>;
  onCompleted: () => Promise<void> | void;
  onClose?: () => void;
}

export const ChildHandoverReviewModal: React.FC<ChildHandoverReviewModalProps> = ({
  isOpen,
  profile,
  uid,
  viewerNameLookup = {},
  onCompleted,
  onClose,
}) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('unspecified');
  const [originPlaceName, setOriginPlaceName] = useState('');
  const [originPlaceCountry, setOriginPlaceCountry] = useState('');
  const [approvedViewerUids, setApprovedViewerUids] = useState<string[]>([]);
  const [copyToPrivateProfile, setCopyToPrivateProfile] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !profile) return;
    setFirstName(profile.firstName || '');
    setLastName(profile.lastName || '');
    setBirthDate(profile.birthDate || '');
    setGender(profile.gender || 'unspecified');
    setOriginPlaceName(profile.originPlaceName || '');
    setOriginPlaceCountry(profile.originPlaceCountry || '');
    setApprovedViewerUids(profile.approvedCloseFamilyUids || []);
    setCopyToPrivateProfile(true);
    setConfirmDelete(false);
    setErrorMsg(null);
  }, [isOpen, profile]);

  if (!isOpen || !profile) return null;

  const toggleViewer = (viewerUid: string) => {
    setApprovedViewerUids((prev) =>
      prev.includes(viewerUid)
        ? prev.filter((id) => id !== viewerUid)
        : [...prev, viewerUid],
    );
  };

  const handleKeepReviewed = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      await completeChildHandoverReviewFs(uid, profile.id, {
        action: 'keep',
        firstName: firstName.trim() || profile.firstName,
        lastName: lastName.trim(),
        birthDate: birthDate.trim() || profile.birthDate,
        gender,
        originPlaceName: originPlaceName.trim(),
        originPlaceCountry: originPlaceCountry.trim(),
        approvedCloseFamilyUids: approvedViewerUids,
        copyToMyPrivateProfile: copyToPrivateProfile,
      });
      await onCompleted();
      onClose?.();
    } catch (err: any) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not complete your profile review.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRecord = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await completeChildHandoverReviewFs(uid, profile.id, { action: 'delete' });
      await onCompleted();
      onClose?.();
    } catch (err: any) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not delete the childhood record.'));
    } finally {
      setBusy(false);
    }
  };

  const initialViewers = profile.approvedCloseFamilyUids || [];

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-gs-text/60 p-3 backdrop-blur-xs sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy && onClose) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="child-handover-review-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 bg-gs-green px-5 py-4 text-gs-surface sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar
              firstName={firstName || profile.firstName}
              lastName={lastName}
              avatarStyle={profile.avatarStyle}
              size="md"
              fallbackClassName="bg-gs-surface text-gs-green"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gs-on-green-label">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Age 18+ Full Control Handover</span>
              </div>
              <h2 id="child-handover-review-title" className="mt-0.5 text-base font-bold sm:text-lg text-gs-surface">
                Review Your Childhood Heritage Record
              </h2>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Review later"
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-gs-on-green-label hover:bg-gs-surface/15 hover:text-gs-surface transition"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleKeepReviewed} className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          <div className="rounded-xl border border-gs-border bg-gs-success-bg p-3.5 text-xs leading-relaxed text-gs-success-fg">
            <p className="font-bold">
              Your {profile.guardianRole} ({profile.guardianName}) handed custody of this record to you — only you control it now.
            </p>
            <p className="mt-1">
              Please review every field below, choose who (if anyone) may still view this childhood record, or delete it completely.
            </p>
          </div>

          {/* Review & edit all recorded fields */}
          <div className="space-y-3 rounded-xl border border-gs-border p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gs-text">
              1. Check &amp; Edit Your Childhood Details
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="review-first-name" className="mb-1 block text-xs font-semibold text-gs-text">
                  First Name *
                </label>
                <input
                  id="review-first-name"
                  type="text"
                  required
                  maxLength={80}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label htmlFor="review-last-name" className="mb-1 block text-xs font-semibold text-gs-text">
                  Family / Last Name
                </label>
                <input
                  id="review-last-name"
                  type="text"
                  maxLength={80}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label htmlFor="review-birth-date" className="mb-1 block text-xs font-semibold text-gs-text">
                  Birth Date *
                </label>
                <input
                  id="review-birth-date"
                  type="date"
                  required
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label htmlFor="review-gender" className="mb-1 block text-xs font-semibold text-gs-text">
                  Gender
                </label>
                <select
                  id="review-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {familyGenderOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="review-origin-name" className="mb-1 block text-xs font-semibold text-gs-text">
                  Home / Origin Village or Town
                </label>
                <input
                  id="review-origin-name"
                  type="text"
                  maxLength={120}
                  value={originPlaceName}
                  onChange={(e) => setOriginPlaceName(e.target.value)}
                  placeholder="Optional"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label htmlFor="review-origin-country" className="mb-1 block text-xs font-semibold text-gs-text">
                  Origin Country
                </label>
                <input
                  id="review-origin-country"
                  type="text"
                  maxLength={100}
                  value={originPlaceCountry}
                  onChange={(e) => setOriginPlaceCountry(e.target.value)}
                  placeholder="Optional"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-field text-gs-text px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
            </div>
          </div>

          {/* Review close family viewers */}
          <div className="space-y-3 rounded-xl border border-gs-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gs-text flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-gs-green" aria-hidden="true" />
                <span>2. Review Childhood Viewers ({approvedViewerUids.length} kept)</span>
              </h3>
              {approvedViewerUids.length > 0 && (
                <button
                  type="button"
                  onClick={() => setApprovedViewerUids([])}
                  className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-3 py-1 text-xs font-semibold text-gs-text hover:bg-gs-field transition"
                >
                  Remove all viewers
                </button>
              )}
            </div>
            {initialViewers.length === 0 ? (
              <p className="text-xs text-gs-muted">
                All childhood viewer access and former guardian access were automatically revoked when you claimed custody. Only you can view this record now.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {initialViewers.map((viewerUid) => {
                  const kept = approvedViewerUids.includes(viewerUid);
                  const display = viewerNameLookup[viewerUid] || `Relative (${viewerUid.slice(0, 6)}…)`;
                  return (
                    <label
                      key={viewerUid}
                      className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs ${
                        kept
                          ? 'border-gs-green bg-gs-green-tint font-semibold text-gs-text'
                          : 'border-gs-border bg-gs-bg text-gs-muted line-through'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={kept}
                        onChange={() => toggleViewer(viewerUid)}
                        className="h-4 w-4 accent-gs-green"
                      />
                      <span className="truncate">{display}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Copy option */}
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3.5 text-xs leading-relaxed text-gs-text">
            <input
              type="checkbox"
              checked={copyToPrivateProfile}
              onChange={(e) => setCopyToPrivateProfile(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-gs-green"
            />
            <span>
              <strong>Copy reviewed birth date &amp; origin place to my private profile</strong> (set strictly to Private by default; only adds an origin Home Place if you haven’t recorded one yet).
            </span>
          </label>

          {errorMsg && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-gs-border bg-gs-error-bg p-3 text-xs text-gs-error-fg">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-gs-error-fg" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Decision actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gs-border pt-4">
            <div>
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-gs-error-fg">Delete permanently?</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteRecord()}
                    className="min-h-11 rounded-full bg-gs-error-fg px-4 py-2 text-xs font-bold text-gs-surface hover:opacity-90 disabled:opacity-50"
                  >
                    {busy ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-xs font-semibold text-gs-text hover:bg-gs-field"
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-gs-error-fg hover:bg-gs-error-bg transition"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Delete Childhood Record</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gs-green px-5 py-2 text-sm font-semibold text-gs-surface hover:opacity-95 disabled:opacity-50 transition"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : 'Approve & Keep Reviewed Record'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
