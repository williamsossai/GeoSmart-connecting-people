import React, { useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  AlertCircle,
  ShieldCheck,
  MapPin,
  ArrowRight,
  ArrowLeft,
  Check,
  Globe,
  Sparkles,
} from 'lucide-react';
import type { RelationshipType } from '../types.ts';
import { familyGenderOptions, getRelationshipOptions } from '../lib/family-relationships.ts';
import { ProfileLocationSelector, type ProfileLocationSelection } from './ProfileLocationSelector.tsx';
import {
  addCommunityConnectionFs,
  addFamilyMemberFs,
  addPlaceConnectionFs,
  completeOnboardingFs,
  updateUserProfileFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface OnboardingModalProps {
  onComplete: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ onComplete }) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [currentStep, setCurrentStep] = useState(2); // Step 1 was account creation
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Form states
  // Step 3: Tell us about yourself
  const [firstName, setFirstName] = useState(userOverview?.person?.firstName || '');
  const [lastName, setLastName] = useState(userOverview?.person?.lastName || '');
  const [bio, setBio] = useState('');

  // Step 4: Where do you live?
  const [liveLocationSummary, setLiveLocationSummary] = useState('');
  const [liveLocation, setLiveLocation] = useState<ProfileLocationSelection | null>(null);

  // Step 5: Where are you from?
  const [originLocationSummary, setOriginLocationSummary] = useState('');
  const [originLocation, setOriginLocation] = useState<ProfileLocationSelection | null>(null);

  // Step 6: Family/ancestral place
  const [ancestralPlace, setAncestralPlace] = useState('');
  const [ancestralCountry, setAncestralCountry] = useState('');

  // Step 7: Add family member
  const [famFirstName, setFamFirstName] = useState('');
  const [famLastName, setFamLastName] = useState('');
  const [famGender, setFamGender] = useState('unspecified');
  const [famIsLiving, setFamIsLiving] = useState(true);
  const [famBirthDate, setFamBirthDate] = useState('');
  const [famDeathDate, setFamDeathDate] = useState('');
  const [famOriginPlace, setFamOriginPlace] = useState('');
  const [famOriginCountry, setFamOriginCountry] = useState('');
  const [famNotes, setFamNotes] = useState('');
  const [famRelation, setFamRelation] = useState<RelationshipType>('parent');

  // Step 8: Community
  const [commName, setCommName] = useState('');
  const [commType, setCommType] = useState('hometown');

  // Step 9: Other place
  const [otherPlace, setOtherPlace] = useState('');
  const [otherCountry, setOtherCountry] = useState('');

  const nextStep = () => {
    if (currentStep < 9) {
      setCurrentStep(currentStep + 1);
    } else {
      finishOnboarding();
    }
  };

  const prevStep = () => {
    if (currentStep > 2) {
      setCurrentStep(currentStep - 1);
    }
  };

  const finishOnboarding = async () => {
    if (!currentUser?.uid) return;
    const uid = currentUser.uid;
    setSaving(true);
    setSaveError(null);
    try {
      // 1. Save profile and the selected origin/residence summaries.
      const profileUpdate: {
        firstName?: string;
        lastName?: string;
        bio?: string;
        currentResidenceSummary?: string;
        originSummary?: string;
      } = {};
      if (firstName || lastName || bio) {
        profileUpdate.firstName = firstName;
        profileUpdate.lastName = lastName;
        profileUpdate.bio = bio;
      }
      if (liveLocation) profileUpdate.currentResidenceSummary = liveLocation.summary;
      if (originLocation) profileUpdate.originSummary = originLocation.summary;
      if (Object.keys(profileUpdate).length > 0) {
        await updateUserProfileFs(uid, profileUpdate);
      }

      // 2. Save where I live (Step 4)
      if (liveLocation) {
        await addPlaceConnectionFs(uid, {
          name: liveLocation.name,
          country: liveLocation.country,
          stateRegion: liveLocation.stateRegion,
          townCity: liveLocation.townCity,
          placeType: liveLocation.townCity ? 'town' : liveLocation.stateRegion ? 'region' : 'country',
          connectionType: 'residence',
          humanLabel: 'Where I live',
          isCurrent: true,
        });
      }

      // 3. Save where I'm from (Step 5)
      if (originLocation) {
        await addPlaceConnectionFs(uid, {
          name: originLocation.name,
          country: originLocation.country,
          stateRegion: originLocation.stateRegion,
          townCity: originLocation.townCity,
          placeType: originLocation.townCity ? 'town' : originLocation.stateRegion ? 'region' : 'country',
          connectionType: 'origin',
          humanLabel: "Where I'm from",
        });
      }

      // 4. Save family/ancestral place (Step 6)
      if (ancestralPlace.trim() && ancestralCountry.trim()) {
        await addPlaceConnectionFs(uid, {
          name: ancestralPlace.trim(),
          country: ancestralCountry.trim(),
          connectionType: 'family_ancestral',
          humanLabel: 'Family/ancestral place',
        });
      }

      // 5. Save family member (Step 7)
      if (famFirstName.trim() && famLastName.trim()) {
        await addFamilyMemberFs(uid, {
          firstName: famFirstName.trim(),
          lastName: famLastName.trim(),
          gender: famGender === 'unspecified' ? undefined : famGender,
          isLiving: famIsLiving,
          birthDate: !famIsLiving ? famBirthDate.trim() || null : null,
          deathDate: !famIsLiving ? famDeathDate.trim() || null : null,
          originPlace:
            !famIsLiving && (famOriginPlace.trim() || famOriginCountry.trim())
              ? { name: famOriginPlace.trim(), country: famOriginCountry.trim() }
              : undefined,
          notes: !famIsLiving ? famNotes.trim() || null : null,
          relationshipType: famRelation,
        });
      }

      // 6. Save community (Step 8)
      if (commName.trim()) {
        await addCommunityConnectionFs(uid, {
          name: commName.trim(),
          communityType: commType,
          connectionType: 'member',
        });
      }

      // 7. Save other place (Step 9)
      if (otherPlace.trim() && otherCountry.trim()) {
        await addPlaceConnectionFs(uid, {
          name: otherPlace.trim(),
          country: otherCountry.trim(),
          connectionType: 'other',
          humanLabel: 'Connected place',
        });
      }

      // Mark onboarding complete in Firestore
      await completeOnboardingFs(uid);

      await refreshOverview();
      onComplete();
    } catch (err) {
      console.error('Failed to complete onboarding:', err);
      setSaveError(
        formatFirestoreUiError(err, 'Could not save your onboarding details. Please try again.'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-gs-text/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-xl w-full bg-gs-surface rounded-2xl shadow-2xl border border-gs-border overflow-hidden flex flex-col max-h-[90vh]">
        {/* Progress header */}
        <div className="bg-gs-green px-6 py-4 text-gs-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-gs-on-green-label tabular-nums">
              {t('onboarding.stepOf', { step: currentStep })}
            </span>
          </div>
          <div className="flex items-center gap-1" aria-hidden="true">
            {[2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  s === currentStep
                    ? 'bg-gs-surface w-6'
                    : s < currentStep
                    ? 'bg-gs-on-green-label w-4'
                    : 'bg-gs-surface/25 w-4'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Step Body */}
        <div className="p-6 sm:p-8 flex-1 overflow-y-auto">
          {saveError && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-gs-border bg-gs-error-bg p-3 text-sm text-gs-error-fg flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{saveError} Your saved details are kept; try again to finish.</span>
            </div>
          )}

          {/* Step 2: Welcome */}
          {currentStep === 2 && (
            <div className="space-y-6">
              <div className="w-12 h-12 rounded-2xl bg-gs-green-tint text-gs-green flex items-center justify-center border border-gs-border">
                <Sparkles className="w-6 h-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight">
                  {t('onboarding.welcomeTitle')}
                </h2>
                <p className="mt-3 text-gs-muted leading-relaxed text-base">
                  GeoSmart helps you build a simple picture of who you are, the people you&apos;re
                  connected to, the communities that matter to you, and the places that connect your
                  story.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-gs-bg border border-gs-border flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-sm text-gs-text">
                  <p className="font-semibold text-gs-text">
                    You stay in control of your personal information.
                  </p>
                  <p className="text-xs text-gs-muted mt-1">
                    Your records are private to you by default. Nothing is shared without your explicit choice.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Tell us about yourself */}
          {currentStep === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight">
                  Tell us about yourself
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  The beginning of your profile record.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                  Brief Bio / Story (Optional)
                </label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="A sentence or two about who you are..."
                  className="w-full px-3 py-2.5 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Step 4: Where do you live? */}
          {currentStep === 4 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gs-green-tint text-gs-green flex items-center justify-center shrink-0">
                  <MapPin className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-2xl font-bold text-gs-text tracking-tight">
                    Where do you live?
                  </h2>
                  <p className="text-sm text-gs-muted">Your current place of residence.</p>
                </div>
              </div>

              <ProfileLocationSelector
                label="Residence"
                value={liveLocationSummary}
                onChange={setLiveLocationSummary}
                onSelectionChange={setLiveLocation}
              />
            </div>
          )}

          {/* Step 5: Where are you from? */}
          {currentStep === 5 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gs-green-tint text-gs-green flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-2xl font-bold text-gs-text tracking-tight">
                    Where are you from?
                  </h2>
                  <p className="text-sm text-gs-muted">Your place of personal origin or roots.</p>
                </div>
              </div>

              <ProfileLocationSelector
                label="Personal origin"
                value={originLocationSummary}
                onChange={setOriginLocationSummary}
                onSelectionChange={setOriginLocation}
              />
            </div>
          )}

          {/* Step 6: Family/ancestral place */}
          {currentStep === 6 && (
            <div className="space-y-5">
              <div>
                <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                  Optional
                </span>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                  Is there a place your family is connected to?
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  An ancestral village, hometown, or family region.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Place Name / Village / Locality
                  </label>
                  <input
                    type="text"
                    value={ancestralPlace}
                    onChange={(e) => setAncestralPlace(e.target.value)}
                    placeholder="e.g. Ngwo Village, Delta State"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Country
                  </label>
                  <input
                    type="text"
                    value={ancestralCountry}
                    onChange={(e) => setAncestralCountry(e.target.value)}
                    placeholder="e.g. Nigeria"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 7: Add someone from family */}
          {currentStep === 7 && (
            <div className="space-y-5">
              <div>
                <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                  Optional
                </span>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                  Would you like to add someone from your family?
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  A parent, child, spouse, sibling, or other relative.
                </p>
              </div>

              <div>
                <span className="block text-xs font-semibold text-gs-text uppercase mb-1.5">
                  Relative Status
                </span>
                <div className="grid grid-cols-2 items-stretch gap-1.5 rounded-xl border border-gs-border bg-gs-field p-1">
                  <button
                    type="button"
                    onClick={() => setFamIsLiving(true)}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold text-center leading-tight whitespace-normal transition ${
                      famIsLiving
                        ? 'bg-gs-surface text-gs-green shadow-xs'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    Living Relative
                  </button>
                  <button
                    type="button"
                    onClick={() => setFamIsLiving(false)}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold text-center leading-tight whitespace-normal transition ${
                      !famIsLiving
                        ? 'bg-gs-surface text-gs-green shadow-xs'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    Deceased (In Memory)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Their First Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={famFirstName}
                    onChange={(e) => setFamFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Their Last Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={famLastName}
                    onChange={(e) => setFamLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-gs-text">
                    Their gender (Optional)
                  </label>
                  <select
                    value={famGender}
                    onChange={(e) => setFamGender(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-field px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  >
                    {familyGenderOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    How are you connected?
                  </label>
                  <select
                    value={famRelation}
                    onChange={(e) => setFamRelation(e.target.value as RelationshipType)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none bg-gs-field text-gs-text"
                  >
                    {getRelationshipOptions(famGender).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!famIsLiving && (
                <div className="space-y-3 rounded-2xl border border-gs-border bg-gs-bg p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gs-text uppercase mb-1">
                        Birth Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={famBirthDate}
                        onChange={(e) => setFamBirthDate(e.target.value)}
                        placeholder="e.g. 1942"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gs-text uppercase mb-1">
                        Passing Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={famDeathDate}
                        onChange={(e) => setFamDeathDate(e.target.value)}
                        placeholder="e.g. 2018"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gs-text uppercase mb-1">
                        Origin Town / City
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={famOriginPlace}
                        onChange={(e) => setFamOriginPlace(e.target.value)}
                        placeholder="e.g. Enugu"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gs-text uppercase mb-1">
                        Origin Country
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={famOriginCountry}
                        onChange={(e) => setFamOriginCountry(e.target.value)}
                        placeholder="e.g. Nigeria"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-gs-text uppercase mb-1">
                      Remembrance Notes
                    </label>
                    <input
                      type="text"
                      maxLength={600}
                      value={famNotes}
                      onChange={(e) => setFamNotes(e.target.value)}
                      placeholder="Optional life details or memories"
                      className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 8: Communities */}
          {currentStep === 8 && (
            <div className="space-y-5">
              <div>
                <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                  Optional
                </span>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                  Are there communities that are important to you?
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  A hometown association, diaspora union, or cultural group.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Community Name
                  </label>
                  <input
                    type="text"
                    value={commName}
                    onChange={(e) => setCommName(e.target.value)}
                    placeholder="e.g. Igbo Cultural Union UK, or Hometown Youth Association"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Community Type
                  </label>
                  <select
                    value={commType}
                    onChange={(e) => setCommType(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none bg-gs-field text-gs-text"
                  >
                    <option value="hometown">Hometown Community</option>
                    <option value="diaspora">Diaspora Community</option>
                    <option value="cultural_association">Cultural / Community Association</option>
                    <option value="village">Village Community</option>
                    <option value="local">Local Community</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Step 9: Other connected places */}
          {currentStep === 9 && (
            <div className="space-y-5">
              <div>
                <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                  Optional
                </span>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                  Are there other places that are important to you?
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  A birthplace, study location, work place, or connected city.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Place Name
                  </label>
                  <input
                    type="text"
                    value={otherPlace}
                    onChange={(e) => setOtherPlace(e.target.value)}
                    placeholder="e.g. Oxford, Edinburgh, or Accra"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                    Country
                  </label>
                  <input
                    type="text"
                    value={otherCountry}
                    onChange={(e) => setOtherCountry(e.target.value)}
                    placeholder="e.g. United Kingdom"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer controls — pill buttons >= 44px high, one green main button */}
        <div className="bg-gs-bg px-4 sm:px-6 py-4 border-t border-gs-border flex flex-wrap items-center justify-between gap-2">
          <div>
            {currentStep > 2 && (
              <button
                type="button"
                onClick={prevStep}
                disabled={saving}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-sm font-semibold text-gs-text hover:bg-gs-field transition disabled:opacity-50"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('common.back')}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {/* If step is optional (steps 6-9), show Skip */}
            {currentStep >= 6 && currentStep <= 9 && (
              <button
                type="button"
                onClick={nextStep}
                disabled={saving}
                className="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-semibold text-gs-muted hover:bg-gs-field hover:text-gs-text transition disabled:opacity-50"
              >
                {t('common.skipForNow')}
              </button>
            )}

            <button
              type="button"
              onClick={nextStep}
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gs-green hover:opacity-95 px-5 py-2 text-sm font-semibold text-gs-surface transition disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <span>{currentStep === 9 ? t('onboarding.finish') : t('common.continue')}</span>
              {currentStep === 9 ? (
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
