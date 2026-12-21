import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HeartHandshake,
  Info,
  Landmark,
  MapPin,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  connectUserFromHereFs,
  ensurePlaceRecordForSubmissionFs,
  getPlacePageDataFs,
  reviewPlaceFactFs,
  submitOpportunityEnquiryFs,
  submitPlaceFactFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityDiscovery,
  CommunityTrustLabel,
  OpportunityEnquiryPersona,
  PlaceFactCategory,
  PlaceFactConfidence,
  PlaceFactRecord,
  PlacePageData,
  PlaceTarget,
  PublicOpportunityRecord,
} from '../types.ts';
import type { PersonProfileTarget } from './PersonProfileView.tsx';
import type { StewardRequestPrefill } from './StewardRequestFlow.tsx';

interface PlacePageProps {
  target: PlaceTarget;
  onSelectCommunity: (communityId: string) => void;
  onJoinCommunity: (community: CommunityDiscovery) => void;
  onManageMyPlaces: () => void;
  onOpenPerson?: (target: PersonProfileTarget) => void;
  stewardRequestsEnabled?: boolean;
  onOpenStewardRequest?: (prefill: StewardRequestPrefill) => void;
}

const TRUST_LABELS: Record<CommunityTrustLabel, string> = {
  official_record: 'Official record',
  open_data: 'Open data',
  estimated: 'Estimated',
  community_verified: 'Community verified',
};

const ASK_TYPE_LABELS: Record<PublicOpportunityRecord['askType'], string> = {
  needs_support: 'Needs support',
  open_to_investment: 'Open to investment',
  skills_wanted: 'Skills wanted',
  partnership: 'Partnership',
};

const FACT_CATEGORY_OPTIONS: Array<{
  id: PlaceFactCategory;
  label: string;
  sensitive?: boolean;
}> = [
  { id: 'overview', label: 'About this place' },
  { id: 'history', label: 'History' },
  { id: 'population', label: 'Population (estimate)' },
  { id: 'services', label: 'What is here (services & infrastructure)' },
  { id: 'needs', label: 'What the community needs' },
  { id: 'land_resources', label: 'Resources & land (approver review)', sensitive: true },
  { id: 'leadership', label: 'Leadership & decisions (approver review)', sensitive: true },
  { id: 'stories', label: 'Stories' },
  { id: 'did_you_know', label: 'Did you know?' },
];

const CONFIDENCE_LABELS: Record<PlaceFactConfidence, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTrustLabel(label: CommunityTrustLabel): string {
  return TRUST_LABELS[label] || 'Estimated';
}

function isSensitiveCategory(cat: PlaceFactCategory): boolean {
  return cat === 'land_resources' || cat === 'leadership';
}

interface FactProvenanceProps {
  fact: PlaceFactRecord;
  canSuggestCorrection: boolean;
  onSuggestCorrection: (fact: PlaceFactRecord) => void;
}

const FactCard: React.FC<FactProvenanceProps> = ({
  fact,
  canSuggestCorrection,
  onSuggestCorrection,
}) => {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <article className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {fact.title && (
            <h3 className="text-[15px] font-bold text-gs-text break-words">{fact.title}</h3>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
          {formatTrustLabel(fact.trustLabel)}
        </span>
      </div>

      <p className="text-[14px] leading-relaxed text-gs-text break-words">{fact.summary}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setShowDetails((v) => !v)}
          className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-gs-muted hover:text-gs-text"
        >
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{showDetails ? 'Hide source details' : 'Source & details'}</span>
          {showDetails ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        {canSuggestCorrection && (
          <button
            type="button"
            onClick={() => onSuggestCorrection(fact)}
            className="inline-flex min-h-11 items-center text-[13px] font-bold text-gs-green hover:underline"
          >
            Suggest a correction
          </button>
        )}
      </div>

      {showDetails && (
        <dl className="grid grid-cols-1 gap-1.5 rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-gs-text">Source</dt>
            <dd className="break-words">{fact.source || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="font-semibold text-gs-text">Licence</dt>
            <dd className="break-words">{fact.licence || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="font-semibold text-gs-text">Date retrieved</dt>
            <dd>{fact.retrievedAt || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="font-semibold text-gs-text">Confidence</dt>
            <dd>{CONFIDENCE_LABELS[fact.confidence] || 'Medium'}</dd>
          </div>
          {fact.verifiedByName && (
            <div className="sm:col-span-2">
              <dt className="font-semibold text-gs-text">Verified by</dt>
              <dd className="break-words">{fact.verifiedByName}</dd>
            </div>
          )}
        </dl>
      )}
    </article>
  );
};

export const PlacePage: React.FC<PlacePageProps> = ({
  target,
  onSelectCommunity,
  onJoinCommunity,
  onManageMyPlaces,
  onOpenPerson,
  stewardRequestsEnabled = false,
  onOpenStewardRequest,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const [data, setData] = useState<PlacePageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  // People modal / expanded list
  const [showAllPeople, setShowAllPeople] = useState(false);

  // Selected service chip to inspect provenance
  const [selectedServiceFact, setSelectedServiceFact] = useState<PlaceFactRecord | null>(null);

  // Add fact / Suggest correction modal
  const [showFactModal, setShowFactModal] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<PlaceFactRecord | null>(null);
  const [factCategory, setFactCategory] = useState<PlaceFactCategory>('overview');
  const [factTitle, setFactTitle] = useState('');
  const [factSummary, setFactSummary] = useState('');
  const [factSource, setFactSource] = useState('');
  const [factLicence, setFactLicence] = useState('');
  const [factRetrievedAt, setFactRetrievedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [factConfidence, setFactConfidence] = useState<PlaceFactConfidence>('medium');
  const [factTrustLabel, setFactTrustLabel] =
    useState<Exclude<CommunityTrustLabel, 'community_verified'>>('estimated');
  const [factSubmitting, setFactSubmitting] = useState(false);
  const [factModalError, setFactModalError] = useState<string | null>(null);

  // Approver review busy state
  const [reviewingFactId, setReviewingFactId] = useState<string | null>(null);

  // Opportunity enquiry modal
  const [enquiryTarget, setEnquiryTarget] = useState<PublicOpportunityRecord | null>(null);
  const [enquiryPersona, setEnquiryPersona] = useState<OpportunityEnquiryPersona>('member');
  const [enquiryNote, setEnquiryNote] = useState('');
  const [enquirySubmitting, setEnquirySubmitting] = useState(false);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);

  const loadPlace = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    setLoadError(null);
    setPhotoFailed(false);
    try {
      const next = await getPlacePageDataFs(currentUser.uid, target);
      setData(next);
    } catch {
      setLoadError("We couldn't load this place right now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, target]);

  useEffect(() => {
    void loadPlace();
  }, [loadPlace]);

  // Group approved facts by Place page section
  const factsBySection = useMemo(() => {
    const facts = data?.approvedFacts ?? [];
    return {
      population: facts.filter((f) => f.category === 'population'),
      aboutAndHistory: facts.filter((f) => f.category === 'overview' || f.category === 'history'),
      services: facts.filter((f) => f.category === 'services'),
      needs: facts.filter((f) => f.category === 'needs'),
      landResources: facts.filter((f) => f.category === 'land_resources'),
      leadership: facts.filter((f) => f.category === 'leadership'),
      storiesAndFacts: facts.filter((f) => f.category === 'stories' || f.category === 'did_you_know'),
    };
  }, [data?.approvedFacts]);

  const needsOpportunities = useMemo(
    () => (data?.opportunities ?? []).filter((o) => o.askType === 'needs_support'),
    [data?.opportunities],
  );

  const resourceOpportunities = useMemo(
    () => (data?.opportunities ?? []).filter((o) => o.askType !== 'needs_support'),
    [data?.opportunities],
  );

  const locationSubtitle = useMemo(() => {
    if (!data) return '';
    return [data.district, data.region, data.country]
      .filter((part) => Boolean(part) && part.toLowerCase() !== data.displayName.toLowerCase())
      .join(', ');
  }, [data]);

  // Quick facts columns (only non-empty facts; people count hidden below anonymity minimum)
  const quickFacts = useMemo(() => {
    if (!data) return [];
    const items: Array<{ value: string; label: string }> = [];
    if (data.district) {
      items.push({ value: data.district, label: 'District / LGA' });
    }
    if (data.region) {
      items.push({ value: data.region, label: 'State / Region' });
    } else if (data.country && items.length < 2) {
      items.push({ value: data.country, label: 'Country' });
    }
    const popFact = factsBySection.population[0];
    if (popFact) {
      items.push({ value: popFact.title || popFact.summary.slice(0, 28), label: 'Population (est.)' });
    } else if (data.peopleFromHere.length >= data.minGroupSize) {
      items.push({ value: String(data.peopleFromHere.length), label: 'On GeoSmart' });
    } else if (data.country && !items.some((i) => i.label === 'Country')) {
      items.push({ value: data.country, label: 'Country' });
    }
    return items.slice(0, 3);
  }, [data, factsBySection.population]);

  const openAddFactModal = (presetCategory: PlaceFactCategory = 'overview') => {
    setCorrectionTarget(null);
    setFactCategory(presetCategory);
    setFactTitle('');
    setFactSummary('');
    setFactSource('');
    setFactLicence('');
    setFactRetrievedAt(new Date().toISOString().slice(0, 10));
    setFactConfidence('medium');
    setFactTrustLabel('estimated');
    setFactModalError(null);
    setShowFactModal(true);
  };

  const openCorrectionModal = (fact: PlaceFactRecord) => {
    setCorrectionTarget(fact);
    setFactCategory(fact.category);
    setFactTitle(fact.title || '');
    setFactSummary('');
    setFactSource(fact.source || '');
    setFactLicence(fact.licence || '');
    setFactRetrievedAt(new Date().toISOString().slice(0, 10));
    setFactConfidence(fact.confidence || 'medium');
    setFactTrustLabel(fact.trustLabel === 'community_verified' ? 'estimated' : fact.trustLabel);
    setFactModalError(null);
    setShowFactModal(true);
  };

  const handleFromHere = async () => {
    if (!currentUser?.uid || !data || data.isUserFromHere || connecting) return;
    setConnecting(true);
    setFeedback(null);
    try {
      await connectUserFromHereFs(currentUser.uid, {
        placeId: data.place?.id,
        name: data.displayName,
        district: data.district || undefined,
        region: data.region || undefined,
        country: data.country || 'Unknown',
      });
      await Promise.all([loadPlace(), refreshOverview()]);
      setFeedback({ kind: 'success', text: `Added ${data.displayName} as your place of origin.` });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't save your place right now. Check your connection and try again.",
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleSubmitFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !data || factSubmitting) return;
    if (!factSummary.trim()) {
      setFactModalError('Please enter the detail or correction you want to share.');
      return;
    }
    setFactSubmitting(true);
    setFactModalError(null);
    try {
      const targetPlaceId =
        data.place?.id ||
        (await ensurePlaceRecordForSubmissionFs({
          placeId: target.placeId,
          name: data.displayName,
          district: data.district || undefined,
          region: data.region || undefined,
          country: data.country || 'Unknown',
        }));
      await submitPlaceFactFs(currentUser.uid, targetPlaceId, {
        category: factCategory,
        title: factTitle.trim(),
        summary: factSummary.trim(),
        source: factSource.trim(),
        licence: factLicence.trim(),
        retrievedAt: factRetrievedAt.trim(),
        confidence: factConfidence,
        trustLabel: factTrustLabel,
        correctionOfFactId: correctionTarget?.id || '',
      });
      setShowFactModal(false);
      setCorrectionTarget(null);
      await loadPlace();
      setFeedback({
        kind: 'success',
        text: correctionTarget
          ? 'Your correction was sent to the place approver for review.'
          : 'Your contribution was sent for review before it appears publicly.',
      });
    } catch {
      setFactModalError("We couldn't submit that right now. Check your connection and try again.");
    } finally {
      setFactSubmitting(false);
    }
  };

  const handleReviewFact = async (
    fact: PlaceFactRecord,
    decision: 'approve' | 'reject',
    awardCommunityVerified = false,
  ) => {
    if (!currentUser?.uid || !data?.place || reviewingFactId) return;
    setReviewingFactId(fact.id);
    setFeedback(null);
    try {
      const verifierName =
        userOverview?.user.displayName ||
        [userOverview?.person?.firstName, userOverview?.person?.lastName].filter(Boolean).join(' ') ||
        currentUser.displayName ||
        'Place Approver';
      await reviewPlaceFactFs(currentUser.uid, verifierName, data.place.id, fact.id, {
        decision,
        awardCommunityVerified,
        trustLabel: awardCommunityVerified ? 'community_verified' : fact.trustLabel,
      });
      await loadPlace();
      setFeedback({
        kind: 'success',
        text:
          decision === 'approve'
            ? awardCommunityVerified
              ? 'Approved and marked as Community verified.'
              : 'Approved and published on this place page.'
            : 'Submission declined.',
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't complete that review right now. Please try again.",
      });
    } finally {
      setReviewingFactId(null);
    }
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !enquiryTarget || enquirySubmitting) return;
    setEnquirySubmitting(true);
    setEnquiryError(null);
    try {
      await submitOpportunityEnquiryFs(currentUser.uid, {
        communityId: enquiryTarget.communityId,
        opportunityId: enquiryTarget.id,
        opportunityTitle: enquiryTarget.title,
        persona: enquiryPersona,
        note: enquiryNote.trim(),
      });
      setEnquiryTarget(null);
      setEnquiryNote('');
      setFeedback({
        kind: 'success',
        text: 'Your interest was sent to the verified community contacts.',
      });
    } catch {
      setEnquiryError("We couldn't send your enquiry. Check your connection and try again.");
    } finally {
      setEnquirySubmitting(false);
    }
  };

  const handleCommunityButton = () => {
    if (!data?.community) return;
    if (data.membershipStatus === 'confirmed' || data.membershipStatus === 'pending') {
      onSelectCommunity(data.community.communityId);
    } else {
      onJoinCommunity(data.community);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-4 space-y-3" aria-busy="true">
        <div className="h-28 w-full animate-pulse rounded-2xl bg-gs-green-tint" />
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2 flex-1">
            <div className="h-7 w-40 animate-pulse rounded-lg bg-gs-field" />
            <div className="h-4 w-56 animate-pulse rounded-lg bg-gs-field" />
          </div>
          <div className="h-11 w-32 animate-pulse rounded-[22px] bg-gs-field" />
        </div>
        <div className="h-16 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        <div className="h-24 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[14px] text-gs-text">
            {loadError || "We couldn't load this place right now."}
          </p>
          <button
            type="button"
            onClick={() => void loadPlace()}
            className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const hasAboutSection =
    Boolean(data.place?.summary) || factsBySection.aboutAndHistory.length > 0;
  const aboutPrimaryTrust: CommunityTrustLabel =
    factsBySection.aboutAndHistory[0]?.trustLabel || 'open_data';
  const visiblePeopleFromHere = data.peopleFromHere.filter(
    (person) => !currentUser?.uid || person.uid !== currentUser.uid,
  );
  const hasPeopleSection = visiblePeopleFromHere.length > 0;
  const hasServicesSection = factsBySection.services.length > 0;
  const hasNeedsSection = factsBySection.needs.length > 0 || needsOpportunities.length > 0;
  const hasResourcesOppsSection =
    factsBySection.landResources.length > 0 || resourceOpportunities.length > 0;
  const hasLeadershipSection = factsBySection.leadership.length > 0;
  const hasStoriesSection = factsBySection.storiesAndFacts.length > 0;
  const canSubmitFacts = Boolean(currentUser?.uid);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3.5">
      {/* Status feedback banner */}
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

      {/* 1. HEADER: Map strip or photo + Place name + location + main action */}
      <section aria-label="Place header" className="space-y-3">
        <div className="h-28 w-full overflow-hidden rounded-2xl bg-gs-green-tint">
          {data.place?.photoUrl && !photoFailed ? (
            <img
              src={data.place.photoUrl}
              alt={data.displayName}
              loading="lazy"
              onError={() => setPhotoFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 358 112"
              preserveAspectRatio="xMidYMid slice"
              className="block h-full w-full"
            >
              <path
                d="M0 30 C60 50 100 10 160 20"
                className="stroke-gs-green/25"
                strokeWidth="10"
                fill="none"
              />
              <path
                d="M-10 90 C80 70 120 30 200 40 S330 20 370 10"
                className="stroke-gs-surface"
                strokeWidth="7"
                fill="none"
              />
              <path
                d="M60 130 C90 90 150 80 190 52"
                className="stroke-gs-surface"
                strokeWidth="5"
                fill="none"
              />
              <circle cx="190" cy="52" r="10" className="fill-gs-green" />
              <circle cx="190" cy="52" r="3.5" className="fill-gs-surface" />
            </svg>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] leading-tight font-bold text-gs-text break-words">
              {data.displayName}
            </h1>
            {locationSubtitle && (
              <p className="mt-0.5 text-[14px] text-gs-muted break-words">{locationSubtitle}</p>
            )}
            {data.place && data.place.alternateNames.length > 0 && (
              <p className="mt-0.5 text-[13px] text-gs-muted break-words">
                Also known as {data.place.alternateNames.join(', ')}
              </p>
            )}
          </div>

          {data.isUserFromHere ? (
            <button
              type="button"
              onClick={onManageMyPlaces}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[22px] border border-gs-green bg-gs-green-tint px-4 text-[14px] font-bold text-gs-green"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Connected</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleFromHere()}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
            >
              {connecting ? 'Saving…' : "I'm from here"}
            </button>
          )}
        </div>
      </section>

      {/* 2. QUICK FACTS STRIP */}
      {quickFacts.length > 0 && (
        <section
          aria-label="Quick facts"
          className="rounded-2xl border border-gs-border bg-gs-surface px-1.5 py-2.5"
        >
          <div className="flex items-stretch">
            {quickFacts.map((fact, idx) => (
              <div
                key={`${fact.label}-${idx}`}
                className={`min-w-0 flex-1 px-2 text-center ${
                  idx > 0 ? 'border-l border-gs-border' : ''
                }`}
              >
                <div className="truncate text-[15px] font-bold text-gs-text">{fact.value}</div>
                <div className="truncate text-[12px] text-gs-muted">{fact.label}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. ABOUT AND HISTORY (only when it has content) */}
      {hasAboutSection && (
        <section aria-label="About and history" className="space-y-2.5">
          {data.place?.summary && (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-gs-text">About</h2>
                <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  {formatTrustLabel(aboutPrimaryTrust)}
                </span>
              </div>
              <p className="mt-1.5 text-[14px] leading-relaxed text-gs-text break-words">
                {data.place.summary}
              </p>
            </div>
          )}

          {factsBySection.aboutAndHistory.map((fact) => (
            <FactCard
              key={fact.id}
              fact={fact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          ))}
        </section>
      )}

      {/* 4. HELP DESCRIBE THIS PLACE INVITATION */}
      <section
        aria-label={`Help describe ${data.displayName}`}
        className="rounded-2xl border-[1.5px] border-dashed border-gs-green/50 bg-gs-surface p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-bold text-gs-text">
              Help describe {data.displayName}
            </h2>
            <p className="mt-0.5 text-[13px] text-gs-muted">
              Add its history, stories or what you know.
            </p>
          </div>
          {canSubmitFacts && (
            <button
              type="button"
              onClick={() => openAddFactModal('overview')}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
            >
              Add
            </button>
          )}
        </div>

        {data.myPendingFacts.length > 0 && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-gs-warning-bg px-3 py-2 text-[12px] font-semibold text-gs-warning-fg">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You have {data.myPendingFacts.length}{' '}
              {data.myPendingFacts.length === 1 ? 'submission' : 'submissions'} waiting for review.
            </span>
          </div>
        )}
      </section>

      {/* 5. PEOPLE AND FAMILIES FROM HERE (only when opt-in visible people exist) */}
      {hasPeopleSection && (
        <section aria-label="People and families from here" className="space-y-2">
          <h2 className="text-[15px] font-bold text-gs-text">People and families from here</h2>
          <div className="flex flex-wrap items-center gap-2">
            {visiblePeopleFromHere.slice(0, 4).map((person) => (
              <div
                key={person.uid}
                title={person.displayName}
                className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green"
              >
                {person.avatarUrl ? (
                  <img
                    src={person.avatarUrl}
                    alt={person.displayName}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(person.displayName)}</span>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setShowAllPeople((v) => !v)}
              className="inline-flex min-h-11 items-center px-2 text-[14px] font-bold text-gs-green hover:underline"
            >
              {showAllPeople ? 'Hide list' : 'See all'}
            </button>
          </div>

          {showAllPeople && (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
              <p className="text-[12px] text-gs-muted">
                Only people who chose to be visible appear here.
              </p>
              <ul className="divide-y divide-gs-border">
                {visiblePeopleFromHere.map((person) => (
                  <li key={person.uid} className="py-1.5 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPerson?.({
                          uid: person.uid,
                          displayName: person.displayName,
                          avatarUrl: person.avatarUrl,
                          placeName: data.displayName,
                          suggestionReasons: [`From ${data.displayName}`],
                        })
                      }
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl py-1 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gs-green-tint text-[13px] font-bold text-gs-green">
                        {person.avatarUrl ? (
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span>{getInitials(person.displayName)}</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-bold text-gs-text">
                          {person.displayName}
                        </p>
                        {person.communityNames.length > 0 && (
                          <p className="truncate text-[12px] text-gs-muted">
                            {person.communityNames[0]}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* 6. ONE COMMUNITY CARD (links to community; never repeats community activity) */}
      {data.community ? (
        <section
          aria-label="Community"
          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
              <Users className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-[15px] font-bold text-gs-text break-words">
                  {data.community.name}
                </h2>
                {data.community.hasVettedSteward && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Verified by GeoSmart</span>
                  </span>
                )}
                {data.community.status !== 'active' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-gs-warning-bg px-2 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Pending</span>
                  </span>
                )}
              </div>
              <p className="text-[13px] text-gs-muted">
                {data.community.status === 'active' ? 'Active community' : 'Pending activation'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCommunityButton}
            className="min-h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
          >
            {data.membershipStatus === 'confirmed'
              ? `Open ${data.community.name}`
              : data.membershipStatus === 'pending'
                ? 'View join request'
                : `Join ${data.community.name}`}
          </button>
        </section>
      ) : stewardRequestsEnabled && onOpenStewardRequest ? (
        <section
          aria-label="Start a community"
          className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="text-[15px] font-bold text-gs-text">
                No community for {data.displayName} yet
              </h2>
              <p className="text-[13px] leading-relaxed text-gs-muted">
                If you are a recognised representative of {data.displayName}, you can ask GeoSmart to start a community and vet you as a steward.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenStewardRequest({
                requestKind: 'start_new',
                placeId: data.place?.id || target.placeId,
                placeName: data.displayName,
                communityName: `${data.displayName} Community`,
                country: data.country,
                region: data.region,
                district: data.district,
                village: data.displayName,
              })
            }
            className="min-h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
          >
            Start or steward a community
          </button>
        </section>
      ) : null}

      {/* 7. WHAT IS HERE (services and infrastructure) */}
      {hasServicesSection && (
        <section aria-label="What is here" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-gs-text">
              <Building2 className="h-4 w-4 text-gs-green" aria-hidden="true" />
              <span>What is here</span>
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {factsBySection.services.map((fact) => {
              const label = fact.title || fact.summary;
              const isSelected = selectedServiceFact?.id === fact.id;
              return (
                <button
                  key={fact.id}
                  type="button"
                  onClick={() => setSelectedServiceFact(isSelected ? null : fact)}
                  className={`min-h-11 rounded-xl border px-3 py-2 text-left text-[13px] font-bold transition ${
                    isSelected
                      ? 'border-gs-green bg-gs-green-tint text-gs-green'
                      : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {selectedServiceFact && (
            <FactCard
              fact={selectedServiceFact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          )}
        </section>
      )}

      {/* 8. WHAT THE COMMUNITY NEEDS */}
      {hasNeedsSection && (
        <section aria-label="What the community needs" className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-gs-text">
            <HeartHandshake className="h-4 w-4 text-gs-green" aria-hidden="true" />
            <span>What the community needs</span>
          </h2>

          {factsBySection.needs.map((fact) => (
            <FactCard
              key={fact.id}
              fact={fact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          ))}

          {needsOpportunities.map((opp) => (
            <article
              key={opp.id}
              className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-xl bg-gs-field px-2.5 py-0.5 text-[12px] font-bold text-gs-text">
                  {ASK_TYPE_LABELS[opp.askType]}
                </span>
                <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  {formatTrustLabel(opp.trustLabel)}
                </span>
              </div>
              <h3 className="text-[15px] font-bold text-gs-text break-words">{opp.title}</h3>
              <p className="text-[14px] leading-relaxed text-gs-muted break-words">
                {opp.description}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEnquiryTarget(opp);
                  setEnquiryPersona('member');
                  setEnquiryNote('');
                  setEnquiryError(null);
                }}
                className="min-h-11 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
              >
                I&apos;m interested
              </button>
            </article>
          ))}
        </section>
      )}

      {/* 9. RESOURCES AND OPPORTUNITIES */}
      {hasResourcesOppsSection && (
        <section aria-label="Resources and opportunities" className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-gs-text">
            <Briefcase className="h-4 w-4 text-gs-green" aria-hidden="true" />
            <span>Resources and opportunities</span>
          </h2>

          {factsBySection.landResources.map((fact) => (
            <FactCard
              key={fact.id}
              fact={fact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          ))}

          {resourceOpportunities.map((opp) => (
            <article
              key={opp.id}
              className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center rounded-xl bg-gs-field px-2.5 py-0.5 text-[12px] font-bold text-gs-text">
                  {ASK_TYPE_LABELS[opp.askType]}
                </span>
                <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  {formatTrustLabel(opp.trustLabel)}
                </span>
              </div>
              <h3 className="text-[15px] font-bold text-gs-text break-words">{opp.title}</h3>
              <p className="text-[14px] leading-relaxed text-gs-muted break-words">
                {opp.description}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEnquiryTarget(opp);
                  setEnquiryPersona('member');
                  setEnquiryNote('');
                  setEnquiryError(null);
                }}
                className="min-h-11 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
              >
                I&apos;m interested
              </button>
            </article>
          ))}
        </section>
      )}

      {/* 10. LEADERSHIP AND DECISIONS */}
      {hasLeadershipSection && (
        <section aria-label="Leadership and decisions" className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-gs-text">
            <Landmark className="h-4 w-4 text-gs-green" aria-hidden="true" />
            <span>Leadership and decisions</span>
          </h2>
          {factsBySection.leadership.map((fact) => (
            <FactCard
              key={fact.id}
              fact={fact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          ))}
        </section>
      )}

      {/* 11. STORIES AND "DID YOU KNOW?" */}
      {hasStoriesSection && (
        <section aria-label="Stories and Did you know" className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-gs-text">
            <Sparkles className="h-4 w-4 text-gs-green" aria-hidden="true" />
            <span>Stories and &ldquo;Did you know?&rdquo;</span>
          </h2>
          {factsBySection.storiesAndFacts.map((fact) => (
            <FactCard
              key={fact.id}
              fact={fact}
              canSuggestCorrection={canSubmitFacts}
              onSuggestCorrection={openCorrectionModal}
            />
          ))}
        </section>
      )}

      {/* 12. APPROVER REVIEW QUEUE (Level 3 — visible only to place approver / steward when items are waiting) */}
      {(data.isPlaceApprover || data.isLinkedCommunitySteward) &&
        data.pendingReviewFacts.length > 0 && (
          <section
            aria-label="Waiting for approval"
            className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-gs-green" aria-hidden="true" />
                <h2 className="text-[15px] font-bold text-gs-text">Waiting for approval</h2>
              </div>
              <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-gs-ochre px-2 py-0.5 text-[12px] font-bold text-gs-surface">
                {data.pendingReviewFacts.length}
              </span>
            </div>

            <div className="space-y-3">
              {data.pendingReviewFacts.map((fact) => {
                const isBusy = reviewingFactId === fact.id;
                const catLabel =
                  FACT_CATEGORY_OPTIONS.find((c) => c.id === fact.category)?.label || fact.category;
                return (
                  <div
                    key={fact.id}
                    className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{fact.correctionOfFactId ? 'Suggested correction' : 'Waiting for approval'}</span>
                      </span>
                      <span className="text-[12px] font-semibold text-gs-muted">{catLabel}</span>
                    </div>

                    {fact.title && (
                      <p className="text-[14px] font-bold text-gs-text">{fact.title}</p>
                    )}
                    <p className="text-[14px] text-gs-text break-words">{fact.summary}</p>
                    <p className="text-[12px] text-gs-muted break-words">
                      Source: {fact.source || 'Not given'} · Licence: {fact.licence || 'Not given'} ·
                      Confidence: {CONFIDENCE_LABELS[fact.confidence]}
                    </p>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewFact(fact, 'approve', true)}
                        className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface disabled:opacity-60"
                      >
                        Approve &amp; Community verify
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewFact(fact, 'approve', false)}
                        className="min-h-11 rounded-[22px] border border-gs-green bg-gs-surface px-4 text-[13px] font-bold text-gs-green disabled:opacity-60"
                      >
                        Approve ({formatTrustLabel(fact.trustLabel)})
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReviewFact(fact, 'reject', false)}
                        className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-bold text-gs-text disabled:opacity-60"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      {/* MODAL: Add a fact or suggest a correction */}
      {showFactModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-gs-text/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="place-fact-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !factSubmitting) setShowFactModal(false);
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-gs-border bg-gs-surface p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="place-fact-modal-title" className="text-[18px] font-bold text-gs-text">
                {correctionTarget
                  ? `Suggest a correction for ${data.displayName}`
                  : `Help describe ${data.displayName}`}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowFactModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {correctionTarget && (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[13px] text-gs-muted">
                <p className="font-semibold text-gs-text">Current record</p>
                <p className="mt-1 break-words">{correctionTarget.summary}</p>
              </div>
            )}

            {factModalError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-gs-error-bg px-3 py-2.5 text-[13px] text-gs-error-fg"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{factModalError}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmitFact(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="place-fact-category"
                  className="mb-1 block text-[13px] font-semibold text-gs-text"
                >
                  Section
                </label>
                <select
                  id="place-fact-category"
                  value={factCategory}
                  onChange={(e) => setFactCategory(e.target.value as PlaceFactCategory)}
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                >
                  {FACT_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {isSensitiveCategory(factCategory) && (
                  <p className="mt-1 text-[12px] text-gs-warning-fg">
                    Anything public about land, resources, or leaders requires the place approver&apos;s
                    approval before it appears.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="place-fact-title"
                  className="mb-1 block text-[13px] font-semibold text-gs-text"
                >
                  Short title (optional)
                </label>
                <input
                  id="place-fact-title"
                  type="text"
                  maxLength={120}
                  value={factTitle}
                  onChange={(e) => setFactTitle(e.target.value)}
                  placeholder="e.g. International market, Traditional council"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label
                  htmlFor="place-fact-summary"
                  className="mb-1 block text-[13px] font-semibold text-gs-text"
                >
                  {correctionTarget ? 'Suggested correction' : 'What you know'}
                </label>
                <textarea
                  id="place-fact-summary"
                  rows={3}
                  required
                  maxLength={1000}
                  value={factSummary}
                  onChange={(e) => setFactSummary(e.target.value)}
                  placeholder="Write clearly in plain words…"
                  className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="place-fact-source"
                    className="mb-1 block text-[13px] font-semibold text-gs-text"
                  >
                    Source
                  </label>
                  <input
                    id="place-fact-source"
                    type="text"
                    maxLength={200}
                    value={factSource}
                    onChange={(e) => setFactSource(e.target.value)}
                    placeholder="e.g. Community record, GeoNames"
                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                  />
                </div>
                <div>
                  <label
                    htmlFor="place-fact-licence"
                    className="mb-1 block text-[13px] font-semibold text-gs-text"
                  >
                    Licence
                  </label>
                  <input
                    id="place-fact-licence"
                    type="text"
                    maxLength={120}
                    value={factLicence}
                    onChange={(e) => setFactLicence(e.target.value)}
                    placeholder="e.g. CC BY 4.0, Local knowledge"
                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="place-fact-date"
                    className="mb-1 block text-[13px] font-semibold text-gs-text"
                  >
                    Date retrieved
                  </label>
                  <input
                    id="place-fact-date"
                    type="date"
                    value={factRetrievedAt}
                    onChange={(e) => setFactRetrievedAt(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                  />
                </div>
                <div>
                  <label
                    htmlFor="place-fact-confidence"
                    className="mb-1 block text-[13px] font-semibold text-gs-text"
                  >
                    Confidence
                  </label>
                  <select
                    id="place-fact-confidence"
                    value={factConfidence}
                    onChange={(e) => setFactConfidence(e.target.value as PlaceFactConfidence)}
                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                  >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="place-fact-trust"
                    className="mb-1 block text-[13px] font-semibold text-gs-text"
                  >
                    Source type
                  </label>
                  <select
                    id="place-fact-trust"
                    value={factTrustLabel}
                    onChange={(e) =>
                      setFactTrustLabel(
                        e.target.value as Exclude<CommunityTrustLabel, 'community_verified'>,
                      )
                    }
                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                  >
                    <option value="official_record">Official record</option>
                    <option value="open_data">Open data</option>
                    <option value="estimated">Estimated</option>
                  </select>
                </div>
              </div>

              <p className="text-[12px] text-gs-muted">
                Only a place reviewer can award the <strong>Community verified</strong> label after
                checking this submission.
              </p>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={factSubmitting}
                  onClick={() => setShowFactModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={factSubmitting || !factSummary.trim()}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{factSubmitting ? 'Sending…' : 'Send for approval'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: "I'm interested" Opportunity Enquiry */}
      {enquiryTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-gs-text/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="place-enquiry-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !enquirySubmitting) setEnquiryTarget(null);
          }}
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-gs-border bg-gs-surface p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="place-enquiry-title" className="text-[18px] font-bold text-gs-text">
                I&apos;m interested
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEnquiryTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <p className="text-[14px] font-bold text-gs-text">{enquiryTarget.title}</p>
              <p className="mt-0.5 text-[12px] text-gs-muted">
                Sent to verified contacts for {enquiryTarget.communityName}. No payments or
                deal-making happen inside GeoSmart.
              </p>
            </div>

            {enquiryError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-gs-error-bg px-3 py-2.5 text-[13px] text-gs-error-fg"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{enquiryError}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleSubmitEnquiry(e)} className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="text-[13px] font-semibold text-gs-text">
                  How are you enquiring?
                </legend>
                {(
                  [
                    { id: 'member', label: 'Community member' },
                    { id: 'diaspora', label: 'Diaspora member' },
                    { id: 'partner', label: 'Investor or partner' },
                  ] as Array<{ id: OpportunityEnquiryPersona; label: string }>
                ).map((option) => (
                  <label
                    key={option.id}
                    className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-[14px] font-medium ${
                      enquiryPersona === option.id
                        ? 'border-gs-green bg-gs-green-tint text-gs-green'
                        : 'border-gs-border bg-gs-surface text-gs-text'
                    }`}
                  >
                    <input
                      type="radio"
                      name="place-enquiry-persona"
                      value={option.id}
                      checked={enquiryPersona === option.id}
                      onChange={() => setEnquiryPersona(option.id)}
                      className="h-4 w-4 accent-gs-green"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </fieldset>

              <div>
                <label
                  htmlFor="place-enquiry-note"
                  className="mb-1 block text-[13px] font-semibold text-gs-text"
                >
                  Short message (optional)
                </label>
                <textarea
                  id="place-enquiry-note"
                  rows={3}
                  maxLength={1000}
                  value={enquiryNote}
                  onChange={(e) => setEnquiryNote(e.target.value)}
                  placeholder="Share how you would like to help or connect…"
                  className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={enquirySubmitting}
                  onClick={() => setEnquiryTarget(null)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={enquirySubmitting}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface disabled:opacity-60"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{enquirySubmitting ? 'Sending…' : 'Send enquiry'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quiet link to manage personal places if user has none of the deeper sections */}
      {!hasAboutSection &&
        !hasServicesSection &&
        !hasNeedsSection &&
        !hasResourcesOppsSection &&
        !hasLeadershipSection &&
        !hasStoriesSection && (
          <div className="flex items-center justify-between gap-2 px-1 pt-1 text-[12px] text-gs-muted">
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Place facts appear here once verified and approved.</span>
            </span>
            <button
              type="button"
              onClick={onManageMyPlaces}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 font-bold text-gs-green hover:underline"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>My places</span>
            </button>
          </div>
        )}
    </div>
  );
};
