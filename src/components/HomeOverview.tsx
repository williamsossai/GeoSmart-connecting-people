import React, { useEffect, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { User, Users, Compass, MapPin, ArrowRight, Shield, ShieldCheck } from 'lucide-react';
import { UserAvatar } from './UserAvatar.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import {
  listIncomingChildHandoversFs,
  listMyClaimedChildProfilesFs,
} from '../lib/firestore-repo.ts';
import type { ChildHandoverSummary, ChildProfileRecord } from '../types.ts';

interface HomeOverviewProps {
  onNavigate: (tab: 'profile' | 'family' | 'community' | 'place', familyView?: 'overview' | 'invitations') => void;
  onOpenHandoverReview?: (profile: ChildProfileRecord) => void;
}

export const HomeOverview: React.FC<HomeOverviewProps> = ({ onNavigate, onOpenHandoverReview }) => {
  const { currentUser, emailVerificationRequired, userOverview } = useAuth();
  const { t } = useTranslation();
  const [pendingHandovers, setPendingHandovers] = useState<ChildHandoverSummary[]>([]);
  const [unreviewedProfiles, setUnreviewedProfiles] = useState<ChildProfileRecord[]>([]);

  useEffect(() => {
    if (!currentUser?.uid || emailVerificationRequired) return;
    let cancelled = false;
    Promise.all([
      listIncomingChildHandoversFs(currentUser.uid).catch(() => [] as ChildHandoverSummary[]),
      listMyClaimedChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
    ]).then(([handovers, claimed]) => {
      if (cancelled) return;
      setPendingHandovers(handovers);
      setUnreviewedProfiles(claimed.filter((p) => !p.reviewCompletedAt));
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, emailVerificationRequired, userOverview?.stats.familyCount]);

  const stats = userOverview?.stats || {
    countriesCount: 0,
    placesCount: 0,
    communitiesCount: 0,
    familyCount: 0,
  };

  const displayName = userOverview?.person?.firstName
    ? `${userOverview.person.firstName} ${userOverview.person.lastName || ''}`.trim()
    : userOverview?.user?.displayName || 'Friend';

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10 space-y-5 sm:space-y-8">
      {/* Header section */}
      <div className="space-y-2 sm:space-y-3">
        <div className="flex items-center gap-3.5 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-label={t('home.profileCta')}
            className="rounded-full shrink-0 transition hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] focus-visible:ring-offset-2"
          >
            <UserAvatar
              firstName={userOverview?.person?.firstName}
              lastName={userOverview?.person?.lastName}
              displayName={displayName}
              avatarUrl={userOverview?.profile?.avatarUrl}
              avatarStyle={userOverview?.profile?.avatarStyle}
              size="lg"
            />
          </button>
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-[#05224C]">
            {t('home.welcome', { name: displayName })}
          </h1>
        </div>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl leading-relaxed">
          {t('home.subtitle')}
        </p>

        {/* Quiet inline summary */}
        <p className="pt-0.5 text-xs font-medium text-slate-600 tabular-nums">
          <span className="font-bold text-[#05224C]">{stats.countriesCount}</span>{' '}
          {stats.countriesCount === 1 ? 'country' : 'countries'}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-bold text-[#05224C]">{stats.placesCount}</span>{' '}
          {stats.placesCount === 1 ? 'place' : 'places'}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-bold text-[#05224C]">{stats.communitiesCount}</span>{' '}
          {stats.communitiesCount === 1 ? 'community' : 'communities'}
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="font-bold text-[#05224C]">{stats.familyCount}</span>{' '}
          {stats.familyCount === 1 ? 'family connection' : 'family connections'}
        </p>
      </div>

      {/* 18+ Childhood Record Handover / Review Banner */}
      {(unreviewedProfiles.length > 0 || pendingHandovers.length > 0) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#05224C] text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#05224C]">
                {unreviewedProfiles.length > 0
                  ? 'Review your handed-over childhood heritage record'
                  : 'Your childhood heritage profile is ready at 18'}
              </h2>
              <p className="mt-0.5 text-xs text-emerald-950">
                {unreviewedProfiles.length > 0
                  ? 'Inspect every field, decide who (if anyone) can keep viewing it, or delete it completely.'
                  : `${pendingHandovers[0].guardianName} prepared custody handover for ${pendingHandovers[0].childFirstName}. Open Invitations to claim and review everything.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (unreviewedProfiles.length > 0 && onOpenHandoverReview) {
                onOpenHandoverReview(unreviewedProfiles[0]);
              } else {
                onNavigate('family', 'invitations');
              }
            }}
            className="min-h-11 shrink-0 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b]"
          >
            {unreviewedProfiles.length > 0 ? 'Review Everything' : 'Claim & Review'}
          </button>
        </div>
      )}

      {/* Four Primary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 sm:gap-5">
        {/* 1. My Profile */}
        <button
          onClick={() => onNavigate('profile')}
          className="group text-left p-5 sm:p-7 rounded-2xl bg-white border border-slate-200/80 hover:border-[#05224C]/30 hover:shadow-md transition duration-200 relative overflow-hidden flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#05224C] flex items-center justify-center group-hover:bg-[#05224C] group-hover:text-white transition duration-200">
              <User className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#05224C] transition">
                {t('home.profileTitle')}
              </h2>
              <p className="text-sm font-medium text-slate-500 mt-0.5">{t('home.profilePrompt')}</p>
              <p className="text-xs text-slate-600 mt-2.5 leading-relaxed line-clamp-2">
                {userOverview?.profile.bio || t('home.profileFallbackDesc')}
              </p>
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-[#05224C]">
            <span>{t('home.profileCta')}</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition duration-200" />
          </div>
        </button>

        {/* 2. My Family */}
        <button
          onClick={() => onNavigate('family')}
          className="group text-left p-6 sm:p-7 rounded-2xl bg-white border border-slate-200/80 hover:border-[#05224C]/30 hover:shadow-md transition duration-200 relative overflow-hidden flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#05224C] flex items-center justify-center group-hover:bg-[#05224C] group-hover:text-white transition duration-200">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#05224C] transition">
                {t('home.familyTitle')}
              </h2>
              <p className="text-sm font-medium text-slate-500 mt-0.5">{t('home.familyPrompt')}</p>
              <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">
                {stats.familyCount > 0
                  ? t('home.familyCountDesc', { count: stats.familyCount })
                  : t('home.familyEmptyDesc')}
              </p>
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-[#05224C]">
            <span>{t('home.familyCta')}</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition duration-200" />
          </div>
        </button>

        {/* 3. My Community */}
        <button
          onClick={() => onNavigate('community')}
          className="group text-left p-6 sm:p-7 rounded-2xl bg-white border border-slate-200/80 hover:border-[#05224C]/30 hover:shadow-md transition duration-200 relative overflow-hidden flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#05224C] flex items-center justify-center group-hover:bg-[#05224C] group-hover:text-white transition duration-200">
              <Compass className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#05224C] transition">
                {t('home.communityTitle')}
              </h2>
              <p className="text-sm font-medium text-slate-500 mt-0.5">{t('home.communityPrompt')}</p>
              <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">
                {stats.communitiesCount > 0
                  ? t('home.communityCountDesc', { count: stats.communitiesCount })
                  : t('home.communityEmptyDesc')}
              </p>
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-[#05224C]">
            <span>{t('home.communityCta')}</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition duration-200" />
          </div>
        </button>

        {/* 4. My Place */}
        <button
          onClick={() => onNavigate('place')}
          className="group text-left p-6 sm:p-7 rounded-2xl bg-white border border-slate-200/80 hover:border-[#05224C]/30 hover:shadow-md transition duration-200 relative overflow-hidden flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#05224C] flex items-center justify-center group-hover:bg-[#05224C] group-hover:text-white transition duration-200">
              <MapPin className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#05224C] transition">
                {t('home.placeTitle')}
              </h2>
              <p className="text-sm font-medium text-slate-500 mt-0.5">
                {t('home.placePrompt')}
              </p>
              <p className="text-xs text-slate-600 mt-2.5 leading-relaxed">
                {stats.placesCount > 0
                  ? t('home.placeCountDesc', { count: stats.placesCount })
                  : t('home.placeEmptyDesc')}
              </p>
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs font-semibold text-[#05224C]">
            <span>{t('home.placeCta')}</span>
            <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition duration-200" />
          </div>
        </button>
      </div>

      {/* Trust & Privacy Note */}
      <div className="p-4 rounded-xl bg-slate-100/70 border border-slate-200/80 flex items-center space-x-3 text-xs text-slate-600">
        <Shield className="w-4 h-4 text-emerald-700 flex-shrink-0" />
        <span>
          <strong>{t('home.privacyNoteTitle')}</strong> {t('home.privacyNoteBody')}
        </span>
      </div>
    </div>
  );
};
