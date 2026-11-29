import React, { useState, useEffect } from 'react';
import { useAuth } from './AuthContext.tsx';
import { X, User, Check, AlertCircle, Lock, Share2, Globe, Sparkles } from 'lucide-react';
import { ProfileLocationSelector } from './ProfileLocationSelector.tsx';
import type { VisibilitySetting } from '../types.ts';
import { getOfflineProfileDraft, removeOfflineProfileDraft, saveOfflineProfileDraft, type OfflineProfileValues } from '../lib/offline-vault.ts';
import { getUserOverviewFs, updateUserProfileFs } from '../lib/firestore-repo.ts';
import { UserAvatar } from './UserAvatar.tsx';
import { AvatarStudioModal } from './AvatarStudioModal.tsx';
import { normalizeAvatarStyle, type AvatarStyle } from '../lib/avatar-presets.ts';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({ isOpen, onClose }) => {
  const { currentUser, userOverview, idToken, refreshOverview } = useAuth();
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [recoveredDraft, setRecoveredDraft] = useState<Awaited<ReturnType<typeof getOfflineProfileDraft>>>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otherNames, setOtherNames] = useState('');
  const [bio, setBio] = useState('');
  const [residenceSummary, setResidenceSummary] = useState('');
  const [originSummary, setOriginSummary] = useState('');
  const [visibility, setVisibility] = useState<VisibilitySetting>('private');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>(() => normalizeAvatarStyle(null));
  const [showAvatarStudio, setShowAvatarStudio] = useState(false);

  useEffect(() => {
    if (isOpen && userOverview) {
      setFirstName(userOverview.person?.firstName || '');
      setLastName(userOverview.person?.lastName || '');
      setOtherNames(userOverview.person?.otherNames || '');
      setBio(userOverview.profile?.bio || '');
      setResidenceSummary(userOverview.profile?.currentResidenceSummary || '');
      setOriginSummary(userOverview.profile?.originSummary || '');
      setVisibility(userOverview.profile?.visibility || 'private');
      setAvatarUrl(userOverview.profile?.avatarUrl || null);
      setAvatarStyle(normalizeAvatarStyle(userOverview.profile?.avatarStyle));
      setErrorMsg(null);
      setSuccessMsg(null);
      setDraftNotice(null);
      setRecoveredDraft(null);
      setOverwriteConfirmed(false);
      let cancelled = false;
      if (currentUser?.uid) {
        void getOfflineProfileDraft(currentUser.uid).then((draft) => {
          if (cancelled || !draft) return;
          setRecoveredDraft(draft);
          setFirstName(draft.values.firstName);
          setLastName(draft.values.lastName);
          setOtherNames(draft.values.otherNames);
          setBio(draft.values.bio);
          setResidenceSummary(draft.values.currentResidenceSummary);
          setOriginSummary(draft.values.originSummary);
          setVisibility(draft.values.visibility);
          if (draft.values.avatarUrl !== undefined) setAvatarUrl(draft.values.avatarUrl || null);
          if (draft.values.avatarStyle !== undefined) setAvatarStyle(normalizeAvatarStyle(draft.values.avatarStyle));
          setDraftNotice(`Recovered an encrypted profile draft saved ${new Date(draft.savedAt).toLocaleString()}. Review it and choose Save Profile to sync when online.`);
        }).catch(() => undefined);
      }
      return () => { cancelled = true; };
    }
  }, [isOpen, userOverview, currentUser?.uid]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const values: OfflineProfileValues = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      otherNames: otherNames.trim(),
      bio: bio.trim(),
      currentResidenceSummary: residenceSummary.trim(),
      originSummary: originSummary.trim(),
      visibility,
      avatarUrl: avatarUrl || '',
      avatarStyle,
    };
    const baseline: OfflineProfileValues = {
      firstName: userOverview?.person?.firstName || '',
      lastName: userOverview?.person?.lastName || '',
      otherNames: userOverview?.person?.otherNames || '',
      bio: userOverview?.profile?.bio || '',
      currentResidenceSummary: userOverview?.profile?.currentResidenceSummary || '',
      originSummary: userOverview?.profile?.originSummary || '',
      visibility: userOverview?.profile?.visibility || 'private',
      avatarUrl: userOverview?.profile?.avatarUrl || '',
      avatarStyle: normalizeAvatarStyle(userOverview?.profile?.avatarStyle),
    };

    if (!navigator.onLine || !idToken) {
      try {
        const draft = { values, baseline, savedAt: Date.now() };
        await saveOfflineProfileDraft(currentUser.uid, draft);
        setRecoveredDraft(draft);
        setDraftNotice('Encrypted profile draft saved on this device. Reconnect and choose Save Profile to sync it.');
        setSuccessMsg(null);
      } catch (error) {
        setErrorMsg(error instanceof Error ? error.message : 'Could not save an encrypted profile draft on this device.');
      } finally {
        setSaving(false);
      }
      return;
    }

    try {
      if (recoveredDraft && !overwriteConfirmed) {
        const latest = await getUserOverviewFs(currentUser.uid);
        const latestValues: OfflineProfileValues = {
          firstName: latest.person?.firstName || '',
          lastName: latest.person?.lastName || '',
          otherNames: latest.person?.otherNames || '',
          bio: latest.profile?.bio || '',
          currentResidenceSummary: latest.profile?.currentResidenceSummary || '',
          originSummary: latest.profile?.originSummary || '',
          visibility: latest.profile?.visibility || 'private',
          avatarUrl: latest.profile?.avatarUrl || '',
          avatarStyle: normalizeAvatarStyle(latest.profile?.avatarStyle),
        };
        const hasRemoteChanges = (Object.keys(recoveredDraft.baseline) as Array<keyof OfflineProfileValues>)
          .some((key) => JSON.stringify(latestValues[key] ?? null) !== JSON.stringify(recoveredDraft.baseline[key] ?? null));
        if (hasRemoteChanges) {
          setDraftNotice('Your profile changed on the server since this draft was saved. Review the values above. Choose Save Profile again to overwrite those newer values with this draft.');
          setOverwriteConfirmed(true);
          return;
        }
      }

      await updateUserProfileFs(currentUser.uid, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        otherNames: otherNames.trim(),
        bio: bio.trim(),
        currentResidenceSummary: residenceSummary.trim(),
        originSummary: originSummary.trim(),
        visibility,
        avatarUrl: avatarUrl || '',
        avatarStyle,
      });

      await removeOfflineProfileDraft(currentUser.uid);
      setRecoveredDraft(null);
      setOverwriteConfirmed(false);
      setDraftNotice(null);
      await refreshOverview();
      setSuccessMsg('Profile updated successfully.');
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error('Error saving profile:', err);
      if (!navigator.onLine || err instanceof TypeError) {
        try {
          const draft = { values, baseline, savedAt: Date.now() };
          await saveOfflineProfileDraft(currentUser.uid, draft);
          setRecoveredDraft(draft);
          setDraftNotice('Connection was lost. Your profile changes are saved as an encrypted draft on this device. Reconnect and choose Save Profile to sync.');
          setErrorMsg(null);
        } catch {
          setErrorMsg('Connection was lost, and this browser could not save an encrypted profile draft.');
        }
      } else {
        setErrorMsg(err.message || 'Something went wrong saving your profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-modal-title"
        className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="shrink-0 bg-[#05224C] px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sky-300 shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="edit-profile-modal-title" className="font-bold text-base truncate">Edit Profile</h3>
              <p className="text-xs text-sky-200 truncate">Update your personal details &amp; privacy</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close edit profile"
            onClick={onClose}
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
              <Check className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {draftNotice && (
            <div role="status" className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs">
              {draftNotice}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Profile Picture & Avatar Studio Strip */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar
                firstName={firstName}
                lastName={lastName}
                avatarUrl={avatarUrl}
                avatarStyle={avatarStyle}
                size="lg"
              />
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Profile Picture &amp; Avatar</p>
                <p className="text-[11px] text-slate-500">
                  Upload a photo or style a playful illustrated character
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAvatarStudio(true)}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-[#05224C] px-3 py-2 text-xs font-semibold shadow-2xs transition"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Customize</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                First Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                Last Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
              Other Names / Middle Name
            </label>
            <input
              type="text"
              value={otherNames}
              onChange={(e) => setOtherNames(e.target.value)}
              placeholder="e.g. Chukwuemeka"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
              Bio & Personal Story
            </label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share your personal narrative or background..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ProfileLocationSelector
              label="Current Residence"
              value={residenceSummary}
              onChange={setResidenceSummary}
            />
            <ProfileLocationSelector
              label="Personal Origin"
              value={originSummary}
              onChange={setOriginSummary}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
              Privacy & Visibility
            </label>
            <p className="mb-2 text-[11px] text-slate-500">Shared and Public currently show profile details to connected family accounts. Neither makes your profile web searchable.</p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`p-2.5 rounded-lg border text-left transition flex flex-col items-start ${
                  visibility === 'private'
                    ? 'border-[#05224C] bg-sky-50/50 text-[#05224C] font-semibold'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600'
                }`}
              >
                <div className="flex items-center space-x-1.5 mb-0.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-xs">Private</span>
                </div>
                <span className="text-[10px] text-slate-400">Only you</span>
              </button>

              <button
                type="button"
                onClick={() => setVisibility('shared')}
                className={`p-2.5 rounded-lg border text-left transition flex flex-col items-start ${
                  visibility === 'shared'
                    ? 'border-[#05224C] bg-sky-50/50 text-[#05224C] font-semibold'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600'
                }`}
              >
                <div className="flex items-center space-x-1.5 mb-0.5">
                  <Share2 className="w-3.5 h-3.5 text-sky-600" />
                  <span className="text-xs">Shared</span>
                </div>
                <span className="text-[10px] text-slate-400">Family connections</span>
              </button>

              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`p-2.5 rounded-lg border text-left transition flex flex-col items-start ${
                  visibility === 'public'
                    ? 'border-[#05224C] bg-sky-50/50 text-[#05224C] font-semibold'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600'
                }`}
              >
                <div className="flex items-center space-x-1.5 mb-0.5">
                  <Globe className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-xs">Public</span>
                </div>
                <span className="text-[10px] text-slate-400">Family connections</span>
              </button>
            </div>
          </div>

          </div>

          {/* Footer actions */}
          <div className="shrink-0 bg-slate-50 px-4 sm:px-6 py-3 border-t border-slate-200 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-9 px-4 py-1.5 text-xs sm:text-sm text-slate-600 hover:text-slate-900 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-9 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold transition shadow-xs disabled:opacity-60"
            >
              {saving ? 'Saving changes...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>

      <AvatarStudioModal
        isOpen={showAvatarStudio}
        onClose={() => setShowAvatarStudio(false)}
        firstName={firstName}
        lastName={lastName}
        displayName={`${firstName} ${lastName}`.trim()}
        initialAvatarUrl={avatarUrl}
        initialAvatarStyle={avatarStyle}
        onSave={(result) => {
          setAvatarUrl(result.avatarUrl);
          setAvatarStyle(result.avatarStyle);
        }}
      />
    </div>
  );
};
