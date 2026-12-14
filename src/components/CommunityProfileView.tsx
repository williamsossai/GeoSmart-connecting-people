import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe2,
  Lock,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  proposeStewardActionFs,
  updateMyStewardProfileNameOptInFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityDiscovery,
  CommunityHeritageLink,
  CommunityNamedStewardCard,
  CommunityPublicProfile,
  CommunityPublicVisibilitySettings,
  CommunitySteward,
  CommunityStewardAction,
  CommunityStewardGroup,
  CommunityStewardRole,
  CommunityVerification,
  CommunityVerificationTier,
  Release2Community,
  Release2CommunityKind,
} from '../types.ts';
import { CommunityHeritageMap } from './CommunityHeritageMap.tsx';

interface MemberProfileModeProps {
  mode: 'member';
  community: Release2Community;
  stewards: CommunitySteward[];
  heritageLinks: CommunityHeritageLink[];
  verifications: CommunityVerification[];
  pendingActions: CommunityStewardAction[];
  publicProfile: CommunityPublicProfile | null;
  uid: string;
  isGovSteward: boolean;
  isStewardOrAgent: boolean;
  mySteward: CommunitySteward | null;
  onOpenHeritageMap: () => void;
  onOpenRulesTab: () => void;
  onOpenStewardTools: () => void;
  onVerifyHeritageLink?: (target: {
    targetCollection: 'verifications';
    targetId: string;
    title: string;
    currentTier: CommunityVerificationTier;
    vouchCount: number;
  }) => void;
  onRefresh: (msg?: string) => Promise<void> | void;
}

interface PublicProfileModeProps {
  mode: 'public';
  publicProfile: CommunityPublicProfile;
  fallbackDiscovery?: CommunityDiscovery;
}

type CommunityProfileViewProps = MemberProfileModeProps | PublicProfileModeProps;

const DEFAULT_VISIBILITY: CommunityPublicVisibilitySettings = {
  visibleToNonMembers: false,
  showName: false,
  showLocation: false,
  showDescription: false,
  showRules: false,
  showNamedStewards: false,
  showMemberCounts: false,
  showHeritageMap: false,
};

const KIND_LABELS: Record<Release2CommunityKind, string> = {
  village: 'Village',
  clan: 'Clan',
  association: 'Association',
};

const GROUP_LABELS: Record<CommunityStewardGroup, string> = {
  elders: 'Elders',
  women: 'Women',
  youth: 'Youth',
  general: 'General community',
};

function formatStewardRole(role: CommunityStewardRole): string {
  if (role === 'founding_steward') return 'Founding steward';
  if (role === 'elder_advisor') return 'Elder advisor';
  if (role === 'field_agent') return 'Approved field agent';
  return 'Steward';
}

function formatLocation(parts: {
  village?: string;
  district?: string;
  region?: string;
  country?: string;
}): string {
  return [parts.village, parts.district, parts.region, parts.country]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(', ');
}

export const CommunityProfileView: React.FC<CommunityProfileViewProps> = (props) => {
  const isMemberMode = props.mode === 'member';

  const savedVisibility: CommunityPublicVisibilitySettings = useMemo(() => {
    if (props.mode === 'public') {
      return props.publicProfile.visibility || DEFAULT_VISIBILITY;
    }
    return (
      props.community.publicProfileSettings ||
      props.publicProfile?.visibility ||
      DEFAULT_VISIBILITY
    );
  }, [props]);

  const [draftVisibility, setDraftVisibility] =
    useState<CommunityPublicVisibilitySettings>(savedVisibility);
  const [visSummary, setVisSummary] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraftVisibility(savedVisibility);
  }, [savedVisibility]);

  if (props.mode === 'public') {
    const { publicProfile, fallbackDiscovery } = props;
    const vis = publicProfile.visibility || DEFAULT_VISIBILITY;
    const showAny = publicProfile.enabled && vis.visibleToNonMembers;
    const displayName =
      showAny && vis.showName
        ? publicProfile.name || fallbackDiscovery?.name || 'Community Profile'
        : 'Community Profile';
    const locationText =
      showAny && vis.showLocation ? formatLocation(publicProfile) : '';
    const countsVisible =
      showAny &&
      vis.showMemberCounts &&
      publicProfile.communityStatus === 'active' &&
      publicProfile.residentDisplayCount !== null &&
      publicProfile.extendedDisplayCount !== null;

    return (
      <div className="space-y-4">
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-semibold text-[#05224C]">
                Public Community Profile (Shared with non-members)
              </span>
              {showAny && vis.showName && publicProfile.communityKind && (
                <>
                  <span>·</span>
                  <span>{KIND_LABELS[publicProfile.communityKind]}</span>
                </>
              )}
              <span>·</span>
              <span>
                {publicProfile.communityStatus === 'active' ? 'Active community' : 'Forming'}
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-[#05224C]">{displayName}</h2>

            {locationText ? (
              <p className="text-xs sm:text-sm text-slate-700 flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>{locationText}</span>
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                Location details are kept community-only by this community&rsquo;s stewards.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 flex items-start gap-2.5">
            <Eye className="w-4 h-4 text-[#05224C] shrink-0 mt-0.5" />
            <span>
              Non-members can see only the specific sections approved by two community stewards. Member directories, notice boards, and private family records are never shared publicly.
            </span>
          </div>

          {showAny && vis.showDescription && publicProfile.description && (
            <div className="space-y-1 pt-1 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                About This Community
              </h3>
              <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                {publicProfile.description}
              </p>
            </div>
          )}

          {/* Member Counts (Public only if stewards opted in AND active AND both >= minGroupSize) */}
          {showAny && vis.showMemberCounts && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Confirmed Membership Counts
              </h3>
              {countsVisible ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Confirmed Residents</p>
                    <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                      {publicProfile.residentDisplayCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">
                      Confirmed Extended Members
                    </p>
                    <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                      {publicProfile.extendedDisplayCount}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <span>
                    Separate resident and extended counts stay hidden until the community is active and both groups have at least {publicProfile.minGroupSize} confirmed members.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Stewards who chose to be named */}
          {showAny && vis.showNamedStewards && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Stewards Who Chose to Be Named
              </h3>
              {publicProfile.namedStewards.length === 0 ? (
                <p className="text-xs text-slate-600">
                  No stewards have opted in to list their name publicly.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {publicProfile.namedStewards.map((stew) => (
                    <div
                      key={stew.uid}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-0.5"
                    >
                      <p className="text-sm font-bold text-slate-900">{stew.displayName}</p>
                      <p className="text-xs text-slate-600">
                        {formatStewardRole(stew.role)} · {GROUP_LABELS[stew.stewardGroup]}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Published Rules */}
          {showAny && vis.showRules && publicProfile.rulesText && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Published Community Rules
              </h3>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                {publicProfile.rulesText}
              </div>
            </div>
          )}
        </section>

        {showAny && vis.showHeritageMap && (
          <CommunityHeritageMap
            communityName={displayName}
            communityLocationLabel={locationText || 'Community area'}
            links={publicProfile.heritageLinks}
            readOnly
          />
        )}
      </div>
    );
  }

  // Member Workspace Mode
  const {
    community,
    stewards,
    heritageLinks,
    pendingActions,
    uid,
    isGovSteward,
    mySteward,
    onOpenHeritageMap,
    onOpenRulesTab,
    onOpenStewardTools,
    onRefresh,
  } = props;

  const locationText = formatLocation(community);
  const bothCountsVisible =
    community.status === 'active' &&
    community.residentDisplayCount !== null &&
    community.extendedDisplayCount !== null;

  const namedStewards: CommunityNamedStewardCard[] = stewards
    .filter(
      (s) => s.status === 'active' && s.role !== 'field_agent' && s.showNameOnProfile === true,
    )
    .map((s) => ({
      uid: s.personUid || s.id,
      displayName: s.personDisplayName,
      role: s.role,
      stewardGroup: s.stewardGroup || 'general',
    }));

  const pendingShareProposal = pendingActions.find(
    (a) => a.actionType === 'cross_community_share',
  );

  const canModifyMyStewardNameOptIn = Boolean(
    mySteward && mySteward.status === 'active' && mySteward.role !== 'field_agent',
  );

  const handleToggleMyStewardName = async () => {
    if (!canModifyMyStewardNameOptIn || !mySteward) return;
    const nextVal = !Boolean(mySteward.showNameOnProfile);
    setBusyKey('steward_name_optin');
    setErrorMsg(null);
    try {
      await updateMyStewardProfileNameOptInFs(uid, community.id, nextVal);
      await onRefresh(
        nextVal
          ? 'Your name now appears among stewards who chose to be named on the community profile.'
          : 'Your name was removed from the named stewards list on the community profile.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update your steward name preference.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeVisibilityChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGovSteward) return;
    setBusyKey('propose_visibility');
    setErrorMsg(null);
    try {
      const enabledLabels = [
        draftVisibility.showName ? 'Name' : '',
        draftVisibility.showLocation ? 'Location' : '',
        draftVisibility.showDescription ? 'Description' : '',
        draftVisibility.showRules ? 'Published rules' : '',
        draftVisibility.showNamedStewards ? 'Named stewards' : '',
        draftVisibility.showMemberCounts ? 'Member counts' : '',
        draftVisibility.showHeritageMap ? 'Heritage map' : '',
      ].filter(Boolean);

      const defaultSummary = !draftVisibility.visibleToNonMembers
        ? 'Keep community profile strictly community-only (hidden from non-members)'
        : `Share non-member profile sections: ${
            enabledLabels.length > 0 ? enabledLabels.join(', ') : 'none selected'
          }`;

      await proposeStewardActionFs(uid, community.id, {
        actionType: 'cross_community_share',
        targetCollection: 'communities',
        targetId: community.id,
        summary: visSummary.trim() || defaultSummary,
        rulesClause: 'Community profile visibility to non-members',
        proposedData: {
          publicProfileSettings: draftVisibility,
        },
      });
      setVisSummary('');
      await onRefresh(
        'Non-member visibility change proposed. A second steward must agree in Steward Tools before it takes effect.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not propose visibility settings.'));
    } finally {
      setBusyKey(null);
    }
  };

  const visibilityHasDiff =
    JSON.stringify(draftVisibility) !== JSON.stringify(savedVisibility);

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs sm:text-sm flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Community Identity & Location */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>{KIND_LABELS[community.communityKind]}</span>
              <span>·</span>
              <span>{community.status === 'active' ? 'Active community' : 'Forming'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#05224C] leading-tight">
              {community.name}
            </h2>
            {locationText && (
              <p className="text-xs sm:text-sm text-slate-700 flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>{locationText}</span>
              </p>
            )}
          </div>

          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 shrink-0 ${
              savedVisibility.visibleToNonMembers
                ? 'border-sky-200 bg-sky-50/70 text-[#05224C]'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            {savedVisibility.visibleToNonMembers ? (
              <>
                <Eye className="w-4 h-4 shrink-0" />
                <span>Selected fields shared with non-members</span>
              </>
            ) : (
              <>
                <EyeOff className="w-4 h-4 shrink-0" />
                <span>Community-only visibility (default)</span>
              </>
            )}
          </div>
        </div>

        {/* Description */}
        <div className="space-y-1 pt-2 border-t border-slate-100">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Description
          </h3>
          <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
            {community.description || 'No community description added yet.'}
          </p>
        </div>

        {/* Separate Member Counts (Privacy Threshold) */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>Confirmed Member Counts</span>
          </h3>
          {bothCountsVisible ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-semibold text-slate-600">Confirmed Residents</p>
                <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                  {community.residentDisplayCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-xs font-semibold text-slate-600">Confirmed Extended Members</p>
                <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                  {community.extendedDisplayCount}
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                Resident and extended member counts remain hidden until the community is Active and both groups independently exceed {community.minGroupSize} confirmed members.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Stewards Who Chose to Be Named */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
        <div className="space-y-1">
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Stewards Who Chose to Be Named
          </h3>
          <p className="text-xs sm:text-sm text-slate-600">
            Stewards stay unlisted on the public profile by default unless they individually choose to show their name.
          </p>
        </div>

        {canModifyMyStewardNameOptIn && mySteward && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-bold text-slate-900">
                Your steward name setting:{' '}
                {mySteward.showNameOnProfile ? 'Shown on community profile' : 'Hidden (default)'}
              </p>
              <p className="text-slate-600">
                Non-members can only see named stewards if stewards also enable Named Stewards below.
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey === 'steward_name_optin'}
              onClick={() => void handleToggleMyStewardName()}
              className="min-h-11 px-4 py-2 rounded-xl border border-[#05224C] bg-white hover:bg-sky-50 text-xs sm:text-sm font-semibold text-[#05224C] shrink-0 disabled:opacity-50"
            >
              {busyKey === 'steward_name_optin'
                ? 'Saving…'
                : mySteward.showNameOnProfile
                  ? 'Hide my name from profile'
                  : 'Show my name on profile'}
            </button>
          </div>
        )}

        {namedStewards.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            No stewards have chosen to list their name on the community profile yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {namedStewards.map((stew) => (
              <div
                key={stew.uid}
                className="rounded-xl border border-slate-200 p-3.5 bg-white space-y-0.5"
              >
                <p className="text-sm font-bold text-slate-900">
                  {stew.displayName}
                  {stew.uid === uid ? ' (You)' : ''}
                </p>
                <p className="text-xs text-slate-600">
                  {formatStewardRole(stew.role)} · {GROUP_LABELS[stew.stewardGroup]}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Published Rules Summary */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-[#05224C]" />
            <span>Published Community Rules</span>
          </h3>
          <button
            type="button"
            onClick={onOpenRulesTab}
            className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] shrink-0"
          >
            Open Rules page
          </button>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
          {community.rulesText}
        </div>
      </section>

      {/* Community Heritage Map Quick Summary */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Globe2 className="w-5 h-5 text-[#05224C]" />
              <span>Community Heritage Map</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              {heritageLinks.length === 0
                ? 'No ward or community-level origin links added yet.'
                : `${heritageLinks.length} community or ward-level ${
                    heritageLinks.length === 1 ? 'origin link' : 'origin links'
                  } mapped (no individual addresses).`}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHeritageMap}
            className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold shrink-0"
          >
            Open Heritage Map
          </button>
        </div>
      </section>

      {/* Steward Non-Member Visibility Controls */}
      {isGovSteward && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-[#05224C] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 shrink-0" />
              <span>Non-Member Visibility Controls</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              By default, this community profile is visible to members only. Stewards can choose what—if anything—is shown to non-members. Any change requires two stewards to agree.
            </p>
          </div>

          {pendingShareProposal && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
              <div>
                <p className="font-bold">Visibility update waiting in Approvals Queue</p>
                <p className="mt-0.5">{pendingShareProposal.summary}</p>
              </div>
              <button
                type="button"
                onClick={onOpenStewardTools}
                className="min-h-10 px-3.5 py-2 rounded-lg bg-amber-900 text-white font-semibold shrink-0"
              >
                Review in Steward Tools
              </button>
            </div>
          )}

          {community.stewardCount < 2 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
              At least 2 active stewards are required before approving non-member visibility settings. Appoint a second steward in Overview first.
            </div>
          )}

          <form onSubmit={handleProposeVisibilityChange} className="space-y-4">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer min-h-11">
              <input
                type="checkbox"
                checked={draftVisibility.visibleToNonMembers}
                onChange={(e) =>
                  setDraftVisibility((prev) => ({
                    ...prev,
                    visibleToNonMembers: e.target.checked,
                  }))
                }
                className="mt-0.5 w-5 h-5 accent-[#05224C] shrink-0"
              />
              <div className="text-xs sm:text-sm">
                <span className="font-bold text-slate-900 block">
                  Allow selected profile sections to be viewed by non-members
                </span>
                <span className="text-slate-600 text-xs">
                  When unchecked, non-members see only the community-only notice.
                </span>
              </div>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  {
                    key: 'showName',
                    label: 'Community name & kind',
                    hint: 'Shows the community title and whether it is a village, clan, or association.',
                  },
                  {
                    key: 'showLocation',
                    label: 'Community location',
                    hint: 'Shows village, district, region, and country (never personal addresses).',
                  },
                  {
                    key: 'showDescription',
                    label: 'Community description',
                    hint: 'Shows the overview written for the community.',
                  },
                  {
                    key: 'showRules',
                    label: 'Published rules',
                    hint: 'Allows prospective members to read the rules before requesting to join.',
                  },
                  {
                    key: 'showNamedStewards',
                    label: 'Stewards who chose to be named',
                    hint: 'Lists only stewards who personally opted in to show their name.',
                  },
                  {
                    key: 'showMemberCounts',
                    label: 'Separate resident & extended counts',
                    hint: `Only displayed when Active and both groups reach ${community.minGroupSize} members.`,
                  },
                  {
                    key: 'showHeritageMap',
                    label: 'Community heritage map',
                    hint: 'Shows coarse community/ward origin links without personal records.',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer min-h-11 ${
                    draftVisibility.visibleToNonMembers
                      ? 'border-slate-200 bg-white hover:bg-slate-50'
                      : 'border-slate-200 bg-slate-50/50 opacity-60'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!draftVisibility.visibleToNonMembers}
                    checked={draftVisibility[item.key]}
                    onChange={(e) =>
                      setDraftVisibility((prev) => ({
                        ...prev,
                        [item.key]: e.target.checked,
                      }))
                    }
                    className="mt-0.5 w-4 h-4 accent-[#05224C] shrink-0"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-slate-900 block">{item.label}</span>
                    <span className="text-slate-600">{item.hint}</span>
                  </div>
                </label>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Reason / Steward Log Note (Optional)
              </label>
              <input
                type="text"
                maxLength={250}
                value={visSummary}
                onChange={(e) => setVisSummary(e.target.value)}
                placeholder="e.g. Share rules and location so diaspora families know what we stand for"
                className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-600 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#05224C] shrink-0" />
                <span>Proposals appear in Steward Tools for a second steward to agree.</span>
              </span>
              <button
                type="submit"
                disabled={
                  busyKey === 'propose_visibility' ||
                  community.stewardCount < 2 ||
                  !visibilityHasDiff
                }
                className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold shrink-0 disabled:opacity-50"
              >
                {busyKey === 'propose_visibility'
                  ? 'Proposing…'
                  : 'Propose visibility change'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
};
