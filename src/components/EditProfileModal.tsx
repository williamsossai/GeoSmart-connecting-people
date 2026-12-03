import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext.tsx';
import { X, User, Check, AlertCircle, Sparkles, Plus } from 'lucide-react';
import { ProfileLocationSelector } from './ProfileLocationSelector.tsx';
import { FieldVisibilityControl } from './FieldVisibilityControl.tsx';
import { TraitCatalogPicker } from './TraitCatalogPicker.tsx';
import { normalizeUserTraitsList } from '../lib/trait-catalog.ts';
import type {
  FieldVisibilityLevel,
  PersonProfileFieldKey,
  PersonProfileFieldVisibilityMap,
  UserTraitSelection,
} from '../types.ts';
import {
  getOfflineProfileDraft,
  removeOfflineProfileDraft,
  saveOfflineProfileDraft,
  type OfflineProfileValues,
} from '../lib/offline-vault.ts';
import { getUserOverviewFs, updateUserProfileFs } from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { UserAvatar } from './UserAvatar.tsx';
import { normalizeAvatarStyle, type AvatarStyle } from '../lib/avatar-presets.ts';
import {
  DEFAULT_PROFILE_FIELD_VISIBILITY,
  PROFILE_FIELD_KEYS,
  PROFILE_FIELD_LABELS,
  SUGGESTED_PROFILE_LANGUAGES,
  deriveProfileVisibilityFromFields,
  normalizeFieldVisibility,
  normalizeIsoDateYmd,
  normalizeLanguagesList,
} from '../lib/profile-visibility.ts';
import {
  clearFormDraft,
  isLikelyNetworkFailure,
  loadFormDraft,
  OFFLINE_SYNC_COMPLETE_EVENT,
  refreshPendingSyncCount,
  saveFormDraft,
} from '../lib/offline-sync.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

const AvatarStudioModal = lazy(() =>
  import('./AvatarStudioModal.tsx').then((m) => ({ default: m.AvatarStudioModal })),
);

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const PROFILE_DRAFT_KEY = 'edit-profile';

export const EditProfileModal: React.FC<EditProfileModalProps> = ({ isOpen, onClose }) => {
  const { currentUser, userOverview, idToken, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [recoveredDraft, setRecoveredDraft] =
    useState<Awaited<ReturnType<typeof getOfflineProfileDraft>>>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const hydratedRef = useRef(false);

  // Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otherNames, setOtherNames] = useState('');
  const [tagline, setTagline] = useState('');
  const [occupation, setOccupation] = useState('');
  const [currentCity, setCurrentCity] = useState('');
  const [originSummary, setOriginSummary] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [anniversaryDate, setAnniversaryDate] = useState('');
  const [languages, setLanguages] = useState<string[]>([]);
  const [languageInput, setLanguageInput] = useState('');
  const [traits, setTraits] = useState<UserTraitSelection[]>([]);
  const [bio, setBio] = useState('');
  const [fieldVisibility, setFieldVisibility] = useState<PersonProfileFieldVisibilityMap>({
    ...DEFAULT_PROFILE_FIELD_VISIBILITY,
  });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>(() => normalizeAvatarStyle(null));
  const [showAvatarStudio, setShowAvatarStudio] = useState(false);

  const resetToServerValues = () => {
    if (!userOverview) return;
    setFirstName(userOverview.person?.firstName || '');
    setLastName(userOverview.person?.lastName || '');
    setOtherNames(userOverview.person?.otherNames || '');
    setTagline(userOverview.profile?.tagline || '');
    setOccupation(userOverview.profile?.occupation || '');
    setCurrentCity(
      userOverview.profile?.currentCity || userOverview.profile?.currentResidenceSummary || '',
    );
    setOriginSummary(userOverview.profile?.originSummary || '');
    setBirthDate(userOverview.profile?.birthDate || '');
    setAnniversaryDate(userOverview.profile?.anniversaryDate || '');
    setLanguages(normalizeLanguagesList(userOverview.profile?.languages));
    setLanguageInput('');
    setTraits(normalizeUserTraitsList(userOverview.profile?.traits));
    setBio(userOverview.profile?.bio || '');
    setFieldVisibility(
      normalizeFieldVisibility(
        userOverview.profile?.fieldVisibility,
        userOverview.profile?.visibility,
      ),
    );
    setAvatarUrl(userOverview.profile?.avatarUrl || null);
    setAvatarStyle(normalizeAvatarStyle(userOverview.profile?.avatarStyle));
  };

  useEffect(() => {
    if (!isOpen) {
      hydratedRef.current = false;
      return;
    }
    if (isOpen && userOverview) {
      hydratedRef.current = false;
      resetToServerValues();
      setErrorMsg(null);
      setSuccessMsg(null);
      setDraftNotice(null);
      setRecoveredDraft(null);
      setOverwriteConfirmed(false);
      let cancelled = false;
      if (currentUser?.uid) {
        void getOfflineProfileDraft(currentUser.uid)
          .then((draft) => {
            if (cancelled) return;
            if (draft) {
              setRecoveredDraft(draft);
              setFirstName(draft.values.firstName);
              setLastName(draft.values.lastName);
              setOtherNames(draft.values.otherNames);
              setTagline(draft.values.tagline || '');
              setOccupation(draft.values.occupation || '');
              setCurrentCity(
                draft.values.currentCity ?? draft.values.currentResidenceSummary ?? '',
              );
              setOriginSummary(draft.values.originSummary);
              setBirthDate(draft.values.birthDate || '');
              setAnniversaryDate(draft.values.anniversaryDate || '');
              setLanguages(normalizeLanguagesList(draft.values.languages));
              setTraits(normalizeUserTraitsList(draft.values.traits));
              setBio(draft.values.bio);
              setFieldVisibility(
                normalizeFieldVisibility(draft.values.fieldVisibility, draft.values.visibility),
              );
              if (draft.values.avatarUrl !== undefined) setAvatarUrl(draft.values.avatarUrl || null);
              if (draft.values.avatarStyle !== undefined) {
                setAvatarStyle(normalizeAvatarStyle(draft.values.avatarStyle));
              }
              setDraftNotice(
                t('editProfile.recoveredDraft', {
                  time: new Date(draft.savedAt).toLocaleString(),
                }),
              );
            } else {
              const localDraft = loadFormDraft<OfflineProfileValues>(
                currentUser.uid,
                PROFILE_DRAFT_KEY,
              );
              if (localDraft?.data) {
                setFirstName(localDraft.data.firstName ?? '');
                setLastName(localDraft.data.lastName ?? '');
                setOtherNames(localDraft.data.otherNames ?? '');
                setTagline(localDraft.data.tagline ?? '');
                setOccupation(localDraft.data.occupation ?? '');
                setCurrentCity(
                  localDraft.data.currentCity ?? localDraft.data.currentResidenceSummary ?? '',
                );
                setOriginSummary(localDraft.data.originSummary ?? '');
                setBirthDate(localDraft.data.birthDate ?? '');
                setAnniversaryDate(localDraft.data.anniversaryDate ?? '');
                if (localDraft.data.languages) {
                  setLanguages(normalizeLanguagesList(localDraft.data.languages));
                }
                if (localDraft.data.traits) {
                  setTraits(normalizeUserTraitsList(localDraft.data.traits));
                }
                setBio(localDraft.data.bio ?? '');
                if (localDraft.data.fieldVisibility) {
                  setFieldVisibility(
                    normalizeFieldVisibility(
                      localDraft.data.fieldVisibility,
                      localDraft.data.visibility,
                    ),
                  );
                }
                setDraftNotice(t('connectivity.draftRestored'));
              }
            }
            hydratedRef.current = true;
          })
          .catch(() => {
            hydratedRef.current = true;
          });
      } else {
        hydratedRef.current = true;
      }
      return () => {
        cancelled = true;
      };
    }
  }, [isOpen, userOverview, currentUser?.uid]);

  // Auto-save live typing locally so slow/interrupted sessions never lose edits
  useEffect(() => {
    if (!isOpen || !hydratedRef.current || !currentUser?.uid || !userOverview) return;
    const serverCity =
      userOverview.profile?.currentCity || userOverview.profile?.currentResidenceSummary || '';
    const serverFv = normalizeFieldVisibility(
      userOverview.profile?.fieldVisibility,
      userOverview.profile?.visibility,
    );
    const serverLangs = normalizeLanguagesList(userOverview.profile?.languages);
    const serverTraits = normalizeUserTraitsList(userOverview.profile?.traits);

    const isDifferent =
      firstName !== (userOverview.person?.firstName || '') ||
      lastName !== (userOverview.person?.lastName || '') ||
      otherNames !== (userOverview.person?.otherNames || '') ||
      tagline !== (userOverview.profile?.tagline || '') ||
      occupation !== (userOverview.profile?.occupation || '') ||
      currentCity !== serverCity ||
      originSummary !== (userOverview.profile?.originSummary || '') ||
      birthDate !== (userOverview.profile?.birthDate || '') ||
      anniversaryDate !== (userOverview.profile?.anniversaryDate || '') ||
      bio !== (userOverview.profile?.bio || '') ||
      JSON.stringify(languages) !== JSON.stringify(serverLangs) ||
      JSON.stringify(traits) !== JSON.stringify(serverTraits) ||
      JSON.stringify(fieldVisibility) !== JSON.stringify(serverFv);

    if (!isDifferent) {
      clearFormDraft(currentUser.uid, PROFILE_DRAFT_KEY);
      return;
    }

    const timer = window.setTimeout(() => {
      saveFormDraft<OfflineProfileValues>(currentUser.uid, PROFILE_DRAFT_KEY, {
        firstName,
        lastName,
        otherNames,
        tagline,
        occupation,
        currentCity,
        birthDate,
        anniversaryDate,
        languages,
        traits,
        bio,
        fieldVisibility,
        currentResidenceSummary: currentCity,
        originSummary,
        visibility: deriveProfileVisibilityFromFields(fieldVisibility),
      });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    isOpen,
    currentUser?.uid,
    userOverview,
    firstName,
    lastName,
    otherNames,
    tagline,
    occupation,
    currentCity,
    originSummary,
    birthDate,
    anniversaryDate,
    languages,
    traits,
    bio,
    fieldVisibility,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onSynced = () => {
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
  }, [isOpen, refreshOverview]);

  if (!isOpen) return null;

  const addLanguage = (rawLang: string) => {
    const clean = rawLang.trim().slice(0, 40);
    if (!clean) return;
    setLanguages((prev) => normalizeLanguagesList([...prev, clean]));
    setLanguageInput('');
  };

  const removeLanguage = (langToRemove: string) => {
    setLanguages((prev) => prev.filter((item) => item !== langToRemove));
  };

  const updateFieldLevel = (fieldKey: PersonProfileFieldKey, nextLevel: FieldVisibilityLevel) => {
    setFieldVisibility((prev) => ({
      ...prev,
      [fieldKey]: nextLevel,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanedLanguages = normalizeLanguagesList(
      languageInput.trim() ? [...languages, languageInput.trim()] : languages,
    );
    const cleanedTraits = normalizeUserTraitsList(traits);
    const derivedVisibility = deriveProfileVisibilityFromFields(fieldVisibility);

    const values: OfflineProfileValues = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      otherNames: otherNames.trim(),
      tagline: tagline.trim(),
      occupation: occupation.trim(),
      currentCity: currentCity.trim(),
      birthDate: normalizeIsoDateYmd(birthDate),
      anniversaryDate: normalizeIsoDateYmd(anniversaryDate),
      languages: cleanedLanguages,
      traits: cleanedTraits,
      bio: bio.trim(),
      fieldVisibility,
      currentResidenceSummary: currentCity.trim(),
      originSummary: originSummary.trim(),
      visibility: derivedVisibility,
      avatarUrl: avatarUrl || '',
      avatarStyle,
    };

    const serverFv = normalizeFieldVisibility(
      userOverview?.profile?.fieldVisibility,
      userOverview?.profile?.visibility,
    );
    const baseline: OfflineProfileValues = {
      firstName: userOverview?.person?.firstName || '',
      lastName: userOverview?.person?.lastName || '',
      otherNames: userOverview?.person?.otherNames || '',
      tagline: userOverview?.profile?.tagline || '',
      occupation: userOverview?.profile?.occupation || '',
      currentCity:
        userOverview?.profile?.currentCity || userOverview?.profile?.currentResidenceSummary || '',
      birthDate: userOverview?.profile?.birthDate || '',
      anniversaryDate: userOverview?.profile?.anniversaryDate || '',
      languages: normalizeLanguagesList(userOverview?.profile?.languages),
      traits: normalizeUserTraitsList(userOverview?.profile?.traits),
      bio: userOverview?.profile?.bio || '',
      fieldVisibility: serverFv,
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
        clearFormDraft(currentUser.uid, PROFILE_DRAFT_KEY);
        await refreshPendingSyncCount(currentUser.uid);
        setRecoveredDraft(draft);
        setDraftNotice(t('editProfile.savedOffline'));
        setSuccessMsg(null);
      } catch (error) {
        setErrorMsg(
          error instanceof Error
            ? error.message
            : 'Could not save your profile draft on this device.',
        );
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
          tagline: latest.profile?.tagline || '',
          occupation: latest.profile?.occupation || '',
          currentCity: latest.profile?.currentCity || latest.profile?.currentResidenceSummary || '',
          birthDate: latest.profile?.birthDate || '',
          anniversaryDate: latest.profile?.anniversaryDate || '',
          languages: normalizeLanguagesList(latest.profile?.languages),
          traits: normalizeUserTraitsList(latest.profile?.traits),
          bio: latest.profile?.bio || '',
          fieldVisibility: latest.profile?.fieldVisibility,
          currentResidenceSummary: latest.profile?.currentResidenceSummary || '',
          originSummary: latest.profile?.originSummary || '',
          visibility: latest.profile?.visibility || 'private',
          avatarUrl: latest.profile?.avatarUrl || '',
          avatarStyle: normalizeAvatarStyle(latest.profile?.avatarStyle),
        };
        const hasRemoteChanges = (
          Object.keys(recoveredDraft.baseline) as Array<keyof OfflineProfileValues>
        ).some(
          (key) =>
            JSON.stringify(latestValues[key] ?? null) !==
            JSON.stringify(recoveredDraft.baseline[key] ?? null),
        );
        if (hasRemoteChanges) {
          setDraftNotice(
            'Your profile changed on another device since this draft was saved. Review the values above and choose Save Profile again to keep this version.',
          );
          setOverwriteConfirmed(true);
          return;
        }
      }

      await updateUserProfileFs(currentUser.uid, {
        firstName: values.firstName,
        lastName: values.lastName,
        otherNames: values.otherNames,
        tagline: values.tagline,
        occupation: values.occupation,
        currentCity: values.currentCity,
        birthDate: values.birthDate,
        anniversaryDate: values.anniversaryDate,
        languages: values.languages,
        traits: values.traits,
        bio: values.bio,
        fieldVisibility: values.fieldVisibility,
        currentResidenceSummary: values.currentResidenceSummary,
        originSummary: values.originSummary,
        avatarUrl: values.avatarUrl,
        avatarStyle: values.avatarStyle,
      });

      await removeOfflineProfileDraft(currentUser.uid);
      clearFormDraft(currentUser.uid, PROFILE_DRAFT_KEY);
      await refreshPendingSyncCount(currentUser.uid);
      setRecoveredDraft(null);
      setOverwriteConfirmed(false);
      setDraftNotice(null);
      await refreshOverview();
      setSuccessMsg(t('editProfile.savedSuccess'));
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err: any) {
      console.error('Error saving profile:', err);
      if (isLikelyNetworkFailure(err)) {
        try {
          const draft = { values, baseline, savedAt: Date.now() };
          await saveOfflineProfileDraft(currentUser.uid, draft);
          clearFormDraft(currentUser.uid, PROFILE_DRAFT_KEY);
          await refreshPendingSyncCount(currentUser.uid);
          setRecoveredDraft(draft);
          setDraftNotice(t('editProfile.savedOffline'));
          setErrorMsg(null);
        } catch {
          setErrorMsg('Connection was lost, and this browser could not save your draft locally.');
        }
      } else {
        setErrorMsg(formatFirestoreUiError(err, 'Something went wrong saving your profile.'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-modal-title"
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="shrink-0 bg-[#05224C] px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sky-300 shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="edit-profile-modal-title" className="font-bold text-base truncate">
                {t('editProfile.title')}
              </h3>
              <p className="text-xs text-sky-200 truncate">{t('editProfile.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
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
              <div
                role="status"
                className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-center justify-between gap-2"
              >
                <span>{draftNotice}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (currentUser?.uid) {
                      clearFormDraft(currentUser.uid, PROFILE_DRAFT_KEY);
                      void removeOfflineProfileDraft(currentUser.uid).then(() =>
                        refreshPendingSyncCount(currentUser.uid),
                      );
                    }
                    resetToServerValues();
                    setRecoveredDraft(null);
                    setDraftNotice(null);
                  }}
                  className="shrink-0 font-semibold text-[#05224C] underline hover:no-underline"
                >
                  Reset
                </button>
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
                  <p className="text-xs font-bold text-slate-900">
                    {t('editProfile.avatarStripTitle')}
                  </p>
                  <p className="text-[11px] text-slate-500">{t('editProfile.avatarStripDesc')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAvatarStudio(true)}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-[#05224C] px-3 py-2 text-xs font-semibold transition whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>{t('editProfile.customize')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  {t('editProfile.firstName')} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  {t('editProfile.lastName')} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                {t('editProfile.otherNames')}
              </label>
              <input
                type="text"
                maxLength={120}
                value={otherNames}
                onChange={(e) => setOtherNames(e.target.value)}
                placeholder={t('editProfile.otherNamesPlaceholder')}
                className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                {t('editProfile.taglineLabel')}
              </label>
              <input
                type="text"
                maxLength={160}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder={t('editProfile.taglinePlaceholder')}
                className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  {t('editProfile.occupationLabel')}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder={t('editProfile.occupationPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                  {t('editProfile.currentCityLabel')}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={currentCity}
                  onChange={(e) => setCurrentCity(e.target.value)}
                  placeholder={t('editProfile.currentCityPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    Birthday
                  </label>
                  {birthDate && (
                    <button
                      type="button"
                      onClick={() => setBirthDate('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Private by default. Choose Kin below to create an annual birthday reminder for connected relatives.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    Anniversary date
                  </label>
                  {anniversaryDate && (
                    <button
                      type="button"
                      onClick={() => setAnniversaryDate('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={anniversaryDate}
                  onChange={(e) => setAnniversaryDate(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Private by default. Choose Kin below to create an annual anniversary event for connected relatives.
                </p>
              </div>
            </div>

            <ProfileLocationSelector
              label={t('profile.personalOrigin')}
              value={originSummary}
              onChange={setOriginSummary}
            />

            {/* Languages */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                {t('editProfile.languagesLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={40}
                  value={languageInput}
                  onChange={(e) => setLanguageInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addLanguage(languageInput);
                    }
                  }}
                  placeholder={t('editProfile.languagesPlaceholder')}
                  className="flex-1 min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!languageInput.trim() || languages.length >= 12}
                  onClick={() => addLanguage(languageInput)}
                  className="min-h-11 px-3.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('editProfile.languagesAdd')}</span>
                </button>
              </div>

              {languages.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 pl-2.5 pr-1 py-1 text-xs font-medium text-slate-800"
                    >
                      <span>{lang}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${lang}`}
                        onClick={() => removeLanguage(lang)}
                        className="p-1 text-slate-400 hover:text-red-700 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {SUGGESTED_PROFILE_LANGUAGES.filter(
                  (sug) => !languages.some((l) => l.toLowerCase() === sug.toLowerCase()),
                )
                  .slice(0, 8)
                  .map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      disabled={languages.length >= 12}
                      onClick={() => addLanguage(sug)}
                      className="min-h-8 px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 disabled:opacity-50"
                    >
                      + {sug}
                    </button>
                  ))}
              </div>
            </div>

            {/* Traits, Skills & Interests from Catalog */}
            {currentUser?.uid && (
              <div className="space-y-2 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    {t('traits.heading')}
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5">{t('traits.subtitle')}</p>
                </div>
                <TraitCatalogPicker
                  uid={currentUser.uid}
                  value={traits}
                  onChange={setTraits}
                  compact
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1">
                {t('editProfile.bioLabel')}
              </label>
              <textarea
                rows={3}
                maxLength={1500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t('editProfile.bioPlaceholder')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>

            {/* Per-Field Privacy Controls */}
            <div className="pt-2 border-t border-slate-200 space-y-2.5">
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                  {t('editProfile.privacyLabel')}
                </h4>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {t('editProfile.privacyHint')}
                </p>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/40">
                {PROFILE_FIELD_KEYS.map((key) => (
                  <div
                    key={key}
                    className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <span className="text-xs font-semibold text-slate-700">
                      {PROFILE_FIELD_LABELS[key]}
                    </span>
                    <FieldVisibilityControl
                      fieldLabel={PROFILE_FIELD_LABELS[key]}
                      value={fieldVisibility[key]}
                      onChange={(nextLevel) => updateFieldLevel(key, nextLevel)}
                      showAudienceText={false}
                      compact
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Footer actions */}
          <div className="shrink-0 bg-slate-50 px-4 sm:px-6 py-3 border-t border-slate-200 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-1.5 text-xs sm:text-sm text-slate-600 hover:text-slate-900 font-medium"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold transition disabled:opacity-60"
            >
              {saving ? t('editProfile.savingButton') : t('editProfile.saveButton')}
            </button>
          </div>
        </form>
      </div>

      {showAvatarStudio && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </div>
  );
};
