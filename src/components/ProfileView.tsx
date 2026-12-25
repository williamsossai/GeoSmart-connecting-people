import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { TraitCatalogPicker } from './TraitCatalogPicker.tsx';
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
  updateUserAvatarFs,
  updateUserProfileFs,
} from '../lib/firestore-repo.ts';
import {
  PROFILE_SECTION_KEYS,
  PROFILE_SECTION_META,
  canViewerRoleSeeAudience,
  formatAudienceLabel,
  formatVisibleToLabel,
  resolveInitialSectionAudience,
} from '../lib/profile-sections.ts';
import {
  normalizeFieldVisibility,
  normalizeLanguagesList,
  normalizeLifeHighlightsList,
  resolveInitialPhotoAudience,
  SUGGESTED_PROFILE_LANGUAGES,
} from '../lib/profile-visibility.ts';
import {
  DEFAULT_AVATAR_STYLE,
  normalizeAvatarStyle,
  type AvatarStyle,
} from '../lib/avatar-presets.ts';
import { familyGenderOptions } from '../lib/family-relationships.ts';
import { normalizeUserTraitsList } from '../lib/trait-catalog.ts';
import type {
  CommunityWithConnection,
  FamilyMemberWithPerson,
  LifeHighlightItem,
  PersonConnectionRecord,
  PlaceTarget,
  PlaceWithConnection,
  ProfileAudienceLevel,
  ProfileSectionKey,
  ProfileSectionRecord,
  ProfileVerificationStatus,
  UserTraitSelection,
} from '../types.ts';

const AvatarStudioModal = lazy(() =>
  import('./AvatarStudioModal.tsx').then((m) => ({ default: m.AvatarStudioModal })),
);

export type ProfilePreviewViewer = 'owner' | 'everyone' | 'connection' | 'family';

interface ProfileViewProps {
  onNavigate: (tab: 'family' | 'community' | 'place' | 'connections') => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenPrivacySection?: (sectionKey: ProfileSectionKey) => void;
  onOpenPrivacyOverview?: () => void;
  openTraitsSignal?: number;
  initialPreviewMode?: ProfilePreviewViewer;
  onExitPreview?: () => void;
}

function formatHighlightEntry(item: LifeHighlightItem): string {
  return [item.period, item.title, item.detail].filter(Boolean).join(' · ');
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onNavigate,
  onOpenPlace,
  onOpenPrivacySection,
  onOpenPrivacyOverview,
  openTraitsSignal,
  initialPreviewMode = 'owner',
  onExitPreview,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();

  const [loadingSections, setLoadingSections] = useState(true);
  const [sectionsMap, setSectionsMap] = useState<
    Partial<Record<ProfileSectionKey, ProfileSectionRecord>>
  >({});
  const [savedPhotoAudience, setSavedPhotoAudience] = useState<ProfileAudienceLevel | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [connections, setConnections] = useState<PersonConnectionRecord[]>([]);
  const [communities, setCommunities] = useState<CommunityWithConnection[]>([]);
  const [userPlaces, setUserPlaces] = useState<PlaceWithConnection[]>([]);
  const [verificationStatus, setVerificationStatus] =
    useState<ProfileVerificationStatus>('unverified');
  const [suggestMe, setSuggestMe] = useState(false);

  const [expandedSection, setExpandedSection] = useState<ProfileSectionKey | null>('about');
  const [editingSection, setEditingSection] = useState<
    'header' | 'about' | 'places' | 'traits' | 'highlights' | null
  >(null);
  const [previewViewer, setPreviewViewer] = useState<ProfilePreviewViewer>(initialPreviewMode);
  const [showAvatarStudio, setShowAvatarStudio] = useState(false);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Header inline edit state
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editTagline, setEditTagline] = useState('');
  const [editGender, setEditGender] = useState('unspecified');

  // About inline edit state
  const [editBio, setEditBio] = useState('');
  const [editLanguages, setEditLanguages] = useState<string[]>([]);
  const [customLanguage, setCustomLanguage] = useState('');

  // Places inline edit state
  const [editOriginPlace, setEditOriginPlace] = useState('');
  const [editOriginCountry, setEditOriginCountry] = useState('');
  const [editCurrentCity, setEditCurrentCity] = useState('');

  // Traits inline edit state
  const [editTraits, setEditTraits] = useState<UserTraitSelection[]>([]);

  // Highlights (including optional work & school) inline edit state
  const [editWork, setEditWork] = useState('');
  const [editSchool, setEditSchool] = useState('');
  const [editHighlights, setEditHighlights] = useState<LifeHighlightItem[]>([]);
  const [newHlTitle, setNewHlTitle] = useState('');
  const [newHlPeriod, setNewHlPeriod] = useState('');
  const [newHlDetail, setNewHlDetail] = useState('');

  const sectionRefs = useRef<Partial<Record<ProfileSectionKey, HTMLDivElement | null>>>({});
  const hasSyncedInitialRef = useRef(false);

  useEffect(() => {
    setPreviewViewer(initialPreviewMode);
  }, [initialPreviewMode]);

  const legacyFieldVisibility = useMemo(
    () =>
      normalizeFieldVisibility(
        userOverview?.profile?.fieldVisibility,
        userOverview?.profile?.visibility,
      ),
    [userOverview?.profile?.fieldVisibility, userOverview?.profile?.visibility],
  );

  const firstName = userOverview?.person?.firstName || 'User';
  const lastName = userOverview?.person?.lastName || '';
  const selfGender = userOverview?.person?.gender || 'unspecified';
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
  const avatarUrl = userOverview?.profile?.avatarUrl || null;
  const avatarStyle = userOverview?.profile?.avatarStyle || null;
  const photoAudience: ProfileAudienceLevel = useMemo(
    () => resolveInitialPhotoAudience(savedPhotoAudience, legacyFieldVisibility.photo),
    [savedPhotoAudience, legacyFieldVisibility.photo],
  );

  const workValue = sectionsMap.highlights?.work || userOverview?.profile?.occupation || '';
  const schoolValue = sectionsMap.highlights?.school || '';

  const primaryOriginPlace = useMemo(() => {
    const saved = sectionsMap.places?.originPlace?.trim();
    if (saved) {
      return {
        name: saved,
        country: sectionsMap.places?.originCountry?.trim() || '',
      };
    }
    const primary = userPlaces.find(
      (p) => p.connectionType === 'origin' || p.connectionType === 'family_ancestral',
    );
    if (primary) {
      return {
        name: primary.name || '',
        country: primary.country || '',
      };
    }
    if (originSummary) {
      const parsed = parsePlaceTargetFromLabel(originSummary);
      if (parsed) {
        return { name: parsed.name, country: parsed.country || '' };
      }
      return { name: originSummary, country: '' };
    }
    return { name: '', country: '' };
  }, [sectionsMap.places, userPlaces, originSummary]);

  const showTempFeedback = (kind: 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
    if (kind === 'success') {
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === text ? null : prev));
      }, 3600);
    }
  };

  const getSectionAudience = useCallback(
    (key: ProfileSectionKey): ProfileAudienceLevel => {
      const existing = sectionsMap[key];
      if (existing) return existing.audience;
      const hasExisting =
        key === 'about'
          ? Boolean(bio || languages.length > 0)
          : key === 'places'
            ? Boolean(primaryOriginPlace.name || currentCity)
            : key === 'family'
              ? familyMembers.length > 0
              : key === 'connections'
                ? connections.length > 0
                : key === 'communities'
                  ? communities.length > 0
                  : key === 'traits'
                    ? traits.length > 0
                    : Boolean(workValue || schoolValue || lifeHighlights.length > 0);
      return resolveInitialSectionAudience(key, hasExisting, legacyFieldVisibility);
    },
    [
      sectionsMap,
      bio,
      languages.length,
      primaryOriginPlace.name,
      currentCity,
      familyMembers.length,
      connections.length,
      communities.length,
      traits.length,
      workValue,
      schoolValue,
      lifeHighlights.length,
      legacyFieldVisibility,
    ],
  );

  const loadAllProfileData = useCallback(async () => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;
    setLoadingSections(true);
    try {
      const [secData, fam, conns, comms, places, memberships, suggest] = await Promise.all([
        getMyProfileSectionsFs(uid).catch(() => ({
          header: null,
          sections: {},
          photoAudience: null,
        })),
        getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
        listMyConnectionsFs(uid).catch(() => [] as PersonConnectionRecord[]),
        getUserCommunitiesFs(uid).catch(() => [] as CommunityWithConnection[]),
        getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
        listMyCommunityMembershipsFs(uid).catch(() => []),
        getSuggestMeToPeopleFs(uid).catch(() => false),
      ]);

      setSectionsMap(secData.sections);
      setSavedPhotoAudience(secData.photoAudience);
      setFamilyMembers(fam);
      setConnections(conns);
      setCommunities(comms);
      setUserPlaces(places);
      setSuggestMe(suggest);

      const hasVerifiedMembership = memberships.some(
        (m) => m.membership.status === 'confirmed' && m.membership.verificationTier === 'verified',
      );
      const hasCommunityConfirmed = memberships.some(
        (m) =>
          m.membership.status === 'confirmed' &&
          (m.membership.verificationTier === 'community_confirmed' ||
            m.membership.verificationTier === 'verified'),
      );
      const hasPending = memberships.some((m) => m.membership.status === 'pending');

      const nextVer: ProfileVerificationStatus =
        hasVerifiedMembership || hasCommunityConfirmed
          ? 'verified'
          : hasPending || currentUser.emailVerified
            ? 'pending'
            : 'unverified';
      setVerificationStatus(nextVer);
    } finally {
      setLoadingSections(false);
    }
  }, [currentUser?.uid, currentUser?.emailVerified]);

  useEffect(() => {
    void loadAllProfileData();
  }, [loadAllProfileData]);

  // Open traits editor when navigated via Family > Traits "Add my traits"
  useEffect(() => {
    if (!openTraitsSignal) return;
    setPreviewViewer('owner');
    setExpandedSection('traits');
    setEditTraits(traits);
    setEditingSection('traits');
    const id = window.setTimeout(() => {
      sectionRefs.current.traits?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(id);
  }, [openTraitsSignal, traits]);

  const buildAllowedFamilyUids = useCallback((): string[] => {
    return Array.from(
      new Set(
        familyMembers
          .map((m) => m.linkedUid)
          .filter((id): id is string => typeof id === 'string' && Boolean(id)),
      ),
    );
  }, [familyMembers]);

  const persistHeader = useCallback(
    async (
      overrides?: Partial<{
        displayName: string;
        tagline: string;
        avatarUrl: string;
        avatarStyle: AvatarStyle;
        photoAudience: ProfileAudienceLevel;
        placeOfOriginName: string;
        placeOfOriginCountry: string;
        nextSections: Partial<Record<ProfileSectionKey, ProfileSectionRecord>>;
      }>,
    ) => {
      if (!currentUser?.uid) return;
      const mergedSections = overrides?.nextSections || sectionsMap;
      const effectivePhotoAud = overrides?.photoAudience ?? photoAudience;
      const exposePhotoInSectionHeader = effectivePhotoAud === 'everyone';
      const anyEveryone =
        effectivePhotoAud === 'everyone' ||
        PROFILE_SECTION_KEYS.some(
          (k) => (mergedSections[k]?.audience || getSectionAudience(k)) === 'everyone',
        );
      await saveProfileSectionHeaderFs(currentUser.uid, {
        displayName: overrides?.displayName ?? fullName,
        tagline: overrides?.tagline ?? tagline,
        avatarUrl: exposePhotoInSectionHeader ? (overrides?.avatarUrl ?? (avatarUrl || '')) : '',
        avatarStyle: exposePhotoInSectionHeader
          ? (overrides?.avatarStyle ?? normalizeAvatarStyle(avatarStyle))
          : DEFAULT_AVATAR_STYLE,
        verificationStatus,
        placeOfOriginName: overrides?.placeOfOriginName ?? primaryOriginPlace.name,
        placeOfOriginCountry: overrides?.placeOfOriginCountry ?? primaryOriginPlace.country,
        discoverable: Boolean(suggestMe || anyEveryone),
        allowedFamilyUids: buildAllowedFamilyUids(),
      });
    },
    [
      currentUser?.uid,
      sectionsMap,
      photoAudience,
      getSectionAudience,
      fullName,
      tagline,
      avatarUrl,
      avatarStyle,
      verificationStatus,
      primaryOriginPlace.name,
      primaryOriginPlace.country,
      suggestMe,
      buildAllowedFamilyUids,
    ],
  );

  // One-time silent initial sync so backend per-section docs stay up to date for other viewers
  useEffect(() => {
    if (loadingSections || !currentUser?.uid || !userOverview || hasSyncedInitialRef.current) {
      return;
    }
    hasSyncedInitialRef.current = true;
    const uid = currentUser.uid;
    const missingKeys = PROFILE_SECTION_KEYS.filter((k) => !sectionsMap[k]);
    if (missingKeys.length === 0) return;

    const familyItems = familyMembers
      .map((m) => `${m.firstName} ${m.lastName}`.trim())
      .filter(Boolean)
      .slice(0, 30);
    const connItems = connections
      .map((c) => (c.uidA === uid ? c.nameB : c.nameA))
      .filter(Boolean)
      .slice(0, 30);
    const commItems = communities.map((c) => c.name).filter(Boolean).slice(0, 30);
    const traitItems = traits.map((t) => t.name).filter(Boolean).slice(0, 30);
    const hlItems = lifeHighlights.map(formatHighlightEntry).filter(Boolean).slice(0, 30);

    void Promise.all(
      missingKeys.map((key) =>
        saveProfileSectionFs(uid, key, {
          audience: getSectionAudience(key),
          bio: key === 'about' ? bio : '',
          languages: key === 'about' ? languages : [],
          originPlace: key === 'places' ? primaryOriginPlace.name : '',
          originCountry: key === 'places' ? primaryOriginPlace.country : '',
          currentCity: key === 'places' ? currentCity : '',
          work: key === 'highlights' ? workValue : '',
          school: key === 'highlights' ? schoolValue : '',
          items:
            key === 'family'
              ? familyItems
              : key === 'connections'
                ? connItems
                : key === 'communities'
                  ? commItems
                  : key === 'traits'
                    ? traitItems
                    : key === 'highlights'
                      ? hlItems
                      : [],
        }).catch(() => null),
      ),
    ).then((created) => {
      const next: Partial<Record<ProfileSectionKey, ProfileSectionRecord>> = { ...sectionsMap };
      created.forEach((rec) => {
        if (rec) next[rec.sectionKey] = rec;
      });
      setSectionsMap(next);
      void persistHeader({ nextSections: next }).catch(() => undefined);
    });
  }, [
    loadingSections,
    currentUser?.uid,
    userOverview,
    sectionsMap,
    familyMembers,
    connections,
    communities,
    traits,
    lifeHighlights,
    bio,
    languages,
    primaryOriginPlace.name,
    primaryOriginPlace.country,
    currentCity,
    workValue,
    schoolValue,
    getSectionAudience,
    persistHeader,
  ]);

  // Completeness prompt: asks for ONE missing item at a time
  const completeness = useMemo(() => {
    const checks: Array<{
      id: string;
      done: boolean;
      nextLabel: string;
      action: () => void;
    }> = [
      {
        id: 'origin',
        done: Boolean(primaryOriginPlace.name),
        nextLabel: 'Next: add your place of origin',
        action: () => {
          setExpandedSection('places');
          setEditOriginPlace(primaryOriginPlace.name);
          setEditOriginCountry(primaryOriginPlace.country);
          setEditCurrentCity(currentCity);
          setEditingSection('places');
          sectionRefs.current.places?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
      },
      {
        id: 'about',
        done: Boolean(bio.trim()),
        nextLabel: 'Next: write a short About me',
        action: () => {
          setExpandedSection('about');
          setEditBio(bio);
          setEditLanguages(languages);
          setEditingSection('about');
          sectionRefs.current.about?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
      },
      {
        id: 'summary',
        done: Boolean(tagline.trim()),
        nextLabel: 'Next: add a one-line summary',
        action: () => {
          setEditFirstName(firstName);
          setEditLastName(lastName);
          setEditTagline(tagline);
          setEditingSection('header');
        },
      },
      {
        id: 'traits',
        done: traits.length > 0,
        nextLabel: 'Next: choose your interests and traits',
        action: () => {
          setExpandedSection('traits');
          setEditTraits(traits);
          setEditingSection('traits');
          sectionRefs.current.traits?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
      },
      {
        id: 'highlights',
        done: Boolean(workValue.trim() || schoolValue.trim() || lifeHighlights.length > 0),
        nextLabel: 'Next: add a life highlight or work and school',
        action: () => {
          setExpandedSection('highlights');
          setEditWork(workValue);
          setEditSchool(schoolValue);
          setEditHighlights(lifeHighlights);
          setEditingSection('highlights');
          sectionRefs.current.highlights?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
      },
      {
        id: 'family',
        done: familyMembers.length > 0,
        nextLabel: 'Next: add your first family member',
        action: () => onNavigate('family'),
      },
    ];
    const doneCount = checks.filter((c) => c.done).length;
    const percent = Math.round((doneCount / checks.length) * 100);
    const nextItem = checks.find((c) => !c.done) || null;
    return { percent, nextItem };
  }, [
    primaryOriginPlace.name,
    primaryOriginPlace.country,
    currentCity,
    bio,
    languages,
    tagline,
    firstName,
    lastName,
    traits,
    workValue,
    schoolValue,
    lifeHighlights,
    familyMembers.length,
    onNavigate,
  ]);

  const openSectionEditor = (key: ProfileSectionKey) => {
    setFeedback(null);
    setExpandedSection(key);
    if (key === 'about') {
      setEditBio(bio);
      setEditLanguages(languages);
      setCustomLanguage('');
      setEditingSection('about');
    } else if (key === 'places') {
      setEditOriginPlace(primaryOriginPlace.name);
      setEditOriginCountry(primaryOriginPlace.country);
      setEditCurrentCity(currentCity);
      setEditingSection('places');
    } else if (key === 'traits') {
      setEditTraits(traits);
      setEditingSection('traits');
    } else if (key === 'highlights') {
      setEditWork(workValue);
      setEditSchool(schoolValue);
      setEditHighlights(lifeHighlights);
      setNewHlTitle('');
      setNewHlPeriod('');
      setNewHlDetail('');
      setEditingSection('highlights');
    } else if (key === 'family') {
      onNavigate('family');
    } else if (key === 'connections') {
      onNavigate('connections');
    } else if (key === 'communities') {
      onNavigate('community');
    }
  };

  const handleSaveHeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || saving) return;
    if (!editFirstName.trim()) {
      showTempFeedback('error', 'Please enter your first name.');
      return;
    }
    setSaving(true);
    try {
      const nextDisplayName = `${editFirstName.trim()} ${editLastName.trim()}`.trim();
      await Promise.all([
        updateUserProfileFs(currentUser.uid, {
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          tagline: editTagline.trim(),
          gender: editGender,
        }),
        persistHeader({
          displayName: nextDisplayName,
          tagline: editTagline.trim(),
        }),
      ]);
      setEditingSection(null);
      showTempFeedback('success', 'Saved');
      void refreshOverview();
    } catch {
      showTempFeedback('error', "We couldn't save that. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAbout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || saving) return;
    setSaving(true);
    try {
      const cleanedLangs = normalizeLanguagesList(editLanguages);
      const audience = getSectionAudience('about');
      const [, rec] = await Promise.all([
        updateUserProfileFs(currentUser.uid, {
          bio: editBio.trim(),
          languages: cleanedLangs,
        }),
        saveProfileSectionFs(currentUser.uid, 'about', {
          audience,
          bio: editBio.trim(),
          languages: cleanedLangs,
        }),
      ]);
      const nextSections = { ...sectionsMap, about: rec };
      setSectionsMap(nextSections);
      setEditingSection(null);
      showTempFeedback('success', 'Saved');
      void persistHeader({ nextSections });
      void refreshOverview();
    } catch {
      showTempFeedback('error', "We couldn't save that. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleSavePlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || saving) return;
    setSaving(true);
    try {
      const cleanOrigin = editOriginPlace.trim();
      const cleanCountry = editOriginCountry.trim();
      const cleanCity = editCurrentCity.trim();
      const nextOriginSummary = [cleanOrigin, cleanCountry].filter(Boolean).join(', ');
      const audience = getSectionAudience('places');
      const [, rec] = await Promise.all([
        updateUserProfileFs(currentUser.uid, {
          originSummary: nextOriginSummary,
          currentCity: cleanCity,
          currentResidenceSummary: cleanCity,
        }),
        saveProfileSectionFs(currentUser.uid, 'places', {
          audience,
          originPlace: cleanOrigin,
          originCountry: cleanCountry,
          currentCity: cleanCity,
        }),
      ]);
      const nextSections = { ...sectionsMap, places: rec };
      setSectionsMap(nextSections);
      setEditingSection(null);
      showTempFeedback('success', 'Saved');
      void persistHeader({
        placeOfOriginName: cleanOrigin,
        placeOfOriginCountry: cleanCountry,
        nextSections,
      });
      void refreshOverview();
    } catch {
      showTempFeedback('error', "We couldn't save that. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTraits = async () => {
    if (!currentUser?.uid || saving) return;
    setSaving(true);
    try {
      const cleanTraits = normalizeUserTraitsList(editTraits);
      const audience = getSectionAudience('traits');
      const [, rec] = await Promise.all([
        updateUserProfileFs(currentUser.uid, {
          traits: cleanTraits,
        }),
        saveProfileSectionFs(currentUser.uid, 'traits', {
          audience,
          items: cleanTraits.map((t) => t.name),
        }),
      ]);
      const nextSections = { ...sectionsMap, traits: rec };
      setSectionsMap(nextSections);
      setEditingSection(null);
      showTempFeedback('success', 'Saved');
      void persistHeader({ nextSections });
      void refreshOverview();
    } catch {
      showTempFeedback('error', "We couldn't save that. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveHighlights = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || saving) return;
    setSaving(true);
    try {
      const nextList = [...editHighlights];
      if (newHlTitle.trim()) {
        nextList.push({
          id: `hl_${Date.now().toString(36)}`,
          title: newHlTitle.trim().slice(0, 120),
          period: newHlPeriod.trim().slice(0, 40),
          detail: newHlDetail.trim().slice(0, 400),
        });
      }
      const cleanHighlights = normalizeLifeHighlightsList(nextList);
      const audience = getSectionAudience('highlights');
      const [, rec] = await Promise.all([
        updateUserProfileFs(currentUser.uid, {
          lifeHighlights: cleanHighlights,
          occupation: editWork.trim() || userOverview?.profile?.occupation || '',
        }),
        saveProfileSectionFs(currentUser.uid, 'highlights', {
          audience,
          work: editWork.trim(),
          school: editSchool.trim(),
          items: cleanHighlights.map(formatHighlightEntry),
        }),
      ]);
      const nextSections = { ...sectionsMap, highlights: rec };
      setSectionsMap(nextSections);
      setEditingSection(null);
      setNewHlTitle('');
      setNewHlPeriod('');
      setNewHlDetail('');
      showTempFeedback('success', 'Saved');
      void persistHeader({ nextSections });
      void refreshOverview();
    } catch {
      showTempFeedback('error', "We couldn't save that. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAvatar = async (next: {
    avatarUrl: string | null;
    avatarStyle: AvatarStyle;
    photoAudience: ProfileAudienceLevel;
  }) => {
    if (!currentUser?.uid) return;
    const [, savedAud] = await Promise.all([
      updateUserAvatarFs(currentUser.uid, {
        avatarUrl: next.avatarUrl,
        avatarStyle: next.avatarStyle,
      }),
      saveProfilePhotoAudienceFs(currentUser.uid, next.photoAudience, {
        avatarUrl: next.avatarUrl,
        avatarStyle: next.avatarStyle,
      }),
    ]);
    setSavedPhotoAudience(savedAud);
    showTempFeedback('success', 'Saved');
    void persistHeader({
      avatarUrl: next.avatarUrl || '',
      avatarStyle: next.avatarStyle,
      photoAudience: savedAud,
    });
    void refreshOverview();
  };

  const isPreview = previewViewer !== 'owner';
  const canPreviewViewerSeePhoto = canViewerRoleSeeAudience(photoAudience, previewViewer);

  const visibleSectionsForRender = useMemo(() => {
    if (!isPreview) return PROFILE_SECTION_KEYS;
    return PROFILE_SECTION_KEYS.filter((key) => {
      const aud = getSectionAudience(key);
      if (!canViewerRoleSeeAudience(aud, previewViewer)) return false;
      // In preview mode, hide sections with no content too (matching other-person view)
      if (key === 'about') return Boolean(bio.trim() || languages.length > 0);
      if (key === 'places') return Boolean(primaryOriginPlace.name || currentCity);
      if (key === 'family') return familyMembers.length > 0;
      if (key === 'connections') return connections.length > 0;
      if (key === 'communities') return communities.length > 0;
      if (key === 'traits') return traits.length > 0;
      return Boolean(workValue.trim() || schoolValue.trim() || lifeHighlights.length > 0);
    });
  }, [
    isPreview,
    previewViewer,
    getSectionAudience,
    bio,
    languages.length,
    primaryOriginPlace.name,
    currentCity,
    familyMembers.length,
    connections.length,
    communities.length,
    traits.length,
    workValue,
    schoolValue,
    lifeHighlights.length,
  ]);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
      {/* Preview mode bar */}
      {isPreview && (
        <section
          aria-label="Profile preview controls"
          className="rounded-2xl border border-gs-green/30 bg-gs-green-tint p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-bold text-gs-green">
              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Preview as others see you</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreviewViewer('owner');
                onExitPreview?.();
              }}
              className="inline-flex min-h-11 items-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[13px] font-bold text-gs-green"
            >
              Exit preview
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-gs-surface p-1 border border-gs-border">
            {(
              [
                { id: 'everyone', label: 'Everyone' },
                { id: 'connection', label: 'Connection' },
                { id: 'family', label: 'Family' },
              ] as const
            ).map((opt) => {
              const active = previewViewer === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreviewViewer(opt.id)}
                  className={`min-h-11 rounded-lg px-2 text-[13px] font-bold transition ${
                    active ? 'bg-gs-green text-gs-surface' : 'text-gs-muted hover:text-gs-text'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Feedback banner */}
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
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-gs-text/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 1. IDENTITY HEADER CARD */}
      <section
        aria-label="Identity summary"
        className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
      >
        <div className="flex items-center gap-3.5">
          <div className="relative shrink-0">
            <UserAvatar
              firstName={firstName}
              lastName={lastName}
              avatarUrl={canPreviewViewerSeePhoto ? avatarUrl : null}
              avatarStyle={canPreviewViewerSeePhoto ? avatarStyle : DEFAULT_AVATAR_STYLE}
              size="lg"
              className="!h-[72px] !w-[72px]"
              fallbackClassName="bg-gs-green text-gs-surface font-bold text-[24px]"
            />
            {!isPreview && (
              <button
                type="button"
                aria-label="Change profile photo"
                onClick={() => setShowAvatarStudio(true)}
                className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-gs-border bg-gs-surface text-gs-green shadow-xs hover:bg-gs-green-tint"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-[20px] font-bold leading-snug text-gs-text break-words">
              {fullName}
            </h1>
            {tagline ? (
              <p className="mt-0.5 text-[14px] text-gs-muted break-words">{tagline}</p>
            ) : !isPreview ? (
              <button
                type="button"
                onClick={() => {
                  setEditFirstName(firstName);
                  setEditLastName(lastName);
                  setEditTagline(tagline);
                  setEditGender(selfGender);
                  setEditingSection('header');
                }}
                className="mt-0.5 text-left text-[13px] font-semibold text-gs-green hover:underline"
              >
                Add a one-line summary
              </button>
            ) : null}

            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {verificationStatus === 'verified' ? (
                <span className="inline-flex items-center gap-1 rounded-xl bg-gs-success-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-success-fg">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Community verified</span>
                </span>
              ) : verificationStatus === 'pending' ? (
                <span className="inline-flex items-center gap-1 rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Verification pending</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-xl bg-gs-field px-2.5 py-0.5 text-[12px] font-bold text-gs-muted">
                  <span>Not yet verified</span>
                </span>
              )}

              {!isPreview && editingSection !== 'header' && (
                <button
                  type="button"
                  onClick={() => {
                    setEditFirstName(firstName);
                    setEditLastName(lastName);
                    setEditTagline(tagline);
                    setEditGender(selfGender);
                    setEditingSection('header');
                  }}
                  className="text-[13px] font-bold text-gs-green hover:underline"
                >
                  Edit
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Inline header edit form (only when editing header) */}
        {!isPreview && editingSection === 'header' && (
          <form
            onSubmit={handleSaveHeader}
            className="mt-4 space-y-3 border-t border-gs-border pt-3.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-first-name"
                  className="block text-[13px] font-semibold text-gs-text"
                >
                  First name
                </label>
                <input
                  id="profile-edit-first-name"
                  type="text"
                  required
                  maxLength={60}
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text focus:border-gs-green focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="profile-edit-last-name"
                  className="block text-[13px] font-semibold text-gs-text"
                >
                  Last name
                </label>
                <input
                  id="profile-edit-last-name"
                  type="text"
                  maxLength={60}
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text focus:border-gs-green focus:outline-none"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="profile-edit-tagline"
                className="block text-[13px] font-semibold text-gs-text"
              >
                One-line summary
              </label>
              <input
                id="profile-edit-tagline"
                type="text"
                maxLength={140}
                value={editTagline}
                onChange={(e) => setEditTagline(e.target.value)}
                placeholder="For example: Teacher, community organiser, or student"
                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="profile-edit-gender"
                className="block text-[13px] font-semibold text-gs-text"
              >
                Gender (optional)
              </label>
              <select
                id="profile-edit-gender"
                value={editGender}
                onChange={(e) => setEditGender(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text focus:border-gs-green focus:outline-none"
              >
                {familyGenderOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[12px] text-gs-muted">
                Used for family relationship labels like Husband, Wife, Son, or Daughter on shared trees.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSection(null)}
                className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 2. COMPLETENESS PROMPT (asks for ONE missing item at a time; hidden in preview or when 100%) */}
      {!isPreview && completeness.nextItem && (
        <section
          aria-label="Complete your profile"
          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-gs-text">Complete your profile</h2>
            <span className="text-[12px] font-semibold text-gs-muted">
              {completeness.percent}%
            </span>
          </div>
          <div className="my-2 h-2 w-full overflow-hidden rounded bg-gs-field">
            <div
              className="h-full rounded bg-gs-green transition-all"
              style={{ width: `${Math.max(completeness.percent, 8)}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-[13px] text-gs-muted">
              {completeness.nextItem.nextLabel}
            </p>
            <button
              type="button"
              onClick={completeness.nextItem.action}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95"
            >
              Add
            </button>
          </div>
        </section>
      )}

      {/* 3. COLLAPSIBLE SECTIONS */}
      {visibleSectionsForRender.length === 0 && isPreview ? (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
          <p className="text-[14px] text-gs-muted">
            No sections are currently shared with{' '}
            {previewViewer === 'everyone'
              ? 'everyone'
              : previewViewer === 'connection'
                ? 'connections'
                : 'family'}
            .
          </p>
        </section>
      ) : (
        <section
          aria-label="Profile sections"
          className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
        >
          {visibleSectionsForRender.map((key) => {
            const meta = PROFILE_SECTION_META[key];
            const audience = getSectionAudience(key);
            const isOpen = expandedSection === key || editingSection === key;

            return (
              <div
                key={key}
                ref={(el) => {
                  sectionRefs.current[key] = el;
                }}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (editingSection === key) return;
                    setExpandedSection((prev) => (prev === key ? null : key));
                  }}
                  className="flex min-h-[52px] w-full items-center gap-2 py-2 text-left"
                >
                  <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                    {isPreview ? meta.otherPersonTitle : meta.title}
                  </span>
                  {!isPreview && (
                    <span className="shrink-0 text-right text-[12px] text-gs-muted">
                      {formatVisibleToLabel(audience)}
                    </span>
                  )}
                  <ChevronRight
                    className={`h-[18px] w-[18px] shrink-0 text-gs-muted transition-transform ${
                      isOpen ? 'rotate-90' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isOpen && (
                  <div className="pb-3.5 pt-0.5 space-y-3 text-[14px] leading-relaxed text-gs-text">
                    {/* --- ABOUT ME --- */}
                    {key === 'about' &&
                      (editingSection === 'about' && !isPreview ? (
                        <form onSubmit={handleSaveAbout} className="space-y-3">
                          <div className="space-y-1">
                            <label
                              htmlFor="profile-edit-bio"
                              className="block text-[13px] font-semibold text-gs-text"
                            >
                              About me
                            </label>
                            <textarea
                              id="profile-edit-bio"
                              rows={3}
                              maxLength={1000}
                              value={editBio}
                              onChange={(e) => setEditBio(e.target.value)}
                              placeholder="Share a short note about yourself and your roots."
                              className="w-full rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <span className="block text-[13px] font-semibold text-gs-text">
                              Languages spoken
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {SUGGESTED_PROFILE_LANGUAGES.map((lang) => {
                                const selected = editLanguages.some(
                                  (l) => l.toLowerCase() === lang.toLowerCase(),
                                );
                                return (
                                  <button
                                    key={lang}
                                    type="button"
                                    onClick={() =>
                                      setEditLanguages((prev) =>
                                        selected
                                          ? prev.filter(
                                              (l) => l.toLowerCase() !== lang.toLowerCase(),
                                            )
                                          : [...prev, lang],
                                      )
                                    }
                                    className={`min-h-9 rounded-2xl border px-3 text-[12px] font-semibold transition ${
                                      selected
                                        ? 'border-gs-green bg-gs-green-tint text-gs-green'
                                        : 'border-gs-border bg-gs-surface text-gs-muted hover:text-gs-text'
                                    }`}
                                  >
                                    {lang}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex gap-2 pt-1">
                              <input
                                type="text"
                                maxLength={40}
                                value={customLanguage}
                                onChange={(e) => setCustomLanguage(e.target.value)}
                                placeholder="Add another language"
                                className="min-h-11 flex-1 rounded-xl border border-gs-border bg-gs-bg px-3 text-[13px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const cleaned = customLanguage.trim();
                                  if (!cleaned) return;
                                  setEditLanguages((prev) =>
                                    normalizeLanguagesList([...prev, cleaned]),
                                  );
                                  setCustomLanguage('');
                                }}
                                className="min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3.5 text-[13px] font-bold text-gs-green"
                              >
                                Add
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSection(null)}
                              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={saving}
                              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                            >
                              {saving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="space-y-2">
                          {bio ? (
                            <p className="whitespace-pre-line break-words">{bio}</p>
                          ) : (
                            <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                          )}
                          {languages.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {languages.map((lang) => (
                                <span
                                  key={lang}
                                  className="inline-flex items-center rounded-2xl bg-gs-field px-2.5 py-1 text-[12px] font-semibold text-gs-text"
                                >
                                  {lang}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}

                    {/* --- PLACES --- */}
                    {key === 'places' &&
                      (editingSection === 'places' && !isPreview ? (
                        <form onSubmit={handleSavePlaces} className="space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label
                                htmlFor="profile-origin-place"
                                className="block text-[13px] font-semibold text-gs-text"
                              >
                                Place of origin (town or village)
                              </label>
                              <input
                                id="profile-origin-place"
                                type="text"
                                maxLength={120}
                                value={editOriginPlace}
                                onChange={(e) => setEditOriginPlace(e.target.value)}
                                placeholder="For example: Orba"
                                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label
                                htmlFor="profile-origin-country"
                                className="block text-[13px] font-semibold text-gs-text"
                              >
                                Country
                              </label>
                              <input
                                id="profile-origin-country"
                                type="text"
                                maxLength={100}
                                value={editOriginCountry}
                                onChange={(e) => setEditOriginCountry(e.target.value)}
                                placeholder="For example: Nigeria"
                                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                              />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label
                              htmlFor="profile-current-city"
                              className="block text-[13px] font-semibold text-gs-text"
                            >
                              Where I live (city or country only)
                            </label>
                            <input
                              id="profile-current-city"
                              type="text"
                              maxLength={120}
                              value={editCurrentCity}
                              onChange={(e) => setEditCurrentCity(e.target.value)}
                              placeholder="For example: Enugu or London"
                              className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSection(null)}
                              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={saving}
                              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                            >
                              {saving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="space-y-2">
                          {primaryOriginPlace.name ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] text-gs-muted">Place of origin:</span>
                              {onOpenPlace ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenPlace({
                                      name: primaryOriginPlace.name,
                                      country: primaryOriginPlace.country || undefined,
                                    })
                                  }
                                  className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green hover:underline"
                                >
                                  {[primaryOriginPlace.name, primaryOriginPlace.country]
                                    .filter(Boolean)
                                    .join(', ')}
                                </button>
                              ) : (
                                <span className="font-semibold text-gs-text">
                                  {[primaryOriginPlace.name, primaryOriginPlace.country]
                                    .filter(Boolean)
                                    .join(', ')}
                                </span>
                              )}
                            </div>
                          ) : null}

                          {currentCity ? (
                            <p className="text-[14px] text-gs-text">
                              <span className="text-[13px] text-gs-muted">Lives in: </span>
                              {currentCity}
                            </p>
                          ) : null}

                          {!primaryOriginPlace.name && !currentCity && (
                            <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                          )}
                        </div>
                      ))}

                    {/* --- FAMILY CONNECTIONS --- */}
                    {key === 'family' && (
                      <div className="space-y-2">
                        {familyMembers.length === 0 ? (
                          <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {familyMembers.slice(0, 6).map((m) => (
                              <li
                                key={m.relationshipId || m.personId}
                                className="flex items-center justify-between gap-2 text-[14px]"
                              >
                                <span className="truncate font-semibold text-gs-text">
                                  {`${m.firstName} ${m.lastName}`.trim()}
                                </span>
                                <span className="shrink-0 text-[12px] text-gs-muted capitalize">
                                  {m.relationshipType}
                                </span>
                              </li>
                            ))}
                            {familyMembers.length > 6 && (
                              <li className="text-[12px] text-gs-muted">
                                +{familyMembers.length - 6} more in your family tree
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* --- CONNECTIONS --- */}
                    {key === 'connections' && (
                      <div className="space-y-2">
                        {connections.length === 0 ? (
                          <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {connections.slice(0, 6).map((c) => {
                              const otherName =
                                c.uidA === currentUser?.uid ? c.nameB : c.nameA;
                              return (
                                <li
                                  key={c.id}
                                  className="flex items-center justify-between gap-2 text-[14px]"
                                >
                                  <span className="truncate font-semibold text-gs-text">
                                    {otherName}
                                  </span>
                                  {c.reason && (
                                    <span className="shrink-0 text-[12px] text-gs-muted">
                                      {c.reason}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                            {connections.length > 6 && (
                              <li className="text-[12px] text-gs-muted">
                                +{connections.length - 6} more connections
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* --- COMMUNITIES --- */}
                    {key === 'communities' && (
                      <div className="space-y-2">
                        {communities.length === 0 ? (
                          <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {communities.map((c) => (
                              <span
                                key={c.connectionId || c.id}
                                className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green"
                              >
                                {c.name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* --- INTERESTS AND TRAITS --- */}
                    {key === 'traits' &&
                      (editingSection === 'traits' && !isPreview ? (
                        <div className="space-y-3">
                          <p className="text-[12px] text-gs-muted">
                            Traits are chosen by you and never guessed by GeoSmart.
                          </p>
                          <TraitCatalogPicker
                            uid={currentUser?.uid || ''}
                            value={editTraits}
                            onChange={setEditTraits}
                            disabled={saving}
                          />
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSection(null)}
                              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleSaveTraits()}
                              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                            >
                              {saving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {traits.length === 0 ? (
                            <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {traits.map((tr) => (
                                <span
                                  key={tr.id}
                                  className="inline-flex items-center rounded-2xl border border-gs-green/25 bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green"
                                >
                                  {tr.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}

                    {/* --- LIFE HIGHLIGHTS (including optional work and school) --- */}
                    {key === 'highlights' &&
                      (editingSection === 'highlights' && !isPreview ? (
                        <form onSubmit={handleSaveHighlights} className="space-y-3">
                          <p className="text-[12px] text-gs-muted">
                            Work and school are optional and are used only to suggest people you
                            may know if you allow it.
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label
                                htmlFor="profile-work"
                                className="block text-[13px] font-semibold text-gs-text"
                              >
                                Work (optional)
                              </label>
                              <input
                                id="profile-work"
                                type="text"
                                maxLength={160}
                                value={editWork}
                                onChange={(e) => setEditWork(e.target.value)}
                                placeholder="Role or workplace"
                                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label
                                htmlFor="profile-school"
                                className="block text-[13px] font-semibold text-gs-text"
                              >
                                School (optional)
                              </label>
                              <input
                                id="profile-school"
                                type="text"
                                maxLength={160}
                                value={editSchool}
                                onChange={(e) => setEditSchool(e.target.value)}
                                placeholder="School or university"
                                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg px-3 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                              />
                            </div>
                          </div>

                          {editHighlights.length > 0 && (
                            <ul className="space-y-2">
                              {editHighlights.map((item) => (
                                <li
                                  key={item.id}
                                  className="flex items-start justify-between gap-2 rounded-xl border border-gs-border bg-gs-bg p-2.5"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[13px] font-bold text-gs-text break-words">
                                      {item.title}
                                    </p>
                                    {item.period && (
                                      <p className="text-[12px] text-gs-muted">{item.period}</p>
                                    )}
                                    {item.detail && (
                                      <p className="mt-0.5 text-[12px] text-gs-muted break-words">
                                        {item.detail}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`Remove ${item.title}`}
                                    onClick={() =>
                                      setEditHighlights((prev) =>
                                        prev.filter((h) => h.id !== item.id),
                                      )
                                    }
                                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-error-bg hover:text-gs-error-fg"
                                  >
                                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}

                          <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                            <p className="text-[13px] font-semibold text-gs-text">
                              Add a life highlight
                            </p>
                            <input
                              type="text"
                              maxLength={120}
                              value={newHlTitle}
                              onChange={(e) => setNewHlTitle(e.target.value)}
                              placeholder="Milestone title"
                              className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[13px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                            />
                            <input
                              type="text"
                              maxLength={40}
                              value={newHlPeriod}
                              onChange={(e) => setNewHlPeriod(e.target.value)}
                              placeholder="Year or period (optional)"
                              className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[13px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                            />
                            <textarea
                              rows={2}
                              maxLength={400}
                              value={newHlDetail}
                              onChange={(e) => setNewHlDetail(e.target.value)}
                              placeholder="Short note (optional)"
                              className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none"
                            />
                            {newHlTitle.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditHighlights((prev) => [
                                    ...prev,
                                    {
                                      id: `hl_${Date.now().toString(36)}`,
                                      title: newHlTitle.trim().slice(0, 120),
                                      period: newHlPeriod.trim().slice(0, 40),
                                      detail: newHlDetail.trim().slice(0, 400),
                                    },
                                  ]);
                                  setNewHlTitle('');
                                  setNewHlPeriod('');
                                  setNewHlDetail('');
                                }}
                                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-gs-green bg-gs-surface px-3 text-[13px] font-bold text-gs-green"
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                                <span>Add highlight to list</span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingSection(null)}
                              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={saving}
                              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                            >
                              {saving ? 'Saving…' : 'Save'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="space-y-2">
                          {workValue && (
                            <p className="text-[14px] text-gs-text break-words">
                              <span className="text-[13px] text-gs-muted">Work: </span>
                              {workValue}
                            </p>
                          )}
                          {schoolValue && (
                            <p className="text-[14px] text-gs-text break-words">
                              <span className="text-[13px] text-gs-muted">School: </span>
                              {schoolValue}
                            </p>
                          )}
                          {lifeHighlights.length > 0 && (
                            <ul className="space-y-1.5 pt-1">
                              {lifeHighlights.map((item) => (
                                <li key={item.id} className="text-[14px]">
                                  <span className="font-semibold text-gs-text">{item.title}</span>
                                  {item.period && (
                                    <span className="text-[12px] text-gs-muted">
                                      {' '}
                                      · {item.period}
                                    </span>
                                  )}
                                  {item.detail && (
                                    <p className="text-[13px] text-gs-muted break-words">
                                      {item.detail}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          {!workValue && !schoolValue && lifeHighlights.length === 0 && (
                            <p className="text-[13px] text-gs-muted">{meta.emptyPrompt}</p>
                          )}
                        </div>
                      ))}

                    {/* Section action row (hidden in preview or while editing that section) */}
                    {!isPreview && editingSection !== key && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => openSectionEditor(key)}
                          className="inline-flex min-h-11 items-center text-[14px] font-bold text-gs-green hover:underline"
                        >
                          {meta.editLabel}
                        </button>
                        {onOpenPrivacySection && (
                          <button
                            type="button"
                            onClick={() => onOpenPrivacySection(key)}
                            className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-gs-muted hover:text-gs-green"
                          >
                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Who sees this: {formatAudienceLabel(audience)}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Subtle privacy shortcut at bottom of own profile */}
      {!isPreview && onOpenPrivacyOverview && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
          <button
            type="button"
            onClick={onOpenPrivacyOverview}
            className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-gs-green hover:underline"
          >
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Who sees what</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewViewer('everyone')}
            className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-gs-muted hover:text-gs-text"
          >
            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Preview as others see you</span>
          </button>
        </div>
      )}

      {isPreview && (
        <p className="px-1 text-[13px] text-gs-muted">
          You see only the sections you chose to show to{' '}
          {previewViewer === 'everyone'
            ? 'everyone'
            : previewViewer === 'connection'
              ? 'connections'
              : 'family'}
          . Sections not shared with this audience are hidden completely.
        </p>
      )}

      {showAvatarStudio && (
        <Suspense fallback={null}>
          <AvatarStudioModal
            isOpen={showAvatarStudio}
            firstName={firstName}
            lastName={lastName}
            initialAvatarUrl={avatarUrl}
            initialAvatarStyle={avatarStyle}
            initialPhotoAudience={photoAudience}
            onClose={() => setShowAvatarStudio(false)}
            onSave={handleSaveAvatar}
          />
        </Suspense>
      )}
    </div>
  );
};
