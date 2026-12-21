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
  Calendar,
} from 'lucide-react';
import type { RelationshipType } from '../types.ts';
import { familyGenderOptions, getRelationshipOptions } from '../lib/family-relationships.ts';
import { calculateAgeYearsFromYmd, isValidIsoYmd } from '../lib/age-utils.ts';
import { ProfileLocationSelector, type ProfileLocationSelection } from './ProfileLocationSelector.tsx';
import {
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

const TOTAL_STEPS = 3;

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ onComplete }) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const [currentStep, setCurrentStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  // Step 1: Welcome & About you
  const [firstName, setFirstName] = useState(userOverview?.person?.firstName || '');
  const [lastName, setLastName] = useState(userOverview?.person?.lastName || '');
  const [birthDate, setBirthDate] = useState(userOverview?.profile?.birthDate || '');
  const [gender, setGender] = useState(userOverview?.person?.gender || 'unspecified');

  // Step 2: Your places (Residence + Origin)
  const [liveLocationSummary, setLiveLocationSummary] = useState('');
  const [liveLocation, setLiveLocation] = useState<ProfileLocationSelection | null>(null);
  const [originLocationSummary, setOriginLocationSummary] = useState('');
  const [originLocation, setOriginLocation] = useState<ProfileLocationSelection | null>(null);

  // Step 3: Add your first family member (Optional)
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

  const validateStepOne = (): string | null => {
    if (!firstName.trim()) {
      return 'Please enter your first name to continue.';
    }
    const cleanDob = birthDate.trim();
    if (!cleanDob) {
      return 'Please enter your date of birth to continue.';
    }
    if (!isValidIsoYmd(cleanDob)) {
      return 'Please enter a valid date of birth.';
    }
    const age = calculateAgeYearsFromYmd(cleanDob);
    if (age === null || age < 0 || age > 130) {
      return 'Date of birth cannot be in the future or unrealistic.';
    }
    return null;
  };

  const nextStep = () => {
    setStepError(null);
    setSaveError(null);

    if (currentStep === 1) {
      const err = validateStepOne();
      if (err) {
        setStepError(err);
        return;
      }
      setCurrentStep(2);
      return;
    }

    if (currentStep === 2) {
      setCurrentStep(3);
      return;
    }

    // Step 3: if user partially filled a relative's name, prompt them or let them use Skip
    if ((famFirstName.trim() && !famLastName.trim()) || (!famFirstName.trim() && famLastName.trim())) {
      setStepError(
        'Please enter both first and last name for your relative, or tap "Skip for now" to finish without adding one.',
      );
      return;
    }

    void finishOnboarding(false);
  };

  const prevStep = () => {
    setStepError(null);
    setSaveError(null);
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleSkipStep = () => {
    setStepError(null);
    setSaveError(null);
    if (currentStep === 2) {
      setCurrentStep(3);
    } else if (currentStep === 3) {
      void finishOnboarding(true);
    }
  };

  const finishOnboarding = async (skipRelative: boolean) => {
    if (!currentUser?.uid || saving) return;

    const stepOneErr = validateStepOne();
    if (stepOneErr) {
      setCurrentStep(1);
      setStepError(stepOneErr);
      return;
    }

    const uid = currentUser.uid;
    setSaving(true);
    setSaveError(null);
    setStepError(null);
    try {
      // 1. Save profile details (including required DOB & optional gender / location summaries)
      const profileUpdate: {
        firstName: string;
        lastName: string;
        birthDate: string;
        gender?: string;
        currentResidenceSummary?: string;
        originSummary?: string;
      } = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        birthDate: birthDate.trim(),
      };
      if (gender && gender !== 'unspecified') {
        profileUpdate.gender = gender;
      }
      if (liveLocation) profileUpdate.currentResidenceSummary = liveLocation.summary;
      if (originLocation) profileUpdate.originSummary = originLocation.summary;

      await updateUserProfileFs(uid, profileUpdate);

      // 2. Save current residence (Step 2)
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

      // 3. Save place of origin (Step 2)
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

      // 4. Save optional first relative (Step 3)
      if (!skipRelative && famFirstName.trim() && famLastName.trim()) {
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

      // 5. Mark onboarding complete in Firestore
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
        <div className="bg-gs-green px-5 sm:px-6 py-4 text-gs-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0 text-gs-on-green-label" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider text-gs-on-green-label tabular-nums">
              {t('onboarding.stepOf', { step: currentStep })}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            {[1, 2, 3].map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  s === currentStep
                    ? 'bg-gs-surface w-8'
                    : s < currentStep
                    ? 'bg-gs-on-green-label w-5'
                    : 'bg-gs-surface/30 w-5'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Step Body */}
        <div className="p-5 sm:p-7 flex-1 overflow-y-auto">
          {(stepError || saveError) && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-gs-border bg-gs-error-bg p-3 text-sm text-gs-error-fg flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {stepError || `${saveError} Your entered details are kept; try again to finish.`}
              </span>
            </div>
          )}

          {/* Step 1: Welcome & About you */}
          {currentStep === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight">
                  {t('onboarding.welcomeTitle')}
                </h2>
                <p className="text-sm text-gs-muted mt-1 leading-relaxed">
                  Let&apos;s set up the basics of your profile so your family tree and places work
                  accurately.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-gs-bg border border-gs-border flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-gs-muted leading-relaxed">
                  <span className="font-semibold text-gs-text">Private by default.</span> Nothing is
                  shared with others without your explicit choice.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="onboarding-first-name"
                    className="block text-xs font-semibold text-gs-text uppercase mb-1"
                  >
                    First Name *
                  </label>
                  <input
                    id="onboarding-first-name"
                    type="text"
                    required
                    maxLength={80}
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      if (stepError) setStepError(null);
                    }}
                    placeholder="First name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="onboarding-last-name"
                    className="block text-xs font-semibold text-gs-text uppercase mb-1"
                  >
                    Last Name
                  </label>
                  <input
                    id="onboarding-last-name"
                    type="text"
                    maxLength={80}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="onboarding-dob"
                    className="flex items-center gap-1.5 text-xs font-semibold text-gs-text uppercase mb-1"
                  >
                    <Calendar className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                    <span>Date of Birth *</span>
                  </label>
                  <input
                    id="onboarding-dob"
                    type="date"
                    required
                    min="1900-01-01"
                    max={todayIso}
                    value={birthDate}
                    onChange={(e) => {
                      setBirthDate(e.target.value);
                      if (stepError) setStepError(null);
                    }}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                  <p className="text-[11px] text-gs-muted mt-1">
                    Kept private unless you choose to share it later.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="onboarding-gender"
                    className="block text-xs font-semibold text-gs-text uppercase mb-1"
                  >
                    Gender (Optional)
                  </label>
                  <select
                    id="onboarding-gender"
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
                  >
                    {familyGenderOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-gs-muted mt-1">
                    Helps label shared family links (e.g. Wife, Son).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Your places — kept mounted when hidden so dropdown state survives Back/Next */}
          <div className={currentStep === 2 ? 'space-y-5' : 'hidden'}>
            <div>
              <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                Optional
              </span>
              <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                Your places
              </h2>
              <p className="text-sm text-gs-muted mt-1">
                Tell us where you live and where you&apos;re from. You can add more places anytime.
              </p>
            </div>

            <div className="rounded-2xl border border-gs-border bg-gs-bg p-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gs-green-tint text-gs-green flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-gs-text">Where do you live?</h3>
                  <p className="text-xs text-gs-muted">Your current place of residence.</p>
                </div>
              </div>
              <ProfileLocationSelector
                label="Residence"
                value={liveLocationSummary}
                onChange={setLiveLocationSummary}
                onSelectionChange={setLiveLocation}
              />
            </div>

            <div className="rounded-2xl border border-gs-border bg-gs-bg p-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-gs-green-tint text-gs-green flex items-center justify-center shrink-0">
                  <Globe className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-gs-text">Where are you from?</h3>
                  <p className="text-xs text-gs-muted">Your hometown, village, or roots.</p>
                </div>
              </div>
              <ProfileLocationSelector
                label="Personal origin"
                value={originLocationSummary}
                onChange={setOriginLocationSummary}
                onSelectionChange={setOriginLocation}
              />
            </div>
          </div>

          {/* Step 3: Add someone from family (Optional) */}
          {currentStep === 3 && (
            <div className="space-y-5">
              <div>
                <span className="inline-block text-xs font-semibold text-gs-green bg-gs-green-tint px-2.5 py-0.5 rounded-full">
                  Optional
                </span>
                <h2 className="text-2xl font-bold text-gs-text tracking-tight mt-1.5">
                  Add your first relative
                </h2>
                <p className="text-sm text-gs-muted mt-1">
                  Start your family tree with a parent, spouse, child, or sibling — or skip and do
                  this later.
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
                    onChange={(e) => {
                      setFamFirstName(e.target.value);
                      if (stepError) setStepError(null);
                    }}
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
                    onChange={(e) => {
                      setFamLastName(e.target.value);
                      if (stepError) setStepError(null);
                    }}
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
        </div>

        {/* Footer controls — pill buttons >= 44px high, one green main button */}
        <div className="bg-gs-bg px-4 sm:px-6 py-4 border-t border-gs-border flex flex-wrap items-center justify-between gap-2">
          <div>
            {currentStep > 1 && (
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
            {currentStep >= 2 && (
              <button
                type="button"
                onClick={handleSkipStep}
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
              <span>
                {saving
                  ? 'Saving...'
                  : currentStep === TOTAL_STEPS
                  ? t('onboarding.finish')
                  : t('common.continue')}
              </span>
              {currentStep === TOTAL_STEPS ? (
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
