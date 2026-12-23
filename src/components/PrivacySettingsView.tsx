import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, ChevronRight, Lock, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  getMyProfileSectionsFs,
  getSuggestMeToPeopleFs,
  getUserCommunitiesFs,
  getUserFamilyFs,
  getUserPlacesFs,
  listMyCommunityMembershipsFs,
  listMyConnectionsFs,
  parsePlaceTargetFromLabel,
  saveProfilePhotoAudienceFs,
  saveProfileSectionFs,
  saveProfileSectionHeaderFs,
  setSuggestMeToPeopleFs,
} from '../lib/firestore-repo.ts';
import {
  PROFILE_AUDIENCE_OPTIONS,
  PROFILE_SECTION_KEYS,
  PROFILE_SECTION_META,
  formatAudienceLabel,
  resolveInitialSectionAudience,
} from '../lib/profile-sections.ts';
import { DEFAULT_AVATAR_STYLE, normalizeAvatarStyle } from '../lib/avatar-presets.ts';
import {
  normalizeFieldVisibility,
  normalizeLanguagesList,
  normalizeLifeHighlightsList,
  resolveInitialPhotoAudience,
} from '../lib/profile-visibility.ts';
import { normalizeUserTraitsList } from '../lib/trait-catalog.ts';
import type {
  CommunityWithConnection,
  FamilyMemberWithPerson,
  LifeHighlightItem,
  PersonConnectionRecord,
  PlaceWithConnection,
  ProfileAudienceLevel,
  ProfileSectionKey,
  ProfileSectionRecord,
  ProfileVerificationStatus,
} from '../types.ts';

export type PrivacyTargetKey = ProfileSectionKey | 'photo';

interface PrivacySettingsViewProps {
  initialSectionKey?: PrivacyTargetKey | null;
  onActiveSectionChange?: (sectionKey: PrivacyTargetKey | null) => void;
  onOpenPrivacyTools?: () => void;
  onPreviewProfile: () => void;
}

function formatHighlightEntry(item: LifeHighlightItem): string {
  return [item.period, item.title, item.detail].filter(Boolean).join(' · ');
}

export const PrivacySettingsView: React.FC<PrivacySettingsViewProps> = ({
  initialSectionKey = null,
  onActiveSectionChange,
  onOpenPrivacyTools,
  onPreviewProfile,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();

  const [loading, setLoading] = useState(true);
  const [sectionsMap, setSectionsMap] = useState<
    Partial<Record<ProfileSectionKey, ProfileSectionRecord>>
  >({});
  const [suggestMe, setSuggestMe] = useState(false);
  const [savingSuggestMe, setSavingSuggestMe] = useState(false);

  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [connections, setConnections] = useState<PersonConnectionRecord[]>([]);
  const [communities, setCommunities] = useState<CommunityWithConnection[]>([]);
  const [userPlaces, setUserPlaces] = useState<PlaceWithConnection[]>([]);
  const [verificationStatus, setVerificationStatus] =
    useState<ProfileVerificationStatus>('unverified');

  const [selectedSection, setSelectedSection] = useState<PrivacyTargetKey | null>(
    initialSectionKey,
  );
  const [savedPhotoAudience, setSavedPhotoAudience] = useState<ProfileAudienceLevel | null>(null);
  const [draftAudience, setDraftAudience] = useState<ProfileAudienceLevel>('family');
  const [savingAudience, setSavingAudience] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    setSelectedSection(initialSectionKey);
  }, [initialSectionKey]);

  const legacyFieldVisibility = useMemo(
    () =>
      normalizeFieldVisibility(
        userOverview?.profile?.fieldVisibility,
        userOverview?.profile?.visibility,
      ),
    [userOverview?.profile?.fieldVisibility, userOverview?.profile?.visibility],
  );
  const currentPhotoAudience: ProfileAudienceLevel = useMemo(
    () => resolveInitialPhotoAudience(savedPhotoAudience, legacyFieldVisibility.photo),
    [savedPhotoAudience, legacyFieldVisibility.photo],
  );

  const loadData = useCallback(async () => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;
    setLoading(true);
    try {
      const [secData, suggest, fam, conns, comms, places, memberships] = await Promise.all([
        getMyProfileSectionsFs(uid).catch(() => ({
          header: null,
          sections: {},
          photoAudience: null,
        })),
        getSuggestMeToPeopleFs(uid).catch(() => false),
        getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
        listMyConnectionsFs(uid).catch(() => [] as PersonConnectionRecord[]),
        getUserCommunitiesFs(uid).catch(() => [] as CommunityWithConnection[]),
        getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
        listMyCommunityMembershipsFs(uid).catch(() => []),
      ]);
      setSectionsMap(secData.sections);
      setSavedPhotoAudience(secData.photoAudience);
      setSuggestMe(suggest);
      setFamilyMembers(fam);
      setConnections(conns);
      setCommunities(comms);
      setUserPlaces(places);

      const hasVerified = memberships.some(
        (m) =>
          m.membership.status === 'confirmed' &&
          (m.membership.verificationTier === 'verified' ||
            m.membership.verificationTier === 'community_confirmed'),
      );
      const hasPending = memberships.some((m) => m.membership.status === 'pending');
      setVerificationStatus(
        hasVerified ? 'verified' : hasPending || currentUser.emailVerified ? 'pending' : 'unverified',
      );
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, currentUser?.emailVerified]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const firstName = userOverview?.person?.firstName || 'User';
  const lastName = userOverview?.person?.lastName || '';
  const fullName = `${firstName} ${lastName}`.trim() || currentUser?.displayName || 'GeoSmart Member';
  const tagline = userOverview?.profile?.tagline || userOverview?.profile?.occupation || '';
  const bio = userOverview?.profile?.bio || '';
  const languages = useMemo(
    () => normalizeLanguagesList(userOverview?.profile?.languages),
    [userOverview?.profile?.languages],
  );
  const currentCity =
    userOverview?.profile?.currentCity || userOverview?.profile?.currentResidenceSummary || '';
  const originSummary = userOverview?.profile?.originSummary || '';
  const traits = useMemo(
    () => normalizeUserTraitsList(userOverview?.profile?.traits),
    [userOverview?.profile?.traits],
  );
  const lifeHighlights = useMemo(
    () => normalizeLifeHighlightsList(userOverview?.profile?.lifeHighlights),
    [userOverview?.profile?.lifeHighlights],
  );

  const primaryOrigin = useMemo(() => {
    const saved = sectionsMap.places?.originPlace?.trim();
    if (saved) {
      return { name: saved, country: sectionsMap.places?.originCountry?.trim() || '' };
    }
    const primary = userPlaces.find(
      (p) => p.connectionType === 'origin' || p.connectionType === 'family_ancestral',
    );
    if (primary) return { name: primary.name || '', country: primary.country || '' };
    const parsed = originSummary ? parsePlaceTargetFromLabel(originSummary) : null;
    return parsed
      ? { name: parsed.name, country: parsed.country || '' }
      : { name: originSummary, country: '' };
  }, [sectionsMap.places, userPlaces, originSummary]);

  const getCurrentAudience = useCallback(
    (key: ProfileSectionKey): ProfileAudienceLevel => {
      const existing = sectionsMap[key];
      if (existing) return existing.audience;
      const hasExisting =
        key === 'about'
          ? Boolean(bio || languages.length > 0)
          : key === 'places'
            ? Boolean(primaryOrigin.name || currentCity)
            : key === 'family'
              ? familyMembers.length > 0
              : key === 'connections'
                ? connections.length > 0
                : key === 'communities'
                  ? communities.length > 0
                  : key === 'traits'
                    ? traits.length > 0
                    : Boolean(userOverview?.profile?.occupation || lifeHighlights.length > 0);
      return resolveInitialSectionAudience(key, hasExisting, legacyFieldVisibility);
    },
    [
      sectionsMap,
      bio,
      languages.length,
      primaryOrigin.name,
      currentCity,
      familyMembers.length,
      connections.length,
      communities.length,
      traits.length,
      userOverview?.profile?.occupation,
      lifeHighlights.length,
      legacyFieldVisibility,
    ],
  );

  useEffect(() => {
    if (selectedSection === 'photo') {
      setDraftAudience(currentPhotoAudience);
    } else if (selectedSection) {
      setDraftAudience(getCurrentAudience(selectedSection));
    }
  }, [selectedSection, getCurrentAudience, currentPhotoAudience]);

  const openSection = (key: PrivacyTargetKey) => {
    setFeedback(null);
    setSelectedSection(key);
    if (key === 'photo') {
      setDraftAudience(currentPhotoAudience);
    } else {
      setDraftAudience(getCurrentAudience(key));
    }
    onActiveSectionChange?.(key);
  };

  const persistHeader = async (
    nextSections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>>,
    nextSuggestMe: boolean,
    photoAudienceOverride?: ProfileAudienceLevel,
  ) => {
    if (!currentUser?.uid) return;
    const effectivePhotoAud = photoAudienceOverride ?? currentPhotoAudience;
    const exposePhotoInSectionHeader = effectivePhotoAud === 'everyone';
    const anyEveryone =
      effectivePhotoAud === 'everyone' ||
      PROFILE_SECTION_KEYS.some(
        (k) => (nextSections[k]?.audience || getCurrentAudience(k)) === 'everyone',
      );
    const allowedFamilyUids: string[] = Array.from(
      new Set(
        familyMembers
          .map((m) => m.linkedUid)
          .filter((id): id is string => typeof id === 'string' && Boolean(id)),
      ),
    );
    await saveProfileSectionHeaderFs(currentUser.uid, {
      displayName: fullName,
      tagline,
      avatarUrl: exposePhotoInSectionHeader ? userOverview?.profile?.avatarUrl || '' : '',
      avatarStyle: exposePhotoInSectionHeader
        ? normalizeAvatarStyle(userOverview?.profile?.avatarStyle)
        : DEFAULT_AVATAR_STYLE,
      verificationStatus,
      placeOfOriginName: primaryOrigin.name,
      placeOfOriginCountry: primaryOrigin.country,
      discoverable: Boolean(nextSuggestMe || anyEveryone),
      allowedFamilyUids,
    });
  };

  const handleSavePhotoVisibility = async () => {
    if (!currentUser?.uid || savingAudience) return;
    const uid = currentUser.uid;
    setSavingAudience(true);
    setFeedback(null);
    try {
      const savedAud = await saveProfilePhotoAudienceFs(uid, draftAudience);
      setSavedPhotoAudience(savedAud);
      await persistHeader(sectionsMap, suggestMe, savedAud);
      await refreshOverview();

      setSelectedSection(null);
      onActiveSectionChange?.(null);
      setFeedback({ kind: 'success', text: 'Saved' });
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === 'Saved' ? null : prev));
      }, 3200);
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't save that. Check your connection and try again.",
      });
    } finally {
      setSavingAudience(false);
    }
  };

  const handleSaveAudience = async () => {
    if (!currentUser?.uid || !selectedSection || selectedSection === 'photo' || savingAudience) return;
    const uid = currentUser.uid;
    const key = selectedSection;
    const existing = sectionsMap[key];
    setSavingAudience(true);
    setFeedback(null);
    try {
      const saved = await saveProfileSectionFs(uid, key, {
        audience: draftAudience,
        bio: key === 'about' ? existing?.bio ?? bio : '',
        languages: key === 'about' ? existing?.languages ?? languages : [],
        originPlace: key === 'places' ? existing?.originPlace ?? primaryOrigin.name : '',
        originCountry: key === 'places' ? existing?.originCountry ?? primaryOrigin.country : '',
        currentCity: key === 'places' ? existing?.currentCity ?? currentCity : '',
        work:
          key === 'highlights'
            ? existing?.work ?? (userOverview?.profile?.occupation || '')
            : '',
        school: key === 'highlights' ? existing?.school ?? '' : '',
        items:
          key === 'family'
            ? existing?.items ??
              familyMembers.map((m) => `${m.firstName} ${m.lastName}`.trim()).filter(Boolean)
            : key === 'connections'
              ? existing?.items ??
                connections.map((c) => (c.uidA === uid ? c.nameB : c.nameA)).filter(Boolean)
              : key === 'communities'
                ? existing?.items ?? communities.map((c) => c.name).filter(Boolean)
                : key === 'traits'
                  ? existing?.items ?? traits.map((t) => t.name).filter(Boolean)
                  : key === 'highlights'
                    ? existing?.items ?? lifeHighlights.map(formatHighlightEntry).filter(Boolean)
                    : [],
      });

      const nextSections = { ...sectionsMap, [key]: saved };
      setSectionsMap(nextSections);
      await persistHeader(nextSections, suggestMe);

      setSelectedSection(null);
      onActiveSectionChange?.(null);
      setFeedback({ kind: 'success', text: 'Saved' });
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === 'Saved' ? null : prev));
      }, 3200);
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't save that. Check your connection and try again.",
      });
    } finally {
      setSavingAudience(false);
    }
  };

  const handleToggleSuggestMe = async () => {
    if (!currentUser?.uid || savingSuggestMe) return;
    const nextVal = !suggestMe;
    setSuggestMe(nextVal);
    setSavingSuggestMe(true);
    setFeedback(null);
    try {
      await setSuggestMeToPeopleFs(currentUser.uid, nextVal);
      await persistHeader(sectionsMap, nextVal);
      setFeedback({ kind: 'success', text: 'Saved' });
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === 'Saved' ? null : prev));
      }, 2800);
    } catch {
      setSuggestMe(!nextVal);
      setFeedback({
        kind: 'error',
        text: "We couldn't update that setting. Check your connection and try again.",
      });
    } finally {
      setSavingSuggestMe(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-4 space-y-3">
        <div className="h-4 w-56 animate-pulse rounded bg-gs-field" />
        <div className="h-80 w-full animate-pulse rounded-2xl bg-gs-surface border border-gs-border" />
        <div className="h-24 w-full animate-pulse rounded-2xl bg-gs-surface border border-gs-border" />
      </div>
    );
  }

  // DETAIL VIEW: "Who can see your profile photo?"
  if (selectedSection === 'photo') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
              feedback.kind === 'success'
                ? 'bg-gs-success-bg text-gs-success-fg'
                : 'bg-gs-error-bg text-gs-error-fg'
            }`}
          >
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">{feedback.text}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setFeedback(null)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3">
          <div className="flex items-center gap-3">
            <Camera className="h-[22px] w-[22px] shrink-0 text-gs-green" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold text-gs-text break-words">Profile photo</h2>
              <p className="text-[13px] text-gs-muted">
                Choose who can see your profile picture. New photos start private by default.
              </p>
            </div>
          </div>
        </section>

        <div role="radiogroup" aria-label="Audience for Profile photo" className="space-y-2">
          {PROFILE_AUDIENCE_OPTIONS.map((opt) => {
            const selected = draftAudience === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setDraftAudience(opt.value)}
                className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-2.5 text-left transition ${
                  selected
                    ? 'border-2 border-gs-green bg-gs-green-tint'
                    : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold text-gs-text">{opt.label}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-gs-muted">
                    {opt.description}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                    selected ? 'border-gs-green' : 'border-gs-muted'
                  }`}
                >
                  {selected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
                </span>
              </button>
            );
          })}
        </div>

        <div>
          <button
            type="button"
            onClick={onPreviewProfile}
            className="inline-flex min-h-11 items-center text-[14px] font-bold text-gs-green hover:underline"
          >
            Preview your profile as others see it
          </button>
        </div>

        <button
          type="button"
          disabled={savingAudience}
          onClick={() => void handleSavePhotoVisibility()}
          className="h-[52px] w-full rounded-[26px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
        >
          {savingAudience ? 'Saving…' : 'Save'}
        </button>
      </div>
    );
  }

  // DETAIL VIEW: "Who can see this?"
  if (selectedSection) {
    const meta = PROFILE_SECTION_META[selectedSection];
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
              feedback.kind === 'success'
                ? 'bg-gs-success-bg text-gs-success-fg'
                : 'bg-gs-error-bg text-gs-error-fg'
            }`}
          >
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1">{feedback.text}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setFeedback(null)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Section context card */}
        <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3">
          <div className="flex items-center gap-3">
            <Lock className="h-[22px] w-[22px] shrink-0 text-gs-green" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold text-gs-text break-words">{meta.title}</h2>
              <p className="text-[13px] text-gs-muted">
                Choose who can see this part of your profile.
              </p>
            </div>
          </div>
        </section>

        {/* Four audience choices */}
        <div role="radiogroup" aria-label={`Audience for ${meta.title}`} className="space-y-2">
          {PROFILE_AUDIENCE_OPTIONS.map((opt) => {
            const selected = draftAudience === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setDraftAudience(opt.value)}
                className={`flex min-h-[72px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-2.5 text-left transition ${
                  selected
                    ? 'border-2 border-gs-green bg-gs-green-tint'
                    : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold text-gs-text">{opt.label}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-gs-muted">
                    {opt.description}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                    selected ? 'border-gs-green' : 'border-gs-muted'
                  }`}
                >
                  {selected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
                </span>
              </button>
            );
          })}
        </div>

        {/* Preview link */}
        <div>
          <button
            type="button"
            onClick={onPreviewProfile}
            className="inline-flex min-h-11 items-center text-[14px] font-bold text-gs-green hover:underline"
          >
            Preview your profile as others see it
          </button>
        </div>

        {/* Primary Save button */}
        <button
          type="button"
          disabled={savingAudience}
          onClick={() => void handleSaveAudience()}
          className="h-[52px] w-full rounded-[26px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
        >
          {savingAudience ? 'Saving…' : 'Save'}
        </button>
      </div>
    );
  }

  // OVERVIEW VIEW: "Who sees what"
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
            feedback.kind === 'success'
              ? 'bg-gs-success-bg text-gs-success-fg'
              : 'bg-gs-error-bg text-gs-error-fg'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1">{feedback.text}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <p className="text-[13px] text-gs-muted">
        Choose who can see each part of your profile.
      </p>

      {/* Every section with its audience */}
      <section
        aria-label="Profile section audiences"
        className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
      >
        <button
          type="button"
          onClick={() => openSection('photo')}
          className="flex min-h-[56px] w-full items-center gap-2 py-2 text-left transition hover:opacity-90"
        >
          <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
            Profile photo
          </span>
          <span className="shrink-0 text-right text-[13px] text-gs-muted">
            {formatAudienceLabel(currentPhotoAudience)}
          </span>
          <ChevronRight className="h-[18px] w-[18px] shrink-0 text-gs-muted" aria-hidden="true" />
        </button>
        {PROFILE_SECTION_KEYS.map((key) => {
          const meta = PROFILE_SECTION_META[key];
          const audience = getCurrentAudience(key);
          return (
            <button
              key={key}
              type="button"
              onClick={() => openSection(key)}
              className="flex min-h-[56px] w-full items-center gap-2 py-2 text-left transition hover:opacity-90"
            >
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                {meta.title}
              </span>
              <span className="shrink-0 text-right text-[13px] text-gs-muted">
                {formatAudienceLabel(audience)}
              </span>
              <ChevronRight className="h-[18px] w-[18px] shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          );
        })}
      </section>

      {/* "Privacy tools" row under the list of profile sections */}
      {onOpenPrivacyTools && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface">
          <button
            type="button"
            onClick={onOpenPrivacyTools}
            className="flex min-h-[68px] w-full items-center gap-3 px-3.5 py-3 text-left transition hover:opacity-90"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Lock className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-gs-text">Privacy tools</span>
              <span className="mt-0.5 block text-[13px] leading-[1.35] text-gs-muted">
                Sharing history, consents, branch permissions and blocked relatives.
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* "Suggest me to people who may know me" switch */}
      <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-bold text-gs-text">
              Suggest me to people who may know me
            </h2>
            <p className="mt-0.5 text-[13px] leading-snug text-gs-muted">
              Uses places, communities and connections you share. Only for the audiences above.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={suggestMe}
            aria-label="Suggest me to people who may know me"
            disabled={savingSuggestMe}
            onClick={() => void handleToggleSuggestMe()}
            className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-60"
          >
            <span
              className={`relative block h-8 w-[52px] rounded-2xl transition-colors ${
                suggestMe ? 'bg-gs-green' : 'bg-gs-border'
              }`}
            >
              <span
                className={`absolute top-[3px] block h-[26px] w-[26px] rounded-full bg-gs-surface transition-all ${
                  suggestMe ? 'right-[3px]' : 'left-[3px]'
                }`}
              />
            </span>
          </button>
        </div>
      </section>

      {/* Direct preview link */}
      <div className="px-1">
        <button
          type="button"
          onClick={onPreviewProfile}
          className="inline-flex min-h-11 items-center text-[14px] font-bold text-gs-green hover:underline"
        >
          Preview your profile as others see it
        </button>
      </div>
    </div>
  );
};
