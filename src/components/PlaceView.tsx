import React, { useState, useEffect } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  MapPin,
  Plus,
  Trash2,
  Globe,
  Home,
  Compass,
  CheckCircle2,
  AlertCircle,
  Landmark,
  Pencil,
} from 'lucide-react';
import { OverflowMenu } from './OverflowMenu.tsx';
import type { PlaceConnectionType, PlaceTarget, PlaceWithConnection, VisibilitySetting } from '../types.ts';
import {
  addPlaceConnectionFs,
  getUserPlacesFs,
  isEligiblePrimaryHomePlace,
  removePlaceConnectionFs,
  resolvePrimaryHomePlace,
  setPrimaryHomePlaceFs,
  updatePlaceConnectionFs,
} from '../lib/firestore-repo.ts';
import { formatHomePlaceSummary } from '../lib/community-search.ts';
import {
  clearFormDraft,
  enqueueOfflineMutation,
  isLikelyNetworkFailure,
  loadFormDraft,
  OFFLINE_SYNC_COMPLETE_EVENT,
  saveFormDraft,
} from '../lib/offline-sync.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface LocationCountryOption { id: number; code: string; name: string }
interface LocationRegionOption { id: number; code: string; name: string }
interface LocationDistrictOption { id: number; name: string; stateName: string; regionId: number }
interface LocationPlaceOption { id: number; name: string; country: string; stateRegion: string | null }

interface PlaceDraftData {
  name: string;
  country: string;
  stateRegion: string;
  districtLga: string;
  villageLocality: string;
  connectionType: PlaceConnectionType;
  humanLabel: string;
  isCurrent: boolean;
  notes: string;
  visibility: VisibilitySetting;
}

const PLACE_DRAFT_KEY = 'add-place';
const locationSelectClass = 'w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-field text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none disabled:opacity-60';

export const PlaceView: React.FC<{ onOpenPlace?: (target: PlaceTarget) => void }> = ({
  onOpenPlace,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [settingPrimaryId, setSettingPrimaryId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingPlace, setEditingPlace] = useState<PlaceWithConnection | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  // In-app Disconnect Confirmation Modal
  const [disconnectTarget, setDisconnectTarget] = useState<{ id: number; name: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [stateRegion, setStateRegion] = useState('');
  const [districtLga, setDistrictLga] = useState('');
  const [townCity, setTownCity] = useState('');
  const [villageLocality, setVillageLocality] = useState('');
  const [locationCountries, setLocationCountries] = useState<LocationCountryOption[]>([]);
  const [locationRegions, setLocationRegions] = useState<LocationRegionOption[]>([]);
  const [locationDistricts, setLocationDistricts] = useState<LocationDistrictOption[]>([]);
  const [locationPlaces, setLocationPlaces] = useState<LocationPlaceOption[]>([]);
  const [locationCountryCode, setLocationCountryCode] = useState('');
  const [locationRegionId, setLocationRegionId] = useState('');
  const [selectedLocalityId, setSelectedLocalityId] = useState('');
  const [countriesLoading, setCountriesLoading] = useState(false);
  const [regionsLoading, setRegionsLoading] = useState(false);
  const [districtsLoading, setDistrictsLoading] = useState(false);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [countryManual, setCountryManual] = useState(false);
  const [regionManual, setRegionManual] = useState(false);
  const [districtManual, setDistrictManual] = useState(false);
  const [localityManual, setLocalityManual] = useState(false);
  const [connectionType, setConnectionType] = useState<PlaceConnectionType>('residence');
  const [humanLabel, setHumanLabel] = useState('');
  const [isCurrent, setIsCurrent] = useState(false);
  const [notes, setNotes] = useState('');
  const [visibility, setVisibility] = useState<VisibilitySetting>('private');
  const [submitting, setSubmitting] = useState(false);

  const fetchPlaces = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const data = await getUserPlacesFs(currentUser.uid);
      setPlaces(data);
    } catch (err) {
      console.error('Failed to load places:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlaces();
  }, [currentUser?.uid]);

  useEffect(() => {
    const onSyncComplete = () => {
      void fetchPlaces();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSyncComplete);
    return () => window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSyncComplete);
  }, [currentUser?.uid]);

  // Auto-save add-place draft locally while typing
  useEffect(() => {
    if (!showAddModal || editingPlace || !currentUser?.uid) return;
    const hasContent =
      Boolean(name.trim() || country.trim() || stateRegion.trim() || districtLga.trim() || villageLocality.trim() || humanLabel.trim() || notes.trim());
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      saveFormDraft<PlaceDraftData>(currentUser.uid, PLACE_DRAFT_KEY, {
        name,
        country,
        stateRegion,
        districtLga,
        villageLocality,
        connectionType,
        humanLabel,
        isCurrent,
        notes,
        visibility,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    showAddModal,
    editingPlace,
    currentUser?.uid,
    name,
    country,
    stateRegion,
    districtLga,
    villageLocality,
    connectionType,
    humanLabel,
    isCurrent,
    notes,
    visibility,
  ]);

  useEffect(() => {
    if (!showAddModal) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setCountriesLoading(false);
      setCountryManual(true);
      setRegionManual(true);
      setDistrictManual(true);
      setLocalityManual(true);
      setLocationError(null);
      return;
    }
    let cancelled = false;
    setCountriesLoading(true);
    fetch('/api/locations/countries')
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load the country list.');
        return res.json() as Promise<LocationCountryOption[]>;
      })
      .then((data) => { if (!cancelled) setLocationCountries(data); })
      .catch(() => {
        if (!cancelled) {
          setCountryManual(true);
          setRegionManual(true);
          setDistrictManual(true);
          setLocalityManual(true);
        }
      })
      .finally(() => { if (!cancelled) setCountriesLoading(false); });
    return () => { cancelled = true; };
  }, [showAddModal]);

  useEffect(() => {
    if (!showAddModal || !editingPlace || !locationCountries.length || locationCountryCode) return;
    const match = locationCountries.find((option) => option.name.toLocaleLowerCase() === country.trim().toLocaleLowerCase());
    if (match) {
      setLocationCountryCode(match.code);
      setCountryManual(false);
    } else if (country) {
      setCountryManual(true);
      setRegionManual(Boolean(stateRegion));
      setDistrictManual(Boolean(districtLga));
      setLocalityManual(Boolean(villageLocality));
    }
  }, [showAddModal, editingPlace, locationCountries, locationCountryCode, country, stateRegion, districtLga, villageLocality]);

  useEffect(() => {
    setLocationRegions([]);
    setLocationDistricts([]);
    setLocationPlaces([]);
    setSelectedLocalityId('');
    if (!showAddModal || !locationCountryCode) {
      setRegionsLoading(false);
      return;
    }
    let cancelled = false;
    setRegionsLoading(true);
    fetch(`/api/locations/regions?countryCode=${encodeURIComponent(locationCountryCode)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load regions for this country.');
        return res.json() as Promise<LocationRegionOption[]>;
      })
      .then((data) => { if (!cancelled) setLocationRegions(data); })
      .catch((error) => {
        console.error('Could not load regions:', error);
        if (!cancelled) setLocationError("We couldn't load regions for this country. Check your connection and try again.");
      })
      .finally(() => { if (!cancelled) setRegionsLoading(false); });
    return () => { cancelled = true; };
  }, [showAddModal, locationCountryCode]);

  useEffect(() => {
    if (!showAddModal || !editingPlace || !stateRegion || locationRegionId || regionsLoading) return;
    if (!locationRegions.length) {
      setRegionManual(true);
      return;
    }
    const match = locationRegions.find((option) => option.name.toLocaleLowerCase() === stateRegion.trim().toLocaleLowerCase());
    if (match) {
      setLocationRegionId(String(match.id));
      setRegionManual(false);
    } else {
      setRegionManual(true);
    }
  }, [showAddModal, editingPlace, stateRegion, locationRegionId, locationRegions, regionsLoading]);

  useEffect(() => {
    if (!showAddModal || !locationCountryCode || regionsLoading) {
      setDistrictsLoading(false);
      setPlacesLoading(false);
      return;
    }
    let cancelled = false;
    setDistrictsLoading(true);
    const regionQuery = locationRegionId ? `&regionId=${encodeURIComponent(locationRegionId)}` : '';
    fetch(`/api/locations/districts?countryCode=${encodeURIComponent(locationCountryCode)}${regionQuery}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load districts for this area.');
        return res.json() as Promise<LocationDistrictOption[]>;
      })
      .then((data) => { if (!cancelled) setLocationDistricts(data); })
      .catch((error) => {
        console.error('Could not load districts:', error);
        if (!cancelled) setLocationError("We couldn't load districts for this area. Check your connection and try again.");
      })
      .finally(() => { if (!cancelled) setDistrictsLoading(false); });

    if (locationRegions.length > 0 && !locationRegionId) {
      setLocationPlaces([]);
      setPlacesLoading(false);
    } else {
      setPlacesLoading(true);
      fetch(`/api/locations/places?countryCode=${encodeURIComponent(locationCountryCode)}${regionQuery}`)
        .then(async (res) => {
          if (!res.ok) throw new Error('Could not load populated places for this area.');
          return res.json() as Promise<LocationPlaceOption[]>;
        })
        .then((data) => { if (!cancelled) setLocationPlaces(data); })
        .catch((error) => {
          console.error('Could not load places:', error);
          if (!cancelled) setLocationError("We couldn't load places for this area. Check your connection and try again.");
        })
        .finally(() => { if (!cancelled) setPlacesLoading(false); });
    }
    return () => { cancelled = true; };
  }, [showAddModal, locationCountryCode, locationRegionId, locationRegions, regionsLoading]);

  useEffect(() => {
    if (!showAddModal || !editingPlace || !districtLga || districtsLoading || districtManual) return;
    if (!locationDistricts.some((option) => option.name.toLocaleLowerCase() === districtLga.trim().toLocaleLowerCase())) {
      setDistrictManual(true);
    }
  }, [showAddModal, editingPlace, districtLga, districtsLoading, districtManual, locationDistricts]);

  useEffect(() => {
    if (!showAddModal || !editingPlace || !villageLocality || placesLoading || selectedLocalityId || localityManual) return;
    const match = locationPlaces.find((option) => option.name.toLocaleLowerCase() === villageLocality.trim().toLocaleLowerCase());
    if (match) {
      setSelectedLocalityId(String(match.id));
      setLocalityManual(false);
    } else {
      setLocalityManual(true);
    }
  }, [showAddModal, editingPlace, villageLocality, placesLoading, selectedLocalityId, localityManual, locationPlaces]);

  const resetPlaceFields = () => {
    setName('');
    setCountry('');
    setStateRegion('');
    setLocationCountryCode('');
    setLocationRegionId('');
    setDistrictLga('');
    setTownCity('');
    setVillageLocality('');
    setSelectedLocalityId('');
    setCountryManual(false);
    setRegionManual(false);
    setDistrictManual(false);
    setLocalityManual(false);
    setConnectionType('residence');
    setHumanLabel('');
    setNotes('');
    setIsCurrent(false);
    setVisibility('private');
  };

  const handleAddPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const payload = {
      name: name.trim(),
      country: country.trim(),
      stateRegion: stateRegion.trim() || undefined,
      districtLga: districtLga.trim() || undefined,
      townCity: townCity.trim() || undefined,
      villageLocality: villageLocality.trim() || undefined,
      placeType: 'geographic_place',
      connectionType,
      humanLabel: humanLabel.trim() || undefined,
      isCurrent,
      notes: notes.trim() || undefined,
      visibility,
    };

    if (!editingPlace && typeof navigator !== 'undefined' && navigator.onLine === false) {
      try {
        await enqueueOfflineMutation(currentUser.uid, {
          kind: 'add_place',
          label: payload.name,
          data: payload,
        });
        clearFormDraft(currentUser.uid, PLACE_DRAFT_KEY);
        setShowAddModal(false);
        setEditingPlace(null);
        setDraftRestored(false);
        resetPlaceFields();
        setSuccessMsg(t('place.savedOffline', { name: payload.name }));
        setTimeout(() => setSuccessMsg(null), 5000);
      } catch (queueErr: any) {
        console.error('Could not queue offline place:', queueErr);
        setErrorMsg("We couldn't save this place offline. Please try again.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      if (editingPlace) {
        await updatePlaceConnectionFs(currentUser.uid, editingPlace.connectionId, payload);
      } else {
        await addPlaceConnectionFs(currentUser.uid, payload);
        clearFormDraft(currentUser.uid, PLACE_DRAFT_KEY);
      }

      await fetchPlaces();
      await refreshOverview();
      setShowAddModal(false);
      setEditingPlace(null);
      setDraftRestored(false);
      resetPlaceFields();
      setSuccessMsg(editingPlace ? 'Place updated.' : 'Place connected.');
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Error saving place:', err);
      if (!editingPlace && isLikelyNetworkFailure(err)) {
        await enqueueOfflineMutation(currentUser.uid, {
          kind: 'add_place',
          label: payload.name,
          data: payload,
        });
        clearFormDraft(currentUser.uid, PLACE_DRAFT_KEY);
        setShowAddModal(false);
        setEditingPlace(null);
        setDraftRestored(false);
        resetPlaceFields();
        setSuccessMsg(t('place.savedOffline', { name: payload.name }));
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        setErrorMsg(
          editingPlace
            ? "We couldn't update that place right now. Check your connection and try again."
            : "We couldn't add that place right now. Check your connection and try again.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const executeRemove = async (connectionId: number, placeName: string) => {
    if (!currentUser?.uid) return;

    try {
      await removePlaceConnectionFs(currentUser.uid, connectionId);
      await fetchPlaces();
      await refreshOverview();
      setSuccessMsg(`Disconnected "${placeName}".`);
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Error removing place:', err);
      setErrorMsg("We couldn't remove that place right now. Check your connection and try again.");
      setTimeout(() => setErrorMsg(null), 4000);
    }
  };

  const handleRemove = (connectionId: number, placeName: string) => {
    setDisconnectTarget({ id: connectionId, name: placeName });
  };

  const handleSetPrimaryHomePlace = async (place: PlaceWithConnection) => {
    if (!currentUser?.uid || !place.docId || !isEligiblePrimaryHomePlace(place)) return;
    setSettingPrimaryId(place.docId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setPrimaryHomePlaceFs(currentUser.uid, place.docId);
      await refreshOverview();
      setSuccessMsg(`"${place.name}" is now your primary home place.`);
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      console.error('Error updating primary home place:', err);
      setErrorMsg("We couldn't update your primary home place. Check your connection and try again.");
    } finally {
      setSettingPrimaryId(null);
    }
  };

  const primaryHomePlace = resolvePrimaryHomePlace(
    places,
    userOverview?.user?.primaryHomePlaceId || null,
  );

  const openAddPlace = () => {
    setEditingPlace(null);
    resetPlaceFields();
    setLocationError(null);
    setErrorMsg(null);
    setDraftRestored(false);

    if (currentUser?.uid) {
      const saved = loadFormDraft<PlaceDraftData>(currentUser.uid, PLACE_DRAFT_KEY);
      if (saved?.data) {
        setName(saved.data.name || '');
        setCountry(saved.data.country || '');
        setStateRegion(saved.data.stateRegion || '');
        setDistrictLga(saved.data.districtLga || '');
        setVillageLocality(saved.data.villageLocality || '');
        setConnectionType(saved.data.connectionType || 'residence');
        setHumanLabel(saved.data.humanLabel || '');
        setIsCurrent(Boolean(saved.data.isCurrent));
        setNotes(saved.data.notes || '');
        setVisibility(saved.data.visibility || 'private');
        if (saved.data.country) setCountryManual(true);
        if (saved.data.stateRegion) setRegionManual(true);
        if (saved.data.districtLga) setDistrictManual(true);
        if (saved.data.villageLocality) setLocalityManual(true);
        setDraftRestored(true);
      }
    }
    setShowAddModal(true);
  };

  const openEditPlace = (place: PlaceWithConnection) => {
    setEditingPlace(place);
    setName(place.name || '');
    setCountry(place.country || '');
    setStateRegion(place.stateRegion || '');
    setDistrictLga(place.districtLga || '');
    setTownCity(place.townCity || '');
    setVillageLocality(place.villageLocality || '');
    setLocationCountryCode('');
    setLocationRegionId('');
    setSelectedLocalityId('');
    setCountryManual(false);
    setRegionManual(false);
    setDistrictManual(false);
    setLocalityManual(false);
    setConnectionType(place.connectionType);
    setHumanLabel(place.humanLabel || '');
    setIsCurrent(place.isCurrent);
    setNotes(place.notes || '');
    setVisibility(place.visibility);
    setLocationError(null);
    setErrorMsg(null);
    setShowAddModal(true);
  };

  // Group into four sections as instructed:
  // 1. Where I live
  // 2. Where I'm from
  // 3. My family/ancestral place
  // 4. Other connected places
  const livingPlaces = places.filter((p) => p.connectionType === 'residence' || p.isCurrent);
  const originPlaces = places.filter(
    (p) => (p.connectionType === 'origin' || p.connectionType === 'birthplace') && !p.isCurrent
  );
  const ancestralPlaces = places.filter((p) => p.connectionType === 'family_ancestral');
  const otherPlaces = places.filter(
    (p) =>
      !['residence', 'family_ancestral'].includes(p.connectionType) &&
      !p.isCurrent &&
      p.connectionType !== 'origin' &&
      p.connectionType !== 'birthplace'
  );

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10 space-y-4 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold text-gs-text tracking-tight">
            {t('place.title')}
          </h1>
          <p className="hidden sm:block text-sm text-gs-muted mt-1">
            {t('place.subtitle')}
          </p>
        </div>

        <button
          onClick={openAddPlace}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-4 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs sm:text-sm font-semibold transition whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">{t('place.addShort')}</span>
          <span className="hidden sm:inline">{t('place.addFull')}</span>
        </button>
      </div>

      {successMsg && (
        <div role="status" className="p-3 rounded-xl bg-gs-success-bg border border-gs-border text-gs-success-fg text-xs flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0 mt-0.5" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && !showAddModal && (
        <div role="alert" className="p-3 rounded-xl bg-gs-error-bg border border-gs-border text-gs-error-fg text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-gs-error-fg shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Primary Home Place Summary */}
      <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-gs-green-tint text-gs-green shrink-0">
            <Landmark className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-gs-muted">
              Primary Home Place
            </p>
            <p className="text-sm font-semibold text-gs-text mt-0.5 break-words">
              {primaryHomePlace
                ? formatHomePlaceSummary(primaryHomePlace)
                : 'No primary home place set yet'}
            </p>
            <p className="text-xs text-gs-muted mt-0.5">
              One primary home place per person is used to match you with your home community. Residence places stay separate.
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-8 space-y-6 sm:space-y-8">
        <div>
          <h2 className="text-base font-bold text-gs-text">{t('place.cardHeading')}</h2>
          <p className="text-xs text-gs-muted mt-0.5">
            {t('place.cardSubheading')}
          </p>
        </div>

        {loading ? (
          <div className="py-12 text-center text-gs-muted text-sm">{t('place.loading')}</div>
        ) : places.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto">
              <MapPin className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-gs-text">{t('place.emptyTitle')}</p>
            <p className="text-xs text-gs-muted max-w-sm mx-auto">
              {t('place.emptyBody')}
            </p>
            <button
              onClick={openAddPlace}
              className="inline-flex min-h-11 items-center gap-2 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-gs-text text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('place.emptyCta')}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-8">
            {/* 1. Where I Live */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Home className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-bold text-gs-text uppercase tracking-wide">
                  {t('place.sectionLive')}
                </h3>
              </div>
              {livingPlaces.length === 0 ? (
                <p className="text-xs text-gs-muted italic pl-6">{t('place.sectionLiveEmpty')}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-1">
                  {livingPlaces.map((p) => (
                    <PlaceCard
                      key={p.connectionId}
                      place={p}
                      isPrimaryHome={Boolean(primaryHomePlace && ((primaryHomePlace.docId && primaryHomePlace.docId === p.docId) || primaryHomePlace.connectionId === p.connectionId))}
                      settingPrimary={Boolean(p.docId && settingPrimaryId === p.docId)}
                      onSetPrimaryHome={handleSetPrimaryHomePlace}
                      onOpenPlace={onOpenPlace}
                      onEdit={openEditPlace}
                      onRemove={handleRemove}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 2. Where I'm From */}
            <div className="space-y-3 pt-4 border-t border-gs-border">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-bold text-gs-text uppercase tracking-wide">
                  {t('place.sectionOrigin')}
                </h3>
              </div>
              {originPlaces.length === 0 ? (
                <p className="text-xs text-gs-muted italic pl-6">{t('place.sectionOriginEmpty')}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-1">
                  {originPlaces.map((p) => (
                    <PlaceCard
                      key={p.connectionId}
                      place={p}
                      isPrimaryHome={Boolean(primaryHomePlace && ((primaryHomePlace.docId && primaryHomePlace.docId === p.docId) || primaryHomePlace.connectionId === p.connectionId))}
                      settingPrimary={Boolean(p.docId && settingPrimaryId === p.docId)}
                      onSetPrimaryHome={handleSetPrimaryHomePlace}
                      onOpenPlace={onOpenPlace}
                      onEdit={openEditPlace}
                      onRemove={handleRemove}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 3. My Family / Ancestral Place */}
            <div className="space-y-3 pt-4 border-t border-gs-border">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-gs-ochre shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-bold text-gs-text uppercase tracking-wide">
                  {t('place.sectionAncestral')}
                </h3>
              </div>
              {ancestralPlaces.length === 0 ? (
                <p className="text-xs text-gs-muted italic pl-6">{t('place.sectionAncestralEmpty')}</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-1">
                  {ancestralPlaces.map((p) => (
                    <PlaceCard
                      key={p.connectionId}
                      place={p}
                      isPrimaryHome={Boolean(primaryHomePlace && ((primaryHomePlace.docId && primaryHomePlace.docId === p.docId) || primaryHomePlace.connectionId === p.connectionId))}
                      settingPrimary={Boolean(p.docId && settingPrimaryId === p.docId)}
                      onSetPrimaryHome={handleSetPrimaryHomePlace}
                      onOpenPlace={onOpenPlace}
                      onEdit={openEditPlace}
                      onRemove={handleRemove}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 4. Other Connected Places */}
            {otherPlaces.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-gs-border">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-gs-muted shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-gs-text uppercase tracking-wide">
                    {t('place.sectionOther')}
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-1">
                  {otherPlaces.map((p) => (
                    <PlaceCard
                      key={p.connectionId}
                      place={p}
                      isPrimaryHome={Boolean(primaryHomePlace && ((primaryHomePlace.docId && primaryHomePlace.docId === p.docId) || primaryHomePlace.connectionId === p.connectionId))}
                      settingPrimary={Boolean(p.docId && settingPrimaryId === p.docId)}
                      onSetPrimaryHome={handleSetPrimaryHomePlace}
                      onOpenPlace={onOpenPlace}
                      onEdit={openEditPlace}
                      onRemove={handleRemove}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Place Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-gs-text/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-2xl shadow-xl border border-gs-border overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="bg-gs-green px-5 sm:px-6 py-4 text-gs-surface flex items-center justify-between gap-2 shrink-0">
              <h3 className="font-bold text-base">
                {editingPlace ? t('place.modalEditTitle') : t('place.modalAddTitle')}
              </h3>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  setShowAddModal(false);
                  setEditingPlace(null);
                  setErrorMsg(null);
                }}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-on-green-label hover:text-gs-surface hover:bg-gs-surface/15 text-lg font-bold transition"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddPlace} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {draftRestored && !editingPlace && (
                <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-gs-border bg-gs-green-tint p-3 text-xs text-gs-text">
                  <span>{t('connectivity.draftRestored')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser?.uid) clearFormDraft(currentUser.uid, PLACE_DRAFT_KEY);
                      resetPlaceFields();
                      setDraftRestored(false);
                    }}
                    className="shrink-0 font-semibold text-gs-green underline"
                  >
                    Clear
                  </button>
                </div>
              )}
              {typeof navigator !== 'undefined' && navigator.onLine === false && !editingPlace && (
                <p className="rounded-xl border border-gs-border bg-gs-warning-bg p-3 text-xs text-gs-warning-fg flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{t('place.offlineListHint')}</span>
                </p>
              )}
              {errorMsg && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-gs-border bg-gs-error-bg p-3 text-xs text-gs-error-fg">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  {t('place.nameLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('place.namePlaceholder')}
                  className={locationSelectClass}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    {t('place.countryLabel')}
                  </label>
                  <select
                    required={!countryManual && !country.trim()}
                    value={locationCountryCode}
                    disabled={countriesLoading || locationCountries.length === 0}
                    onChange={(e) => {
                      const nextCode = e.target.value;
                      const selected = locationCountries.find((option) => option.code === nextCode);
                      setCountryManual(false);
                      setLocationCountryCode(nextCode);
                      setCountry(selected?.name || '');
                      setLocationRegionId('');
                      setStateRegion('');
                      setDistrictLga('');
                      setVillageLocality('');
                      setDistrictManual(false);
                      setLocalityManual(false);
                      setLocationError(null);
                    }}
                    className={locationSelectClass}
                  >
                    <option value="">{countriesLoading ? t('common.loading') : locationCountries.length ? 'Select a country' : 'Type country below'}</option>
                    {locationCountries.map((option) => <option key={option.id} value={option.code}>{option.name}</option>)}
                  </select>
                  {(countryManual || (!countriesLoading && locationCountries.length === 0)) && (
                    <input
                      type="text"
                      required
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="Enter country"
                      className={`${locationSelectClass} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    {t('place.regionLabel')}
                  </label>
                  <select
                    value={locationRegionId}
                    disabled={!locationCountryCode || regionsLoading || locationRegions.length === 0}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const selected = locationRegions.find((option) => String(option.id) === nextId);
                      setLocationRegionId(nextId);
                      setStateRegion(selected?.name || '');
                      setDistrictLga('');
                      setVillageLocality('');
                      setDistrictManual(false);
                      setLocalityManual(false);
                      setLocationError(null);
                    }}
                    className={locationSelectClass}
                  >
                    <option value="">{!locationCountryCode ? 'Choose a country first' : regionsLoading ? t('common.loading') : locationRegions.length ? 'Select a state / region' : 'No regions listed for this country'}</option>
                    {locationRegions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                  {(regionManual || (!locationCountryCode && Boolean(country.trim()))) && (
                    <input
                      type="text"
                      value={stateRegion}
                      onChange={(e) => setStateRegion(e.target.value)}
                      placeholder="Enter state / region"
                      className={`${locationSelectClass} mt-2`}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    District / LGA
                  </label>
                  <select
                    aria-label="District or LGA"
                    value={districtManual ? '__manual' : (locationDistricts.find((option) => option.name === districtLga)?.id ?? '')}
                    disabled={!locationCountryCode || districtsLoading}
                    onChange={(e) => {
                      if (e.target.value === '__manual') {
                        setDistrictManual(true);
                        setDistrictLga('');
                      } else {
                        const selected = locationDistricts.find((option) => String(option.id) === e.target.value);
                        setDistrictManual(false);
                        setDistrictLga(selected?.name || '');
                      }
                    }}
                    className={locationSelectClass}
                  >
                    <option value="">{districtsLoading ? 'Loading districts…' : locationDistricts.length ? 'Select a district / LGA' : locationCountryCode ? 'No standard district list for this country' : 'Choose a country first'}</option>
                    {locationDistricts.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                    <option value="__manual">Not listed — enter manually</option>
                  </select>
                  {(districtManual || (locationCountryCode && !districtsLoading && locationDistricts.length === 0)) && (
                    <input
                      type="text"
                      value={districtLga}
                      onChange={(e) => setDistrictLga(e.target.value)}
                      placeholder="Enter district / LGA"
                      className={`${locationSelectClass} mt-2`}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Village / Locality
                  </label>
                  <select
                    aria-label="Village or locality"
                    value={localityManual ? '__manual' : selectedLocalityId}
                    disabled={!locationCountryCode || placesLoading || (locationRegions.length > 0 && !locationRegionId)}
                    onChange={(e) => {
                      if (e.target.value === '__manual') {
                        setLocalityManual(true);
                        setSelectedLocalityId('');
                        setVillageLocality('');
                      } else {
                        const selected = locationPlaces.find((option) => String(option.id) === e.target.value);
                        setLocalityManual(false);
                        setSelectedLocalityId(e.target.value);
                        setVillageLocality(selected?.name || '');
                        if (selected) setName((current) => current.trim() ? current : selected.name);
                      }
                    }}
                    className={locationSelectClass}
                  >
                    <option value="">{placesLoading ? 'Loading populated places…' : locationPlaces.length ? 'Select a populated place' : 'Choose a region first'}</option>
                    {locationPlaces.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                    <option value="__manual">Village not listed — enter manually</option>
                  </select>
                  <p className="mt-1 text-[10px] text-gs-muted">The list includes towns and cities; smaller villages may need manual entry.</p>
                  {localityManual && (
                    <input
                      type="text"
                      value={villageLocality}
                      onChange={(e) => setVillageLocality(e.target.value)}
                      placeholder="Enter village / locality"
                      className={`${locationSelectClass} mt-2`}
                    />
                  )}
                </div>
              </div>
              {locationError && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-gs-border bg-gs-error-bg p-3 text-xs text-gs-error-fg">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{locationError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  Connection Category
                </label>
                <select
                  value={connectionType}
                  onChange={(e) => setConnectionType(e.target.value as PlaceConnectionType)}
                  className={locationSelectClass}
                >
                  <option value="residence">Where I live (Residence)</option>
                  <option value="origin">Where I'm from (Origin)</option>
                  <option value="family_ancestral">Family / Ancestral Land</option>
                  <option value="birth">Place of Birth</option>
                  <option value="childhood">Childhood Home</option>
                  <option value="study">University / School</option>
                  <option value="work">Workplace</option>
                  <option value="frequent_visit">Frequent Visit</option>
                  <option value="other">Other Connection</option>
                </select>
              </div>

              <div className="flex items-center gap-2.5 pt-1 min-h-11">
                <input
                  type="checkbox"
                  id="isCurrentCheck"
                  checked={isCurrent}
                  onChange={(e) => setIsCurrent(e.target.checked)}
                  className="h-4 w-4 rounded border-gs-border accent-gs-green focus:ring-gs-green"
                />
                <label htmlFor="isCurrentCheck" className="text-xs text-gs-text font-medium">
                  This is my current living residence
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  {t('place.customLabel')}
                </label>
                <input
                  type="text"
                  value={humanLabel}
                  onChange={(e) => setHumanLabel(e.target.value)}
                  placeholder={t('place.customPlaceholder')}
                  className={locationSelectClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  {t('place.notesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={600}
                  placeholder={t('place.notesPlaceholder')}
                  className="w-full px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-field text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  {t('place.privacyLabel')}
                </label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as VisibilitySetting)}
                  className={locationSelectClass}
                >
                  <option value="private">Private (Only visible to you)</option>
                  <option value="shared">Shared (Visible to verified family)</option>
                  <option value="public">Public</option>
                </select>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingPlace(null);
                    setErrorMsg(null);
                  }}
                  className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-sm text-gs-text hover:bg-gs-field font-semibold transition"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 px-5 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-sm font-semibold transition disabled:opacity-60"
                >
                  {submitting
                    ? t('common.saving')
                    : editingPlace
                    ? t('place.saveEdit')
                    : t('place.saveAdd')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Disconnecting Place */}
      {disconnectTarget && (
        <div className="fixed inset-0 z-50 bg-gs-text/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-gs-surface rounded-2xl p-6 shadow-xl border border-gs-border space-y-4">
            <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-gs-text text-base">Disconnect Place?</h3>
              <p className="text-xs text-gs-muted leading-relaxed">
                Are you sure you want to disconnect <span className="font-semibold text-gs-text">{disconnectTarget.name}</span> from your profile?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => setDisconnectTarget(null)}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-semibold text-gs-text border border-gs-border bg-gs-surface hover:bg-gs-field rounded-full transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={async () => {
                  setDisconnecting(true);
                  try {
                    await executeRemove(disconnectTarget.id, disconnectTarget.name);
                    setDisconnectTarget(null);
                  } finally {
                    setDisconnecting(false);
                  }
                }}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-bold text-gs-surface bg-gs-error-fg hover:opacity-90 rounded-full transition disabled:opacity-50"
              >
                {disconnecting ? 'Disconnecting...' : 'Disconnect'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const PlaceCard: React.FC<{
  place: PlaceWithConnection;
  isPrimaryHome: boolean;
  settingPrimary: boolean;
  onSetPrimaryHome: (place: PlaceWithConnection) => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onEdit: (place: PlaceWithConnection) => void;
  onRemove: (id: number, name: string) => void;
}> = ({ place, isPrimaryHome, settingPrimary, onSetPrimaryHome, onOpenPlace, onEdit, onRemove }) => {
  const pName = place.name || (place as any).place?.name || 'Place';
  const townCity = place.townCity || (place as any).place?.townCity;
  const stateRegion = place.stateRegion || (place as any).place?.stateRegion;
  const country = place.country || (place as any).place?.country;
  const districtLga = place.districtLga || (place as any).place?.districtLga;
  const eligible = isEligiblePrimaryHomePlace(place);

  const formattedSubtitle = [
    townCity || pName,
    stateRegion,
    country,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="p-4 rounded-2xl border border-gs-border bg-gs-surface hover:bg-gs-bg/60 transition flex items-start justify-between gap-2">
      <div className="flex items-start gap-3 min-w-0">
        <div className="p-2 rounded-xl bg-gs-green-tint text-gs-green mt-0.5 shrink-0">
          <MapPin className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenPlace ? (
              <button
                type="button"
                onClick={() =>
                  onOpenPlace({
                    name: pName,
                    district: districtLga || undefined,
                    region: stateRegion || undefined,
                    country: country || undefined,
                  })
                }
                className="text-left text-sm font-bold text-gs-green hover:underline break-words"
              >
                {pName}
              </button>
            ) : (
              <h4 className="text-sm font-bold text-gs-text break-words">{pName}</h4>
            )}
            {isPrimaryHome && (
              <span className="text-[11px] font-semibold text-gs-success-fg">
                Primary home place
              </span>
            )}
          </div>
          <p className="text-xs text-gs-muted">{formattedSubtitle}</p>
          {districtLga && (
            <p className="text-[11px] text-gs-muted mt-0.5">
              LGA / District: {districtLga}
            </p>
          )}
          {place.notes && (
            <p className="text-xs text-gs-muted italic mt-1.5 border-l-2 border-gs-border pl-2">
              "{place.notes}"
            </p>
          )}
          {place.humanLabel && (
            <span className="inline-block mt-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-gs-field text-gs-text">
              {place.humanLabel}
            </span>
          )}
          {eligible && !isPrimaryHome && place.docId && (
            <div className="mt-2">
              <button
                type="button"
                disabled={settingPrimary}
                onClick={() => onSetPrimaryHome(place)}
                className="min-h-11 px-3.5 py-1.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text transition disabled:opacity-50"
              >
                {settingPrimary ? 'Updating…' : 'Set as primary home place'}
              </button>
            </div>
          )}
        </div>
      </div>

      <OverflowMenu
        label={`Options for ${pName}`}
        items={[
          {
            id: 'edit-place',
            label: 'Edit place',
            icon: <Pencil className="w-4 h-4" />,
            onClick: () => onEdit(place),
          },
          {
            id: 'delete-place',
            label: 'Delete place',
            icon: <Trash2 className="w-4 h-4" />,
            destructive: true,
            dividerBefore: true,
            onClick: () => onRemove(place.connectionId, pName),
          },
        ]}
      />
    </div>
  );
};
