import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Lock,
  Mail,
  Shield,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  ChildGuardianRole,
  ChildProfileRecord,
  ChildRelationshipToGuardian,
  FamilyMemberWithPerson,
} from '../types.ts';
import {
  AVATAR_BACKDROPS,
  AVATAR_CHARACTERS,
  AVATAR_FLAIRS,
  AVATAR_FRAMES,
  DEFAULT_AVATAR_STYLE,
  normalizeAvatarStyle,
  type AvatarBackdropId,
  type AvatarCharacterId,
  type AvatarFlairId,
  type AvatarFrameId,
  type AvatarStyle,
} from '../lib/avatar-presets.ts';
import {
  formatEighteenthBirthdayFriendly,
  isAtLeast18Ymd,
  isUnder18Ymd,
  isValidIsoYmd,
} from '../lib/age-utils.ts';
import { buildChildHandoverLink } from '../lib/branch-sharing.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  createChildProfileFs,
  deleteChildProfileFs,
  prepareChildHandoverFs,
  updateChildProfileFs,
} from '../lib/firestore-repo.ts';
import { familyGenderOptions, getDisplayRelationshipLabel } from '../lib/family-relationships.ts';
import { UserAvatar } from './UserAvatar.tsx';

interface ChildProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  guardianUid: string;
  editingChild?: ChildProfileRecord | null;
  connectedMembers: FamilyMemberWithPerson[];
  onSaved: () => Promise<void> | void;
}

const RELATIONSHIP_CHOICES: Array<{ value: ChildRelationshipToGuardian; label: string }> = [
  { value: 'child', label: 'Son / Daughter' },
  { value: 'grandchild', label: 'Grandchild' },
  { value: 'sibling', label: 'Younger sibling' },
  { value: 'relative', label: 'Close young relative' },
  { value: 'other', label: 'Ward / dependent' },
];

function sanitizeChildStyle(style?: AvatarStyle | null): AvatarStyle {
  const base = normalizeAvatarStyle(style || DEFAULT_AVATAR_STYLE);
  return {
    ...base,
    mode: base.mode === 'initials' ? 'initials' : 'illustrated',
  };
}

export const ChildProfileModal: React.FC<ChildProfileModalProps> = ({
  isOpen,
  onClose,
  guardianUid,
  editingChild,
  connectedMembers,
  onSaved,
}) => {
  const [guardianRole, setGuardianRole] = useState<ChildGuardianRole>('parent');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState('unspecified');
  const [relationshipToGuardian, setRelationshipToGuardian] =
    useState<ChildRelationshipToGuardian>('child');
  const [originPlaceName, setOriginPlaceName] = useState('');
  const [originPlaceCountry, setOriginPlaceCountry] = useState('');
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>({
    ...DEFAULT_AVATAR_STYLE,
    mode: 'illustrated',
  });
  const [approvedViewerUids, setApprovedViewerUids] = useState<string[]>([]);
  const [treePlacement, setTreePlacement] = useState<string>('create_node');

  // 18+ handover preparation states
  const [handoverMode, setHandoverMode] = useState<'email' | 'link'>('email');
  const [handoverEmail, setHandoverEmail] = useState('');
  const [preparingHandover, setPreparingHandover] = useState(false);
  const [handoverError, setHandoverError] = useState<string | null>(null);
  const [preparedHandoverCode, setPreparedHandoverCode] = useState<string | null>(null);
  const [copiedHandover, setCopiedHandover] = useState<'link' | 'code' | null>(null);

  // Delete confirmation state
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setHandoverError(null);
    setPreparedHandoverCode(null);
    setConfirmDelete(false);
    if (editingChild) {
      setGuardianRole(editingChild.guardianRole);
      setFirstName(editingChild.firstName || '');
      setLastName(editingChild.lastName || '');
      setBirthDate(editingChild.birthDate || '');
      setGender(editingChild.gender || 'unspecified');
      setRelationshipToGuardian(editingChild.relationshipToGuardian || 'child');
      setOriginPlaceName(editingChild.originPlaceName || '');
      setOriginPlaceCountry(editingChild.originPlaceCountry || '');
      setAvatarStyle(sanitizeChildStyle(editingChild.avatarStyle));
      setApprovedViewerUids(editingChild.approvedCloseFamilyUids || []);
      setHandoverEmail(editingChild.handoverTargetEmail || '');
      setHandoverMode(editingChild.handoverTargetEmail ? 'email' : 'link');
    } else {
      setGuardianRole('parent');
      setFirstName('');
      setLastName('');
      setBirthDate('');
      setGender('unspecified');
      setRelationshipToGuardian('child');
      setOriginPlaceName('');
      setOriginPlaceCountry('');
      setAvatarStyle({ ...DEFAULT_AVATAR_STYLE, mode: 'illustrated' });
      setApprovedViewerUids([]);
      setTreePlacement('create_node');
      setHandoverEmail('');
      setHandoverMode('email');
    }
  }, [isOpen, editingChild]);

  // Only verified connected adult relatives can be chosen as close-family viewers
  const eligibleCloseFamily = useMemo(
    () =>
      connectedMembers.filter(
        (m) =>
          Boolean(m.hasAccount && m.linkedUid) &&
          !m.isMinorChild &&
          !m.childProfileId &&
          !isUnder18Ymd(m.birthDate) &&
          m.linkedUid !== guardianUid,
      ),
    [connectedMembers, guardianUid],
  );

  // Unclaimed living adult/minor placeholders that don't yet link to a child profile
  const availablePlaceholders = useMemo(
    () =>
      connectedMembers.filter(
        (m) => m.isLiving && !m.hasAccount && !m.childProfileId && Boolean(m.memberDocId),
      ),
    [connectedMembers],
  );

  const toggleViewerUid = (uid: string) => {
    setApprovedViewerUids((prev) => {
      if (prev.includes(uid)) return prev.filter((item) => item !== uid);
      if (prev.length >= 15) return prev;
      return [...prev, uid];
    });
  };

  const isBirthDateLocked = Boolean(editingChild && editingChild.handoverStatus !== 'guardian_managed');
  const canPrepareHandover = Boolean(editingChild && isAtLeast18Ymd(editingChild.birthDate));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!firstName.trim()) {
      setErrorMsg("Enter the child's first name.");
      return;
    }
    if (!isValidIsoYmd(birthDate)) {
      setErrorMsg('Enter a valid birth date (YYYY-MM-DD).');
      return;
    }
    if (!editingChild && !isUnder18Ymd(birthDate)) {
      setErrorMsg('Child profiles are strictly for anyone under 18. Create an adult tree connection instead.');
      return;
    }

    setSaving(true);
    try {
      if (editingChild) {
        await updateChildProfileFs(guardianUid, editingChild.id, {
          guardianRole,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          ...(isBirthDateLocked ? {} : { birthDate: birthDate.trim() }),
          gender,
          relationshipToGuardian,
          originPlaceName: originPlaceName.trim(),
          originPlaceCountry: originPlaceCountry.trim(),
          avatarStyle,
          approvedCloseFamilyUids: approvedViewerUids,
        });
      } else {
        await createChildProfileFs(guardianUid, {
          guardianRole,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          birthDate: birthDate.trim(),
          gender,
          relationshipToGuardian,
          originPlaceName: originPlaceName.trim(),
          originPlaceCountry: originPlaceCountry.trim(),
          avatarStyle,
          approvedCloseFamilyUids: approvedViewerUids,
          existingMemberId:
            treePlacement !== 'create_node' && treePlacement !== 'none' ? treePlacement : undefined,
          linkToFamilyTree: treePlacement !== 'none',
        });
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not save child profile.'));
    } finally {
      setSaving(false);
    }
  };

  const handlePrepareHandover = async () => {
    if (!editingChild) return;
    setHandoverError(null);
    setPreparingHandover(true);
    try {
      const res = await prepareChildHandoverFs(guardianUid, editingChild.id, {
        shareMode: handoverMode,
        targetEmail: handoverEmail.trim() || undefined,
      });
      setPreparedHandoverCode(res.handoverCode);
      await onSaved();
    } catch (err: any) {
      setHandoverError(formatFirestoreUiError(err, 'Could not prepare 18+ handover.'));
    } finally {
      setPreparingHandover(false);
    }
  };

  const handleDelete = async () => {
    if (!editingChild) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deleteChildProfileFs(guardianUid, editingChild.id);
      await onSaved();
      onClose();
    } catch (err: any) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not delete child profile.'));
    } finally {
      setDeleting(false);
    }
  };

  const copyText = (text: string, label: 'link' | 'code') => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedHandover(label);
    setTimeout(() => setCopiedHandover(null), 2200);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gs-text/55 p-3 backdrop-blur-xs sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving && !deleting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="child-profile-modal-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between bg-gs-green px-5 py-4 text-gs-surface sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-gs-on-green-body shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-gs-on-green-label">
                Protected Under-18 Profile
              </span>
            </div>
            <h2 id="child-profile-modal-title" className="mt-0.5 text-base font-bold sm:text-lg">
              {editingChild ? `Manage ${editingChild.firstName}’s Child Profile` : 'Create Under-18 Child Profile'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close child profile dialog"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-on-green-label transition hover:bg-gs-surface/10 hover:text-gs-surface"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {/* Plain-language protection explanation */}
          <div className="rounded-xl border border-gs-border bg-gs-green-tint p-3.5 text-xs leading-relaxed text-gs-text space-y-1.5">
            <p className="font-bold text-gs-green">How this child profile is protected</p>
            <ul className="list-disc pl-4 space-y-1 text-gs-text">
              <li>Only you (parent or guardian) can create, edit, or delete this record.</li>
              <li>Limited fields only: name, birth date, relationship, heritage origin place, and illustrated/initials avatar (no photos, bios, residence city, traits, or notes).</li>
              <li>No messaging and no kin suggestions: excluded from Family Groups and suggestion inboxes.</li>
              <li>Visible only to close family members you explicitly tick below.</li>
              <li>Handed over when they turn 18 with a full review prompt so they decide what to keep or delete.</li>
            </ul>
          </div>

          {/* Guardian role & Relationship */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-xs font-semibold uppercase text-gs-muted">
                Your Role *
              </span>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-gs-border bg-gs-field p-1">
                {(['parent', 'guardian'] as const).map((role) => (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={guardianRole === role}
                    onClick={() => setGuardianRole(role)}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold capitalize transition ${
                      guardianRole === role
                        ? 'bg-gs-surface text-gs-green shadow-xs'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="child-rel-select" className="mb-1.5 block text-xs font-semibold uppercase text-gs-muted">
                Relationship to You *
              </label>
              <select
                id="child-rel-select"
                value={relationshipToGuardian}
                onChange={(e) => setRelationshipToGuardian(e.target.value as ChildRelationshipToGuardian)}
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                {RELATIONSHIP_CHOICES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Limited childhood identity fields */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="child-first-name" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                First Name *
              </label>
              <input
                id="child-first-name"
                type="text"
                required
                maxLength={80}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Child's first name"
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>
            <div>
              <label htmlFor="child-last-name" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Family / Last Name
              </label>
              <input
                id="child-last-name"
                type="text"
                maxLength={80}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Optional family name"
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="child-birth-date" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Birth Date (Under 18) *
              </label>
              <input
                id="child-birth-date"
                type="date"
                required
                disabled={isBirthDateLocked}
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green disabled:opacity-60"
              />
              {isBirthDateLocked ? (
                <p className="mt-1 text-[11px] text-gs-warning-fg">
                  Birth date is locked because 18+ handover has already been initiated.
                </p>
              ) : isValidIsoYmd(birthDate) && (
                <p className="mt-1 text-[11px] text-gs-muted">
                  {isUnder18Ymd(birthDate)
                    ? `18th birthday: ${formatEighteenthBirthdayFriendly(birthDate)}`
                    : 'Already 18 or older — eligible for full adult handover.'}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="child-gender" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Gender (Optional)
              </label>
              <select
                id="child-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                {familyGenderOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Heritage Origin Place (no residence/address allowed) */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-gs-border bg-gs-bg p-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="child-origin-name" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Home / Origin Town or Village (Optional)
              </label>
              <input
                id="child-origin-name"
                type="text"
                maxLength={120}
                value={originPlaceName}
                onChange={(e) => setOriginPlaceName(e.target.value)}
                placeholder="e.g. Enugu"
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>
            <div>
              <label htmlFor="child-origin-country" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Origin Country (Optional)
              </label>
              <input
                id="child-origin-country"
                type="text"
                maxLength={100}
                value={originPlaceCountry}
                onChange={(e) => setOriginPlaceCountry(e.target.value)}
                placeholder="e.g. Nigeria"
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>
            <p className="sm:col-span-2 text-[11px] text-gs-muted">
              Current home address or city of residence is never stored on a child profile.
            </p>
          </div>

          {/* Illustrated / Initials Avatar Picker (No Photo Uploads) */}
          <div className="space-y-3 rounded-xl border border-gs-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <UserAvatar
                  firstName={firstName || 'C'}
                  lastName={lastName}
                  avatarStyle={avatarStyle}
                  size="lg"
                />
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-gs-text flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-gs-green" />
                    <span>Illustrated or Initials Badge</span>
                  </p>
                  <p className="text-[11px] text-gs-muted">
                    Photo uploads are disabled for under-18 child profiles.
                  </p>
                </div>
              </div>
              <div className="flex rounded-lg border border-gs-border bg-gs-field p-1">
                {(['illustrated', 'initials'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAvatarStyle((prev) => ({ ...prev, mode: m }))}
                    className={`min-h-11 rounded-md px-3 text-xs font-semibold capitalize ${
                      avatarStyle.mode === m
                        ? 'bg-gs-surface text-gs-green shadow-xs'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {avatarStyle.mode === 'illustrated' && (
              <div>
                <label htmlFor="child-avatar-character" className="mb-1 block text-xs font-semibold text-gs-text">
                  Character
                </label>
                <select
                  id="child-avatar-character"
                  value={avatarStyle.character}
                  onChange={(e) =>
                    setAvatarStyle((prev) => ({
                      ...prev,
                      character: e.target.value as AvatarCharacterId,
                    }))
                  }
                  className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-xs text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {AVATAR_CHARACTERS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} — {c.tagline}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="child-avatar-backdrop" className="mb-1 block text-xs font-semibold text-gs-text">
                  Backdrop
                </label>
                <select
                  id="child-avatar-backdrop"
                  value={avatarStyle.backdrop}
                  onChange={(e) =>
                    setAvatarStyle((prev) => ({
                      ...prev,
                      backdrop: e.target.value as AvatarBackdropId,
                    }))
                  }
                  className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-2.5 py-1.5 text-xs text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {AVATAR_BACKDROPS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="child-avatar-frame" className="mb-1 block text-xs font-semibold text-gs-text">
                  Frame
                </label>
                <select
                  id="child-avatar-frame"
                  value={avatarStyle.frame}
                  onChange={(e) =>
                    setAvatarStyle((prev) => ({
                      ...prev,
                      frame: e.target.value as AvatarFrameId,
                    }))
                  }
                  className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-2.5 py-1.5 text-xs text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {AVATAR_FRAMES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="child-avatar-flair" className="mb-1 block text-xs font-semibold text-gs-text">
                  Badge Accent
                </label>
                <select
                  id="child-avatar-flair"
                  value={avatarStyle.flair}
                  onChange={(e) =>
                    setAvatarStyle((prev) => ({
                      ...prev,
                      flair: e.target.value as AvatarFlairId,
                    }))
                  }
                  className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-2.5 py-1.5 text-xs text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {AVATAR_FLAIRS.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Family Tree Link option (on creation) */}
          {!editingChild && (
            <div>
              <label htmlFor="child-tree-placement" className="mb-1 block text-xs font-semibold uppercase text-gs-muted">
                Family Tree Placeholder Link
              </label>
              <select
                id="child-tree-placement"
                value={treePlacement}
                onChange={(e) => setTreePlacement(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="create_node">Add a protected child node to my tree</option>
                <option value="none">Keep off my family tree for now</option>
                {availablePlaceholders.map((m) => (
                  <option key={m.memberDocId} value={m.memberDocId}>
                    Protect existing placeholder: {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Close Family Visibility Allowlist */}
          <div className="space-y-2.5 rounded-xl border border-gs-border p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-gs-green flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-gs-green" />
                  <span>Chosen Close Family Viewers ({approvedViewerUids.length}/15)</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-gs-muted">
                  Private by default. Only verified relatives you tick here can see this child profile (read-only).
                </p>
              </div>
            </div>

            {eligibleCloseFamily.length === 0 ? (
              <p className="rounded-lg bg-gs-bg px-3 py-2.5 text-xs text-gs-muted">
                No verified connected adult relatives are linked to your tree yet. When close relatives join GeoSmart, you can tick who may view this profile.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {eligibleCloseFamily.map((m) => {
                  const uid = m.linkedUid!;
                  const checked = approvedViewerUids.includes(uid);
                  const disabled = !checked && approvedViewerUids.length >= 15;
                  return (
                    <label
                      key={uid}
                      className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                        checked
                          ? 'border-gs-green bg-gs-green-tint text-gs-green font-semibold'
                          : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-bg'
                      } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleViewerUid(uid)}
                        className="h-4 w-4 accent-gs-green"
                      />
                      <span className="min-w-0 truncate">
                        {m.firstName} {m.lastName} · {getDisplayRelationshipLabel(m)}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 18+ Handover Section (when editing) */}
          {editingChild && (
            <div className="space-y-3 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg/70 p-4">
              <div className="flex items-start gap-2.5">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-gs-warning-fg" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gs-warning-fg">
                    Handover at Age 18
                  </h3>
                  {!canPrepareHandover ? (
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-gs-warning-fg">
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Locked until age 18 ({formatEighteenthBirthdayFriendly(editingChild.birthDate)}). On or after that date, you can transfer full custody so they review and control every field.
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-gs-warning-fg">
                      {editingChild.firstName} is now 18 or older. Prepare the handover below — once claimed, you lose guardian access and they review everything before keeping or deleting it.
                    </p>
                  )}
                </div>
              </div>

              {canPrepareHandover && (
                <div className="space-y-3 rounded-lg border border-gs-border bg-gs-surface p-3.5">
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-gs-border bg-gs-field p-1">
                    <button
                      type="button"
                      onClick={() => setHandoverMode('email')}
                      className={`min-h-11 rounded-md px-3 text-xs font-semibold ${
                        handoverMode === 'email' ? 'bg-gs-surface text-gs-green shadow-xs' : 'text-gs-muted hover:text-gs-text'
                      }`}
                    >
                      Send by Email
                    </button>
                    <button
                      type="button"
                      onClick={() => setHandoverMode('link')}
                      className={`min-h-11 rounded-md px-3 text-xs font-semibold ${
                        handoverMode === 'link' ? 'bg-gs-surface text-gs-green shadow-xs' : 'text-gs-muted hover:text-gs-text'
                      }`}
                    >
                      Secret Handover Link
                    </button>
                  </div>

                  {handoverMode === 'email' && (
                    <div>
                      <label htmlFor="child-handover-email" className="mb-1 block text-xs font-semibold text-gs-text">
                        Their Verified Adult GeoSmart Email *
                      </label>
                      <input
                        id="child-handover-email"
                        type="email"
                        maxLength={254}
                        value={handoverEmail}
                        onChange={(e) => setHandoverEmail(e.target.value)}
                        placeholder="adult-relative@example.com"
                        className="min-h-11 w-full rounded-lg border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                  )}

                  {handoverError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-gs-error-fg/25 bg-gs-error-bg p-2.5 text-xs font-medium text-gs-error-fg"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{handoverError}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={preparingHandover}
                    onClick={() => void handlePrepareHandover()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gs-warning-fg/30 bg-gs-warning-bg px-4 py-2 text-xs font-semibold text-gs-warning-fg hover:opacity-90 disabled:opacity-50"
                  >
                    <Mail className="h-4 w-4" />
                    <span>
                      {preparingHandover
                        ? 'Preparing handover...'
                        : editingChild.handoverStatus === 'ready_at_18'
                        ? 'Generate New Handover Link / Code'
                        : 'Prepare 18+ Handover'}
                    </span>
                  </button>

                  {preparedHandoverCode && (
                    <div className="space-y-2 rounded-lg border border-gs-success-fg/25 bg-gs-success-bg p-3 text-xs text-gs-success-fg">
                      <p className="font-semibold">
                        Handover ready! Share this secret code or link only with {editingChild.firstName}:
                      </p>
                      <p className="font-mono text-sm font-bold text-gs-text">
                        Code: {preparedHandoverCode}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => copyText(buildChildHandoverLink(preparedHandoverCode), 'link')}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-success-fg/30 bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-success-fg hover:bg-gs-bg"
                        >
                          {copiedHandover === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedHandover === 'link' ? 'Copied link' : 'Copy handover link'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(preparedHandoverCode, 'code')}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-success-fg/30 bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-success-fg hover:bg-gs-bg"
                        >
                          {copiedHandover === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedHandover === 'code' ? 'Copied code' : 'Copy code'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-gs-error-fg/25 bg-gs-error-bg p-3 text-xs text-gs-error-fg">
              <AlertCircle className="h-4 w-4 shrink-0 text-gs-error-fg" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gs-border pt-4">
            <div>
              {editingChild && (
                confirmDelete ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-gs-error-fg">Delete permanently?</span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                      className="min-h-11 rounded-full bg-gs-error-fg px-4 py-1.5 text-xs font-bold text-gs-surface hover:opacity-90 disabled:opacity-50"
                    >
                      {deleting ? 'Deleting...' : 'Confirm delete'}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-1.5 text-xs font-medium text-gs-text hover:bg-gs-bg"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-gs-error-fg hover:bg-gs-error-bg"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Delete child profile</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={onClose}
                className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-sm font-medium text-gs-text hover:bg-gs-bg disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="min-h-11 rounded-full bg-gs-green px-5 py-2 text-sm font-semibold text-gs-surface transition hover:opacity-95 disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingChild ? 'Save Changes' : 'Create Protected Profile'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
