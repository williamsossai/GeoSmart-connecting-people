import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  Briefcase,
  Cake,
  CalendarDays,
  CheckCircle2,
  Compass,
  Edit3,
  Eye,
  Globe,
  Languages,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar.tsx';
import { FieldVisibilityControl } from './FieldVisibilityControl.tsx';
import { KinSuggestionsInbox } from './KinSuggestionsInbox.tsx';
import { PersonMemoriesPanel } from './PersonMemoriesPanel.tsx';
import { TraitCatalogPicker } from './TraitCatalogPicker.tsx';
import {
  getUserCommunitiesFs,
  getUserFamilyFs,
  updateProfileFieldVisibilityFs,
  updateUserAvatarFs,
  updateUserProfileFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import type { AvatarStyle } from '../lib/avatar-presets.ts';
import { normalizeAvatarStyle } from '../lib/avatar-presets.ts';
import {
  DEFAULT_PROFILE_FIELD_VISIBILITY,
  PROFILE_FIELD_KEYS,
  PROFILE_FIELD_LABELS,
  describeFieldAudience,
  formatFieldVisibilityLabel,
  formatFriendlyDateYmd,
  isFieldVisibleInPreview,
  normalizeFieldVisibility,
  type AudienceContext,
} from '../lib/profile-visibility.ts';
import {
  isLikelyNetworkFailure,
  refreshPendingSyncCount,
} from '../lib/offline-sync.ts';
import {
  saveOfflineProfileDraft,
  type OfflineProfileValues,
} from '../lib/offline-vault.ts';
import {
  TRAIT_CATEGORY_LABELS,
  normalizeUserTraitsList,
} from '../lib/trait-catalog.ts';
import type {
  FamilyMemberWithPerson,
  FieldVisibilityLevel,
  LifeHighlightItem,
  PersonProfileFieldKey,
  PersonProfileFieldVisibilityMap,
  UserTraitSelection,
} from '../types.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

const AvatarStudioModal = lazy(() =>
  import('./AvatarStudioModal.tsx').then((m) => ({ default: m.AvatarStudioModal })),
);

interface ProfileViewProps {
  onNavigate: (tab: 'family' | 'community' | 'place') => void;
  onOpenPrivacyDashboard?: () => void;
  onOpenEditProfile?: () => void;
}

type PreviewMode = 'owner' | 'kin' | 'community';

export const ProfileView: React.FC<ProfileViewProps> = ({
  onNavigate,
  onOpenPrivacyDashboard,
  onOpenEditProfile,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();

  const [showAvatarStudio, setShowAvatarStudio] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('owner');
  const [savingFieldKey, setSavingFieldKey] = useState<PersonProfileFieldKey | null>(null);

  // Audience context: exact names & counts of connected kin and linked communities
  const [connectedKinNames, setConnectedKinNames] = useState<string[]>([]);
  const [linkedCommunityNames, setLinkedCommunityNames] = useState<string[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);

  // Optimistic local overrides so rapid taps feel instant on slow phones
  const [optimisticVisibility, setOptimisticVisibility] =
    useState<PersonProfileFieldVisibilityMap | null>(null);
  const [optimisticTraits, setOptimisticTraits] = useState<UserTraitSelection[] | null>(null);
  const [traitEditorOpen, setTraitEditorOpen] = useState(false);
  const [savingTraits, setSavingTraits] = useState(false);

  // Life Highlights editor state
  const [highlightEditorOpen, setHighlightEditorOpen] = useState(false);
  const [editingHighlightId, setEditingHighlightId] = useState<string | null>(null);
  const [hlTitle, setHlTitle] = useState('');
  const [hlPeriod, setHlPeriod] = useState('');
  const [hlDetail, setHlDetail] = useState('');
  const [savingHighlight, setSavingHighlight] = useState(false);

  const serverFieldVisibility = useMemo(
    () =>
      normalizeFieldVisibility(
        userOverview?.profile?.fieldVisibility,
        userOverview?.profile?.visibility,
      ),
    [userOverview?.profile?.fieldVisibility, userOverview?.profile?.visibility],
  );

  useEffect(() => {
    setOptimisticVisibility(null);
  }, [serverFieldVisibility]);

  useEffect(() => {
    setOptimisticTraits(null);
  }, [userOverview?.profile?.traits]);

  useEffect(() => {
    if (!currentUser?.uid) return;
    let cancelled = false;
    void Promise.all([
      getUserFamilyFs(currentUser.uid).catch(() => []),
      getUserCommunitiesFs(currentUser.uid).catch(() => []),
    ]).then(([members, communities]) => {
      if (cancelled) return;
      setFamilyMembers(members);
      const kinNames = members
        .filter((m) => Boolean(m.hasAccount))
        .map((m) => `${m.firstName} ${m.lastName}`.trim())
        .filter(Boolean);
      const commNames = communities.map((c) => c.name.trim()).filter(Boolean);
      setConnectedKinNames(kinNames);
      setLinkedCommunityNames(commNames);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, userOverview?.stats?.familyCount, userOverview?.stats?.communitiesCount]);

  const fieldVisibility = optimisticVisibility || serverFieldVisibility;

  const audienceContext: AudienceContext = useMemo(
    () => ({
      connectedKinNames,
      linkedCommunityNames,
    }),
    [connectedKinNames, linkedCommunityNames],
  );

  const firstName = userOverview?.person?.firstName || 'User';
  const lastName = userOverview?.person?.lastName || '';
  const fullName = `${firstName} ${lastName}`.trim();
  const otherNames = userOverview?.person?.otherNames || '';
  const email = userOverview?.user?.email || '';
  const bio = userOverview?.profile?.bio || '';
  const tagline = userOverview?.profile?.tagline || '';
  const occupation = userOverview?.profile?.occupation || '';
  const currentCity =
    userOverview?.profile?.currentCity || userOverview?.profile?.currentResidenceSummary || '';
  const originSummary = userOverview?.profile?.originSummary || '';
  const birthDate = userOverview?.profile?.birthDate || '';
  const anniversaryDate = userOverview?.profile?.anniversaryDate || '';
  const languages = userOverview?.profile?.languages || [];
  const serverTraits = useMemo(
    () => normalizeUserTraitsList(userOverview?.profile?.traits),
    [userOverview?.profile?.traits],
  );
  const traits = optimisticTraits || serverTraits;
  const lifeHighlights = userOverview?.profile?.lifeHighlights || [];
  const avatarUrl = userOverview?.profile?.avatarUrl || null;
  const avatarStyle = userOverview?.profile?.avatarStyle || null;

  const stats = userOverview?.stats || {
    countriesCount: 0,
    placesCount: 0,
    communitiesCount: 0,
    familyCount: 0,
  };

  const sharedFieldCount = useMemo(
    () => PROFILE_FIELD_KEYS.filter((key) => fieldVisibility[key] !== 'private').length,
    [fieldVisibility],
  );

  const showTempNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev));
    }, 3600);
  };

  const buildProfileSnapshot = (overrides?: Partial<OfflineProfileValues>): OfflineProfileValues => ({
    firstName,
    lastName,
    otherNames,
    bio,
    tagline,
    occupation,
    currentCity,
    birthDate,
    anniversaryDate,
    languages,
    traits,
    lifeHighlights,
    fieldVisibility,
    currentResidenceSummary: userOverview?.profile?.currentResidenceSummary || currentCity,
    originSummary,
    visibility: userOverview?.profile?.visibility || 'private',
    avatarUrl: avatarUrl || '',
    avatarStyle: normalizeAvatarStyle(avatarStyle),
    ...overrides,
  });

  const handleFieldVisibilityChange = async (
    fieldKey: PersonProfileFieldKey,
    nextLevel: FieldVisibilityLevel,
  ) => {
    if (!currentUser?.uid) return;
    const prevMap = fieldVisibility;
    const nextMap: PersonProfileFieldVisibilityMap = {
      ...prevMap,
      [fieldKey]: nextLevel,
    };

    setOptimisticVisibility(nextMap);
    setSavingFieldKey(fieldKey);
    setErrorMsg(null);

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('offline');
      }
      await updateProfileFieldVisibilityFs(currentUser.uid, fieldKey, nextLevel);
      await refreshOverview();
      showTempNotice(
        t('fieldVisibility.updatedNotice', {
          field: PROFILE_FIELD_LABELS[fieldKey],
          level: formatFieldVisibilityLabel(nextLevel),
        }),
      );
    } catch (err) {
      if (
        (err instanceof Error && err.message === 'offline') ||
        isLikelyNetworkFailure(err)
      ) {
        try {
          await saveOfflineProfileDraft(currentUser.uid, {
            values: buildProfileSnapshot({ fieldVisibility: nextMap }),
            baseline: buildProfileSnapshot({ fieldVisibility: serverFieldVisibility }),
            savedAt: Date.now(),
          });
          await refreshPendingSyncCount(currentUser.uid);
          showTempNotice(t('editProfile.savedOffline'));
        } catch {
          setOptimisticVisibility(prevMap);
          setErrorMsg('Could not save this privacy change on your phone.');
        }
      } else {
        setOptimisticVisibility(prevMap);
        setErrorMsg(formatFirestoreUiError(err, 'Could not update visibility for this field.'));
      }
    } finally {
      setSavingFieldKey(null);
    }
  };

  const handleTraitsChange = async (nextTraits: UserTraitSelection[]) => {
    if (!currentUser?.uid) return;
    const normalized = normalizeUserTraitsList(nextTraits);
    const prevTraits = traits;
    setOptimisticTraits(normalized);
    setSavingTraits(true);
    setErrorMsg(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('offline');
      }
      await updateUserProfileFs(currentUser.uid, { traits: normalized });
      await refreshOverview();
      showTempNotice(t('editProfile.savedSuccess'));
    } catch (err) {
      if (
        (err instanceof Error && err.message === 'offline') ||
        isLikelyNetworkFailure(err)
      ) {
        try {
          await saveOfflineProfileDraft(currentUser.uid, {
            values: buildProfileSnapshot({ traits: normalized }),
            baseline: buildProfileSnapshot({ traits: serverTraits }),
            savedAt: Date.now(),
          });
          await refreshPendingSyncCount(currentUser.uid);
          showTempNotice(t('editProfile.savedOffline'));
        } catch {
          setOptimisticTraits(prevTraits);
          setErrorMsg('Could not save your trait changes locally.');
        }
      } else {
        setOptimisticTraits(prevTraits);
        setErrorMsg(formatFirestoreUiError(err, 'Could not update traits.'));
      }
    } finally {
      setSavingTraits(false);
    }
  };

  const handleSaveAvatar = async (result: { avatarUrl: string | null; avatarStyle: AvatarStyle }) => {
    if (!currentUser?.uid) return;
    await updateUserAvatarFs(currentUser.uid, result);
    await refreshOverview();
    showTempNotice(t('profile.avatarUpdated'));
  };

  const openNewHighlight = () => {
    setEditingHighlightId(null);
    setHlTitle('');
    setHlPeriod('');
    setHlDetail('');
    setErrorMsg(null);
    setHighlightEditorOpen(true);
  };

  const openEditHighlight = (item: LifeHighlightItem) => {
    setEditingHighlightId(item.id);
    setHlTitle(item.title);
    setHlPeriod(item.period);
    setHlDetail(item.detail);
    setErrorMsg(null);
    setHighlightEditorOpen(true);
  };

  const persistLifeHighlights = async (nextItems: LifeHighlightItem[], successText: string) => {
    if (!currentUser?.uid) return;
    setSavingHighlight(true);
    setErrorMsg(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw new Error('offline');
      }
      await updateUserProfileFs(currentUser.uid, { lifeHighlights: nextItems });
      await refreshOverview();
      setHighlightEditorOpen(false);
      showTempNotice(successText);
    } catch (err) {
      if (
        (err instanceof Error && err.message === 'offline') ||
        isLikelyNetworkFailure(err)
      ) {
        try {
          await saveOfflineProfileDraft(currentUser.uid, {
            values: buildProfileSnapshot({ lifeHighlights: nextItems }),
            baseline: buildProfileSnapshot(),
            savedAt: Date.now(),
          });
          await refreshPendingSyncCount(currentUser.uid);
          setHighlightEditorOpen(false);
          showTempNotice(t('editProfile.savedOffline'));
        } catch {
          setErrorMsg('Could not save this life highlight locally.');
        }
      } else {
        setErrorMsg(formatFirestoreUiError(err, 'Could not save life highlight.'));
      }
    } finally {
      setSavingHighlight(false);
    }
  };

  const handleSubmitHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = hlTitle.trim().slice(0, 120);
    if (!cleanTitle) {
      setErrorMsg('Please enter a short title for this life highlight.');
      return;
    }
    const cleanPeriod = hlPeriod.trim().slice(0, 40);
    const cleanDetail = hlDetail.trim().slice(0, 400);

    let nextItems: LifeHighlightItem[];
    if (editingHighlightId) {
      nextItems = lifeHighlights.map((item) =>
        item.id === editingHighlightId
          ? { ...item, title: cleanTitle, period: cleanPeriod, detail: cleanDetail }
          : item,
      );
    } else {
      const id = `hl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      nextItems = [
        { id, title: cleanTitle, period: cleanPeriod, detail: cleanDetail },
        ...lifeHighlights,
      ].slice(0, 12);
    }
    await persistLifeHighlights(
      nextItems,
      editingHighlightId ? 'Life highlight updated.' : 'Life highlight added.',
    );
  };

  const handleDeleteHighlight = async (id: string) => {
    const nextItems = lifeHighlights.filter((item) => item.id !== id);
    await persistLifeHighlights(nextItems, 'Life highlight removed.');
  };

  const canShowPhoto = isFieldVisibleInPreview(fieldVisibility.photo, previewMode);
  const canShowTagline = isFieldVisibleInPreview(fieldVisibility.tagline, previewMode);
  const canShowBio = isFieldVisibleInPreview(fieldVisibility.bio, previewMode);
  const canShowOccupation = isFieldVisibleInPreview(fieldVisibility.occupation, previewMode);
  const canShowCurrentCity = isFieldVisibleInPreview(fieldVisibility.currentCity, previewMode);
  const canShowOrigin = isFieldVisibleInPreview(fieldVisibility.originSummary, previewMode);
  const canShowBirthDate = isFieldVisibleInPreview(fieldVisibility.birthDate, previewMode);
  const canShowAnniversaryDate = isFieldVisibleInPreview(fieldVisibility.anniversaryDate, previewMode);
  const canShowLanguages = isFieldVisibleInPreview(fieldVisibility.languages, previewMode);
  const canShowTraits = isFieldVisibleInPreview(fieldVisibility.traits, previewMode);
  const canShowHighlights = isFieldVisibleInPreview(fieldVisibility.lifeHighlights, previewMode);

  const headerSubtitleParts = [
    canShowOccupation && occupation ? occupation : '',
    canShowCurrentCity && currentCity ? currentCity : '',
  ].filter(Boolean);

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6">
      {/* Top Page Heading & Audience Preview Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
            {t('profile.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            {t('profile.subtitle')}
          </p>
        </div>

        {/* Audience Preview Bar */}
        <div className="flex flex-col sm:items-end gap-1">
          <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            <Eye className="w-3.5 h-3.5 text-slate-400" />
            <span>{t('profile.previewLabel')}</span>
          </span>
          <div
            role="group"
            aria-label={t('profile.previewLabel')}
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 gap-0.5"
          >
            {(
              [
                { id: 'owner', label: t('profile.previewOwner') },
                { id: 'kin', label: t('profile.previewKin') },
                { id: 'community', label: t('profile.previewCommunity') },
              ] as Array<{ id: PreviewMode; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={previewMode === mode.id}
                onClick={() => setPreviewMode(mode.id)}
                className={`min-h-10 sm:min-h-8 px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                  previewMode === mode.id
                    ? 'bg-[#05224C] text-white'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center justify-between gap-2"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label={t('common.close')}
            className="p-1 text-red-600 hover:text-red-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. PROFILE HEADER CARD */}
      <section className="bg-white rounded-2xl border border-slate-200">
        <div className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <button
                type="button"
                onClick={() => previewMode === 'owner' && setShowAvatarStudio(true)}
                disabled={previewMode !== 'owner'}
                aria-label={t('profile.changeAvatar')}
                className="group relative rounded-full shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] focus-visible:ring-offset-2 disabled:cursor-default"
              >
                <UserAvatar
                  firstName={firstName}
                  lastName={lastName}
                  displayName={fullName}
                  avatarUrl={canShowPhoto ? avatarUrl : null}
                  avatarStyle={canShowPhoto ? avatarStyle : undefined}
                  size="xl"
                />
              </button>

              <div className="min-w-0 space-y-1">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
                  {fullName}
                  {otherNames && (
                    <span className="text-slate-500 font-normal ml-1.5 text-base">
                      ({otherNames})
                    </span>
                  )}
                </h2>

                {canShowTagline ? (
                  tagline ? (
                    <p className="text-sm text-slate-700 leading-snug">{tagline}</p>
                  ) : previewMode === 'owner' ? (
                    <p className="text-xs text-slate-400 italic">{t('profile.taglineEmpty')}</p>
                  ) : null
                ) : (
                  <p className="text-xs text-slate-400 italic">Tagline hidden in this view</p>
                )}

                {headerSubtitleParts.length > 0 && (
                  <p className="text-xs sm:text-sm font-medium text-slate-600">
                    {headerSubtitleParts.join(' · ')}
                  </p>
                )}

                {previewMode !== 'owner' && !canShowPhoto && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900 font-medium">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>
                        {fieldVisibility.photo === 'private'
                          ? 'Picture hidden (set to Private — initials shown)'
                          : 'Picture hidden in Community view (shared with Kin only)'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('owner')}
                      className="font-semibold text-[#05224C] underline hover:no-underline min-h-8"
                    >
                      Change in Owner view
                    </button>
                  </div>
                )}

                {previewMode === 'owner' && (
                  <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="text-slate-500 truncate">{email}</span>
                    <button
                      type="button"
                      onClick={() => setShowAvatarStudio(true)}
                      className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-[#05224C] min-h-8"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t('profile.changeAvatar')}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {previewMode === 'owner' ? (
              <div className="flex items-center gap-2 shrink-0 self-start">
                {onOpenEditProfile && (
                  <button
                    type="button"
                    onClick={onOpenEditProfile}
                    className="min-h-11 inline-flex items-center gap-1.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition"
                  >
                    <Edit3 className="w-4 h-4" />
                    <span>{t('profile.editButton')}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 self-start">
                {previewMode === 'kin'
                  ? 'Viewing as a connected relative'
                  : 'Viewing as a community member'}
              </div>
            )}
          </div>

          {/* Photo Visibility Control & Exact Audience */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-700">
                {t('profile.photoField')}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {previewMode === 'owner'
                  ? describeFieldAudience(fieldVisibility.photo, audienceContext)
                  : canShowPhoto
                    ? 'Your profile picture or character avatar is visible in this view.'
                    : fieldVisibility.photo === 'private'
                      ? 'Hidden in this view because Profile photo & avatar is set to Private — only initials are shown.'
                      : 'Hidden in Community view because Profile photo & avatar is shared with Kin only — only initials are shown.'}
              </p>
            </div>
            {previewMode === 'owner' && (
              <div className="shrink-0">
                <FieldVisibilityControl
                  fieldLabel={t('profile.photoField')}
                  value={fieldVisibility.photo}
                  disabled={savingFieldKey === 'photo'}
                  onChange={(level) => void handleFieldVisibilityChange('photo', level)}
                  variant="icon"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* OWNER REVIEW INBOX: Kin-Suggested Traits & Profile Facts */}
      {previewMode === 'owner' && currentUser?.uid && (
        <KinSuggestionsInbox
          uid={currentUser.uid}
          onAccepted={() => refreshOverview()}
        />
      )}

      {/* 2. ABOUT CARD (Every field with its own Private/Kin/Community icon control + exact audience) */}
      <section className="bg-white rounded-2xl border border-slate-200">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100">
          <h2 className="text-base sm:text-lg font-bold text-[#05224C]">
            {t('profile.aboutHeading')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {previewMode === 'owner'
              ? `${sharedFieldCount} of ${PROFILE_FIELD_KEYS.length} fields shared · ${t('profile.audienceRuleNote')}`
              : t('profile.audienceRuleNote')}
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {/* Tagline */}
          <AboutFieldRow
            label={t('profile.taglineLabel')}
            value={tagline}
            emptyText={t('profile.taglineEmpty')}
            visible={canShowTagline}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="tagline"
            visibility={fieldVisibility.tagline}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'tagline'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('tagline', level)}
          />

          {/* Bio */}
          <AboutFieldRow
            label={t('profile.bioHeading')}
            value={bio}
            emptyText={t('profile.bioEmpty')}
            multiline
            visible={canShowBio}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="bio"
            visibility={fieldVisibility.bio}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'bio'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('bio', level)}
          />

          {/* Occupation */}
          <AboutFieldRow
            icon={<Briefcase className="w-4 h-4 text-sky-700 shrink-0" />}
            label={t('profile.occupationLabel')}
            value={occupation}
            emptyText={t('profile.occupationEmpty')}
            visible={canShowOccupation}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="occupation"
            visibility={fieldVisibility.occupation}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'occupation'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('occupation', level)}
          />

          {/* Current City */}
          <AboutFieldRow
            icon={<MapPin className="w-4 h-4 text-sky-700 shrink-0" />}
            label={t('profile.currentCityLabel')}
            value={currentCity}
            emptyText={t('common.notSpecified')}
            visible={canShowCurrentCity}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="currentCity"
            visibility={fieldVisibility.currentCity}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'currentCity'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('currentCity', level)}
          />

          {/* Home Place / Origin */}
          <AboutFieldRow
            icon={<Globe className="w-4 h-4 text-sky-700 shrink-0" />}
            label={t('profile.personalOrigin')}
            value={originSummary}
            emptyText={t('common.notSpecified')}
            visible={canShowOrigin}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="originSummary"
            visibility={fieldVisibility.originSummary}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'originSummary'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('originSummary', level)}
          />

          {/* Birthday */}
          <AboutFieldRow
            icon={<Cake className="w-4 h-4 text-sky-700 shrink-0" />}
            label={t('profile.birthDateLabel')}
            value={birthDate ? formatFriendlyDateYmd(birthDate) : ''}
            emptyText={t('profile.birthDateEmpty')}
            visible={canShowBirthDate}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="birthDate"
            visibility={fieldVisibility.birthDate}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'birthDate'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('birthDate', level)}
          />

          {/* Anniversary Date */}
          <AboutFieldRow
            icon={<CalendarDays className="w-4 h-4 text-sky-700 shrink-0" />}
            label={t('profile.anniversaryDateLabel')}
            value={anniversaryDate ? formatFriendlyDateYmd(anniversaryDate) : ''}
            emptyText={t('profile.anniversaryDateEmpty')}
            visible={canShowAnniversaryDate}
            hiddenNote={t('profile.previewHiddenNote')}
            fieldKey="anniversaryDate"
            visibility={fieldVisibility.anniversaryDate}
            audienceContext={audienceContext}
            previewMode={previewMode}
            saving={savingFieldKey === 'anniversaryDate'}
            onChangeVisibility={(level) => void handleFieldVisibilityChange('anniversaryDate', level)}
          />

          {/* Languages */}
          <div className="px-4 sm:px-6 py-4 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Languages className="w-4 h-4 text-sky-700 shrink-0" />
                <span>{t('profile.languagesLabel')}</span>
              </div>
              {!canShowLanguages ? (
                <p className="text-xs italic text-slate-400">{t('profile.previewHiddenNote')}</p>
              ) : languages.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {languages.map((lang) => (
                    <span
                      key={lang}
                      className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      {lang}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm italic text-slate-400">{t('profile.languagesEmpty')}</p>
              )}
              {previewMode === 'owner' && (
                <p className="text-xs text-slate-500 pt-0.5">
                  {describeFieldAudience(fieldVisibility.languages, audienceContext)}
                </p>
              )}
            </div>
            {previewMode === 'owner' && (
              <div className="shrink-0">
                <FieldVisibilityControl
                  fieldLabel={t('profile.languagesLabel')}
                  value={fieldVisibility.languages}
                  disabled={savingFieldKey === 'languages'}
                  onChange={(level) => void handleFieldVisibilityChange('languages', level)}
                  variant="icon"
                />
              </div>
            )}
          </div>

          {/* Traits, Skills & Interests */}
          <div className="px-4 sm:px-6 py-4 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <Tag className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>{t('profile.traitsLabel')}</span>
                </div>
                {previewMode === 'owner' && (
                  <button
                    type="button"
                    onClick={() => setTraitEditorOpen((prev) => !prev)}
                    className="min-h-9 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] transition"
                  >
                    {traitEditorOpen ? t('profile.traitsClose') : t('profile.traitsEdit')}
                  </button>
                )}
              </div>

              {!canShowTraits ? (
                <p className="text-xs italic text-slate-400">{t('profile.previewHiddenNote')}</p>
              ) : previewMode === 'owner' && traitEditorOpen && currentUser?.uid ? (
                <div className="pt-1">
                  <TraitCatalogPicker
                    uid={currentUser.uid}
                    value={traits}
                    disabled={savingTraits}
                    onChange={(next) => void handleTraitsChange(next)}
                    compact
                  />
                </div>
              ) : traits.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {traits.map((trait) => (
                    <span
                      key={trait.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      <span>{trait.name}</span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {TRAIT_CATEGORY_LABELS[trait.category]}
                      </span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm italic text-slate-400">{t('profile.traitsEmpty')}</p>
              )}

              {previewMode === 'owner' && (
                <p className="text-xs text-slate-500 pt-0.5">
                  {describeFieldAudience(fieldVisibility.traits, audienceContext)}
                </p>
              )}
            </div>
            {previewMode === 'owner' && (
              <div className="shrink-0">
                <FieldVisibilityControl
                  fieldLabel={t('profile.traitsLabel')}
                  value={fieldVisibility.traits}
                  disabled={savingFieldKey === 'traits'}
                  onChange={(level) => void handleFieldVisibilityChange('traits', level)}
                  variant="icon"
                />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. LIFE HIGHLIGHTS CARD */}
      <section className="bg-white rounded-2xl border border-slate-200">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#05224C]">
                {t('profile.highlightsHeading')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('profile.highlightsSubtitle')}
              </p>
            </div>
            {previewMode === 'owner' && !highlightEditorOpen && (
              <button
                type="button"
                onClick={openNewHighlight}
                disabled={lifeHighlights.length >= 12}
                className="min-h-11 inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-[#05224C] shrink-0 self-start disabled:opacity-50 transition"
              >
                <Plus className="w-4 h-4" />
                <span>{t('profile.highlightsAdd')}</span>
              </button>
            )}
          </div>

          {previewMode === 'owner' && (
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                {describeFieldAudience(fieldVisibility.lifeHighlights, audienceContext)}
              </p>
              <div className="shrink-0">
                <FieldVisibilityControl
                  fieldLabel={t('profile.highlightsHeading')}
                  value={fieldVisibility.lifeHighlights}
                  disabled={savingFieldKey === 'lifeHighlights'}
                  onChange={(level) => void handleFieldVisibilityChange('lifeHighlights', level)}
                  variant="icon"
                />
              </div>
            </div>
          )}
        </div>

        {/* Inline lightweight editor for Life Highlights */}
        {previewMode === 'owner' && highlightEditorOpen && (
          <form
            onSubmit={handleSubmitHighlight}
            className="p-4 sm:px-6 bg-slate-50 border-b border-slate-200 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#05224C]">
                {editingHighlightId ? 'Edit life highlight' : 'Add life highlight'}
              </h3>
              <button
                type="button"
                onClick={() => setHighlightEditorOpen(false)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                {t('common.cancel')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Milestone or title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={hlTitle}
                  onChange={(e) => setHlTitle(e.target.value)}
                  placeholder={t('profile.highlightsTitlePlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Year or period
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={hlPeriod}
                  onChange={(e) => setHlPeriod(e.target.value)}
                  placeholder={t('profile.highlightsPeriodPlaceholder')}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Short note (optional)
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={hlDetail}
                onChange={(e) => setHlDetail(e.target.value)}
                placeholder={t('profile.highlightsDetailPlaceholder')}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setHighlightEditorOpen(false)}
                className="min-h-10 px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={savingHighlight}
                className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold disabled:opacity-60 transition"
              >
                {savingHighlight ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </form>
        )}

        <div className="px-4 sm:px-6 py-4">
          {!canShowHighlights ? (
            <p className="text-xs italic text-slate-400 py-2">
              {t('profile.previewHiddenNote')}
            </p>
          ) : lifeHighlights.length === 0 ? (
            <p className="text-sm italic text-slate-400 py-2">
              {t('profile.highlightsEmpty')}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {lifeHighlights.map((item) => (
                <li
                  key={item.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                      {item.period && (
                        <span className="text-xs font-medium text-slate-500 tabular-nums">
                          {item.period}
                        </span>
                      )}
                    </div>
                    {item.detail && (
                      <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                        {item.detail}
                      </p>
                    )}
                  </div>
                  {previewMode === 'owner' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditHighlight(item)}
                        aria-label={`Edit ${item.title}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#05224C] transition"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteHighlight(item.id)}
                        disabled={savingHighlight}
                        aria-label={`Remove ${item.title}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 transition disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 4. STORIES, PHOTOS & VOICE NOTES CARD */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#05224C]">
              {t('profile.storiesHeading')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('profile.storiesSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('family')}
            className="min-h-10 text-xs font-semibold text-sky-700 hover:text-[#05224C] self-start sm:self-auto"
          >
            {t('profile.openStoriesHub')} →
          </button>
        </div>

        <div className="p-4 sm:p-6">
          {previewMode === 'community' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-center gap-2">
              <Lock className="w-4 h-4 text-slate-500 shrink-0" />
              <span>
                Personal stories, photos, and voice notes are never visible to communities — only you or connected family accounts you explicitly pick.
              </span>
            </div>
          ) : (
            <PersonMemoriesPanel
              variant="modal"
              showPrompts={previewMode === 'owner'}
              lockedPersonNumericId={0}
              lockedPersonName="You"
              selfTreePersonId={userOverview?.person?.id}
              members={familyMembers}
              selfDisplayName={fullName}
            />
          )}
        </div>
      </section>

      {/* Connected Summary & Privacy Dashboard Bar */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
        <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
          {t('profile.summaryHeading')}
        </h2>
        <div className="grid grid-cols-3 gap-3 text-center">
          <button
            type="button"
            onClick={() => onNavigate('family')}
            className="min-h-16 p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
          >
            <Users className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
            <div className="text-lg font-bold text-[#05224C] tabular-nums">{stats.familyCount}</div>
            <div className="text-[11px] font-medium text-slate-500">{t('profile.familyMembersStat')}</div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('community')}
            className="min-h-16 p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
          >
            <Compass className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
            <div className="text-lg font-bold text-[#05224C] tabular-nums">{stats.communitiesCount}</div>
            <div className="text-[11px] font-medium text-slate-500">{t('profile.communitiesStat')}</div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('place')}
            className="min-h-16 p-3 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 transition group"
          >
            <MapPin className="w-4 h-4 mx-auto text-slate-600 group-hover:text-[#05224C] mb-1" />
            <div className="text-lg font-bold text-[#05224C] tabular-nums">{stats.placesCount}</div>
            <div className="text-[11px] font-medium text-slate-500">{t('profile.placesStat')}</div>
          </button>
        </div>

        <div className="p-4 rounded-xl bg-sky-50/60 border border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center space-x-2.5">
            <Settings className="w-4 h-4 text-sky-700 shrink-0" />
            <span>{t('profile.privacyBarText')}</span>
          </div>
          {onOpenPrivacyDashboard && (
            <button
              type="button"
              onClick={onOpenPrivacyDashboard}
              className="min-h-11 px-4 py-2 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition"
            >
              {t('profile.openPrivacyDashboard')}
            </button>
          )}
        </div>
      </section>

      {showAvatarStudio && (
        <Suspense fallback={null}>
          <AvatarStudioModal
            isOpen={showAvatarStudio}
            onClose={() => setShowAvatarStudio(false)}
            firstName={firstName}
            lastName={lastName}
            displayName={fullName}
            initialAvatarUrl={avatarUrl}
            initialAvatarStyle={avatarStyle}
            onSave={handleSaveAvatar}
          />
        </Suspense>
      )}
    </div>
  );
};

interface AboutFieldRowProps {
  icon?: React.ReactNode;
  label: string;
  value: string;
  emptyText: string;
  multiline?: boolean;
  visible: boolean;
  hiddenNote: string;
  fieldKey: PersonProfileFieldKey;
  visibility: FieldVisibilityLevel;
  audienceContext: AudienceContext;
  previewMode: PreviewMode;
  saving: boolean;
  onChangeVisibility: (level: FieldVisibilityLevel) => void;
}

const AboutFieldRow: React.FC<AboutFieldRowProps> = ({
  icon,
  label,
  value,
  emptyText,
  multiline = false,
  visible,
  hiddenNote,
  visibility,
  audienceContext,
  previewMode,
  saving,
  onChangeVisibility,
}) => {
  return (
    <div className="px-4 sm:px-6 py-4 flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          {icon}
          <span>{label}</span>
        </div>

        {!visible ? (
          <p className="text-xs italic text-slate-400">{hiddenNote}</p>
        ) : value ? (
          <p
            className={`text-sm text-slate-800 leading-relaxed ${
              multiline ? 'whitespace-pre-line' : ''
            }`}
          >
            {value}
          </p>
        ) : (
          <p className="text-sm italic text-slate-400">{emptyText}</p>
        )}

        {previewMode === 'owner' && (
          <p className="text-xs text-slate-500 pt-0.5">
            {describeFieldAudience(visibility, audienceContext)}
          </p>
        )}
      </div>

      {previewMode === 'owner' && (
        <div className="shrink-0">
          <FieldVisibilityControl
            fieldLabel={label}
            value={visibility}
            disabled={saving}
            onChange={onChangeVisibility}
            variant="icon"
          />
        </div>
      )}
    </div>
  );
};
