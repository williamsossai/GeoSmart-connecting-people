import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './components/AuthContext.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { Navigation } from './components/Navigation.tsx';
import { HomeOverview } from './components/HomeOverview.tsx';
import { WorkspaceNavigation } from './components/WorkspaceNavigation.tsx';
import { InvitationNotificationsProvider } from './components/InvitationNotificationsContext.tsx';
import { ConnectivityBanner } from './components/ConnectivityBanner.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LanguageSelector } from './components/LanguageSelector.tsx';
import { useTranslation } from './i18n/LanguageContext.tsx';
import {
  FamilySubView,
  getWorkspacePath,
  getWorkspaceRoute,
  WorkspaceRoute,
  WorkspaceSection,
} from './lib/workspace-routes.ts';
import { ShieldCheck, Database, MailCheck } from 'lucide-react';
import {
  extractHandoverCodeFromLocation,
  extractInviteCodeFromLocation,
  getPendingHandoverCode,
  getPendingInviteCode,
  setPendingHandoverCode,
  setPendingInviteCode,
} from './lib/branch-sharing.ts';
import { listMyClaimedChildProfilesFs } from './lib/firestore-repo.ts';
import type { ChildProfileRecord } from './types.ts';

const ProfileView = lazy(() =>
  import('./components/ProfileView.tsx').then((m) => ({ default: m.ProfileView })),
);
const FamilyView = lazy(() =>
  import('./components/FamilyView.tsx').then((m) => ({ default: m.FamilyView })),
);
const CommunityView = lazy(() =>
  import('./components/CommunityView.tsx').then((m) => ({ default: m.CommunityView })),
);
const PlaceView = lazy(() =>
  import('./components/PlaceView.tsx').then((m) => ({ default: m.PlaceView })),
);
const AdminConsole = lazy(() =>
  import('./components/AdminConsole.tsx').then((m) => ({ default: m.AdminConsole })),
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal.tsx').then((m) => ({ default: m.OnboardingModal })),
);
const EditProfileModal = lazy(() =>
  import('./components/EditProfileModal.tsx').then((m) => ({ default: m.EditProfileModal })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal.tsx').then((m) => ({ default: m.SettingsModal })),
);
const DeleteAccountModal = lazy(() =>
  import('./components/DeleteAccountModal.tsx').then((m) => ({ default: m.DeleteAccountModal })),
);
const ChildHandoverReviewModal = lazy(() =>
  import('./components/ChildHandoverReviewModal.tsx').then((m) => ({ default: m.ChildHandoverReviewModal })),
);

const SectionFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="max-w-5xl mx-auto px-4 py-12 flex items-center justify-center">
    <div className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-500">
      <div className="w-4 h-4 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin" />
      <span>{label}</span>
    </div>
  </div>
);

const readLocation = () => {
  const urlInvite = extractInviteCodeFromLocation();
  if (urlInvite) {
    setPendingInviteCode(urlInvite);
  }
  const urlHandover = extractHandoverCodeFromLocation();
  if (urlHandover) {
    setPendingHandoverCode(urlHandover);
  }
  let pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const knownRoutes = new Set(['/', '/profile', '/family', '/family/tree', '/family/wall', '/family/groups', '/family/invitations', '/family/stories', '/family/events', '/community', '/place', '/admin']);
  if (!knownRoutes.has(pathname)) {
    window.history.replaceState(null, '', `/${window.location.search || ''}`);
    pathname = '/';
  }
  return {
    isAdminRoute: pathname === '/admin',
    workspaceRoute: getWorkspaceRoute(pathname),
  };
};

const MainAppContent: React.FC = () => {
  const {
    currentUser,
    loading,
    emailVerificationRequired,
    userOverview,
    refreshOverview,
    serviceError,
    resendVerificationEmail,
    checkVerification,
    signOut,
  } = useAuth();
  const { t } = useTranslation();
  const [locationState, setLocationState] = useState(readLocation);
  const [visitedSections, setVisitedSections] = useState<Set<WorkspaceSection>>(
    () => new Set([readLocation().workspaceRoute.section]),
  );
  const { isAdminRoute, workspaceRoute } = locationState;
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [handoverReviewProfile, setHandoverReviewProfile] = useState<ChildProfileRecord | null>(null);

  useEffect(() => {
    const syncRoute = () => {
      const next = readLocation();
      setLocationState(next);
      if (!next.isAdminRoute) {
        setVisitedSections((visited) => new Set(visited).add(next.workspaceRoute.section));
      }
    };
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigateTo = (section: WorkspaceSection, familyView: FamilySubView = 'overview') => {
    const next: WorkspaceRoute = { section, familyView: section === 'family' ? familyView : 'overview' };
    const path = getWorkspacePath(section, next.familyView);
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
    setLocationState({ isAdminRoute: false, workspaceRoute: next });
    setVisitedSections((visited) => new Set(visited).add(section));
  };

  useEffect(() => {
    if (loading || !currentUser || emailVerificationRequired || isAdminRoute) return;
    const pendingInvite = getPendingInviteCode();
    const pendingHandover = getPendingHandoverCode();
    if (
      (pendingInvite || pendingHandover) &&
      (workspaceRoute.section !== 'family' || workspaceRoute.familyView !== 'invitations')
    ) {
      navigateTo('family', 'invitations');
    }
  }, [loading, currentUser, emailVerificationRequired, isAdminRoute, workspaceRoute.section, workspaceRoute.familyView]);

  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired || isAdminRoute) return;
    let cancelled = false;
    listMyClaimedChildProfilesFs(currentUser.uid)
      .then((profiles) => {
        if (cancelled) return;
        const pendingReview = profiles.find((p) => !p.reviewCompletedAt);
        if (pendingReview) {
          setHandoverReviewProfile((prev) => prev || pendingReview);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loading, currentUser?.uid, emailVerificationRequired, isAdminRoute]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-[#05224C] text-sky-300 font-bold flex items-center justify-center animate-pulse text-lg shadow-md">
          GS
        </div>
        <p className="text-sm font-medium text-slate-500">{t('app.connecting')}</p>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthModal />;
  }

  if (emailVerificationRequired) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4 shadow-md">
          <div className="w-12 h-12 rounded-full bg-sky-50 text-[#05224C] flex items-center justify-center mx-auto">
            <MailCheck className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">{t('auth.verifyEmailTitle')}</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {t('auth.verifyEmailBody', { email: currentUser.email || '' })}
          </p>
          {getPendingInviteCode() && (
            <p className="text-xs rounded-lg bg-sky-50 border border-sky-200 text-[#05224C] px-3 py-2 text-left">
              {t('auth.verifyEmailInviteNote')}
            </p>
          )}
          {verificationNotice && (
            <p className="text-xs rounded-lg bg-sky-50 border border-sky-200 text-sky-900 px-3 py-2">
              {verificationNotice}
            </p>
          )}
          <div className="flex flex-col space-y-2 pt-2">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={async () => {
                setVerificationBusy(true);
                setVerificationNotice(null);
                try {
                  const verified = await checkVerification();
                  if (!verified) {
                    setVerificationNotice(t('auth.verifyEmailNotYet'));
                  }
                } catch (err: any) {
                  setVerificationNotice(err?.message || t('common.tryAgain'));
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="min-h-11 rounded-lg bg-[#05224C] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#07306b] disabled:opacity-60"
            >
              {t('auth.verifyEmailContinue')}
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={async () => {
                setVerificationBusy(true);
                setVerificationNotice(null);
                try {
                  await resendVerificationEmail();
                  setVerificationNotice(t('auth.verifyEmailSent'));
                } catch (err: any) {
                  setVerificationNotice(err?.message || t('common.tryAgain'));
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {t('auth.verifyEmailResend')}
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={() => void signOut()}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 pt-1"
            >
              {t('auth.signOutOther')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (serviceError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-3 shadow-md">
          <h2 className="text-xl font-bold text-slate-900">{t('auth.loadErrorTitle')}</h2>
          <p className="text-sm text-slate-600">{serviceError}</p>
          <button
            type="button"
            onClick={() => void refreshOverview()}
            className="mt-3 min-h-10 rounded-lg bg-[#05224C] px-4 py-2 text-sm font-medium text-white hover:bg-[#07306b]"
          >
            {t('common.tryAgain')}
          </button>
        </div>
      </div>
    );
  }

  // If user is suspended
  if (userOverview?.user.status === 'suspended') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4 shadow-md">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
            ✕
          </div>
          <h2 className="text-xl font-bold text-slate-900">{t('auth.suspendedTitle')}</h2>
          <p className="text-sm text-slate-600">
            {t('auth.suspendedBody')}
          </p>
        </div>
      </div>
    );
  }

  // The admin console is served only from /admin and never appears in the
  // regular user's navigation or application view.
  if (isAdminRoute) {
    if (userOverview?.user.role !== 'admin') {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl border border-red-200 p-8 text-center space-y-4 shadow-md">
            <h1 className="text-xl font-bold text-slate-900">{t('auth.adminRequiredTitle')}</h1>
            <p className="text-sm text-slate-600">{t('auth.adminRequiredBody')}</p>
            <a href="/" className="inline-flex min-h-10 items-center rounded-lg bg-[#05224C] px-4 py-2 text-sm font-medium text-white hover:bg-[#07306b]">
              {t('auth.returnToApp')}
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-slate-50 text-slate-800">
        <header className="bg-[#05224C] text-white shadow-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
            <span className="font-bold">{t('app.name')} · Administration</span>
            <a href="/" className="text-sm text-sky-200 hover:text-white">{t('auth.returnToApp')}</a>
          </div>
        </header>
        <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
          <AdminConsole />
        </Suspense>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 font-sans text-slate-800">
      <Navigation
        onNavigate={(tab) => navigateTo(tab === 'home' ? 'overview' : 'profile')}
        onOpenEditProfile={() => setIsEditProfileModalOpen(true)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
      />

      {/* Progressive 9-Step Onboarding Modal if user hasn't completed it yet */}
      {userOverview && !userOverview.user.onboardingCompleted && (
        <Suspense fallback={null}>
          <OnboardingModal onComplete={() => refreshOverview()} />
        </Suspense>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row lg:overflow-hidden">
        <WorkspaceNavigation route={workspaceRoute} onNavigate={navigateTo} />

        {/* The selected view is the central preview pane. Visited sections stay mounted so their local UI state survives navigation. */}
        <main
          id="workspace-preview"
          aria-label="Selected workspace preview"
          className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto pb-8 lg:pb-0"
        >
          {visitedSections.has('overview') && (
            <section hidden={workspaceRoute.section !== 'overview'} aria-label="Overview preview" className="min-h-full">
              <HomeOverview
                onNavigate={(tab, familyView) => navigateTo(tab, familyView)}
                onOpenHandoverReview={(profile) => setHandoverReviewProfile(profile)}
              />
            </section>
          )}
          {visitedSections.has('profile') && (
            <section hidden={workspaceRoute.section !== 'profile'} aria-label="Profile preview" className="min-h-full">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <ProfileView
                  onNavigate={(tab) => navigateTo(tab)}
                  onOpenPrivacyDashboard={() => setIsSettingsModalOpen(true)}
                  onOpenEditProfile={() => setIsEditProfileModalOpen(true)}
                />
              </Suspense>
            </section>
          )}
          {visitedSections.has('family') && (
            <section hidden={workspaceRoute.section !== 'family'} aria-label="Family preview" className="min-h-full">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <FamilyView
                  activeSubView={workspaceRoute.familyView}
                  onSubViewChange={(view) => navigateTo('family', view)}
                  onNavigateToPlaces={() => navigateTo('place')}
                />
              </Suspense>
            </section>
          )}
          {visitedSections.has('community') && (
            <section hidden={workspaceRoute.section !== 'community'} aria-label="Community preview" className="min-h-full">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <CommunityView onNavigateToPlaces={() => navigateTo('place')} />
              </Suspense>
            </section>
          )}
          {visitedSections.has('place') && (
            <section hidden={workspaceRoute.section !== 'place'} aria-label="Place preview" className="min-h-full">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <PlaceView />
              </Suspense>
            </section>
          )}
        </main>
      </div>

      {/* Profile & Account Modals (loaded only when opened) */}
      {isEditProfileModalOpen && (
        <Suspense fallback={null}>
          <EditProfileModal
            isOpen={isEditProfileModalOpen}
            onClose={() => setIsEditProfileModalOpen(false)}
          />
        </Suspense>
      )}

      {isSettingsModalOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setIsSettingsModalOpen(false)}
            onOpenEditProfile={() => {
              setIsSettingsModalOpen(false);
              setIsEditProfileModalOpen(true);
            }}
            onOpenDeleteAccount={() => {
              setIsSettingsModalOpen(false);
              setIsDeleteModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {isDeleteModalOpen && (
        <Suspense fallback={null}>
          <DeleteAccountModal
            isOpen={isDeleteModalOpen}
            onClose={() => setIsDeleteModalOpen(false)}
          />
        </Suspense>
      )}

      {handoverReviewProfile && currentUser?.uid && (
        <Suspense fallback={null}>
          <ChildHandoverReviewModal
            isOpen={Boolean(handoverReviewProfile)}
            profile={handoverReviewProfile}
            uid={currentUser.uid}
            onClose={() => setHandoverReviewProfile(null)}
            onCompleted={async () => {
              setHandoverReviewProfile(null);
              await refreshOverview();
            }}
          />
        </Suspense>
      )}

      {/* Subdued Footer */}
      <footer className="shrink-0 border-t border-slate-200 bg-white pt-5 pb-24 lg:py-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <span className="font-bold text-[#05224C]">{t('app.name')}</span>
            <span>·</span>
            <span>{t('app.taglineFull')}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[11px] text-slate-500">
            <LanguageSelector variant="compact" />
            <span className="flex items-center space-x-1 text-slate-400">
              <Database className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('app.storageLabel')}</span>
            </span>
            <span className="flex items-center space-x-1 text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5 text-sky-600" />
              <span>{t('app.identityEngine')}</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <InvitationNotificationsProvider>
          <>
            <ConnectivityBanner />
            <MainAppContent />
          </>
        </InvitationNotificationsProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
