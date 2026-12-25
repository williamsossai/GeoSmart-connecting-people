import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './components/AuthContext.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { Navigation } from './components/Navigation.tsx';
import { HomeOverview, type HomeAddFamilyRequest } from './components/HomeOverview.tsx';
import { WorkspaceNavigation } from './components/WorkspaceNavigation.tsx';
import {
  InvitationNotificationsProvider,
  useInvitationNotifications,
} from './components/InvitationNotificationsContext.tsx';
import { ConnectivityBanner } from './components/ConnectivityBanner.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LanguageSelector } from './components/LanguageSelector.tsx';
import { ShellSearchPanel } from './components/ShellSearchPanel.tsx';
import { useTranslation } from './i18n/LanguageContext.tsx';
import {
  FamilySubView,
  getWorkspacePath,
  getWorkspaceRoute,
  isPrimaryTabSection,
  WorkspaceRoute,
  WorkspaceSection,
} from './lib/workspace-routes.ts';
import { Home, LogOut, MailCheck, RotateCw, ShieldCheck, X } from 'lucide-react';
import {
  extractHandoverCodeFromLocation,
  extractInviteCodeFromLocation,
  getPendingHandoverCode,
  getPendingInviteCode,
  setPendingHandoverCode,
  setPendingInviteCode,
} from './lib/branch-sharing.ts';
import { formatFirestoreUiError } from './lib/firebase.ts';
import {
  acceptStewardInviteFs,
  declineStewardInviteFs,
  getStewardRequestsEnabledFs,
  listMyClaimedChildProfilesFs,
  listMyCommunityMembershipsFs,
  listMyConnectionRequestsFs,
  listMyPendingStewardInvitesFs,
  validateCommunityInviteFs,
} from './lib/firestore-repo.ts';
import {
  buildCommunityConvId,
  buildDirectConvId,
  buildFamilyConvId,
  computeConversationUnreadCount,
  listMessageablePeopleFs,
  listMyLiveGroupChatTargetsFs,
  subscribeDirectAndGroupConversationsFs,
  subscribeMyConversationStatesFs,
  subscribeSingleConversationFs,
} from './lib/messaging-repo.ts';
import {
  loadUserNotificationsFs,
  type AppNotificationItem,
} from './lib/notifications-repo.ts';
import {
  initSavedTextSize,
  markNotificationsSeenNow,
  USER_PREFS_CHANGED_EVENT,
} from './lib/user-preferences.ts';
import type {
  ChildProfileRecord,
  CommunityDiscovery,
  CommunityMembershipSummary,
  ConversationRecord,
  ConversationStateRecord,
  LiveGroupChatTarget,
  OpenChatTarget,
  PlaceTarget,
  ProfileSectionKey,
  StewardInviteRecord,
} from './types.ts';
import type { RequestedOpenCommunity } from './components/CommunityView.tsx';
import type { PersonProfileTarget } from './components/PersonProfileView.tsx';
import type { ConnectFlowTarget } from './components/HowDoYouKnowView.tsx';
import type { ProfilePreviewViewer } from './components/ProfileView.tsx';
import type { StewardRequestPrefill } from './components/StewardRequestFlow.tsx';
import type { SettingsSubScreen } from './components/SettingsView.tsx';
import type { PrivacyToolScreen } from './components/PrivacyToolsView.tsx';

const DiscoverView = lazy(() =>
  import('./components/DiscoverView.tsx').then((m) => ({ default: m.DiscoverView })),
);
const ConnectionsView = lazy(() =>
  import('./components/ConnectionsView.tsx').then((m) => ({ default: m.ConnectionsView })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView.tsx').then((m) => ({ default: m.ProfileView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView.tsx').then((m) => ({ default: m.NotificationsView })),
);
const PersonProfileView = lazy(() =>
  import('./components/PersonProfileView.tsx').then((m) => ({ default: m.PersonProfileView })),
);
const HowDoYouKnowView = lazy(() =>
  import('./components/HowDoYouKnowView.tsx').then((m) => ({ default: m.HowDoYouKnowView })),
);
const ConnectionRequestsView = lazy(() =>
  import('./components/ConnectionRequestsView.tsx').then((m) => ({
    default: m.ConnectionRequestsView,
  })),
);
const MessagesView = lazy(() =>
  import('./components/MessagesView.tsx').then((m) => ({ default: m.MessagesView })),
);
const NewMessageView = lazy(() =>
  import('./components/NewMessageView.tsx').then((m) => ({ default: m.NewMessageView })),
);
const NewGroupView = lazy(() =>
  import('./components/NewGroupView.tsx').then((m) => ({ default: m.NewGroupView })),
);
const ChatView = lazy(() =>
  import('./components/ChatView.tsx').then((m) => ({ default: m.ChatView })),
);
const FamilyGroupsView = lazy(() =>
  import('./components/FamilyGroupsView.tsx').then((m) => ({ default: m.FamilyGroupsView })),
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
const PlacePage = lazy(() =>
  import('./components/PlacePage.tsx').then((m) => ({ default: m.PlacePage })),
);
const AdminConsole = lazy(() =>
  import('./components/AdminConsole.tsx').then((m) => ({ default: m.AdminConsole })),
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal.tsx').then((m) => ({ default: m.OnboardingModal })),
);
const DeleteAccountModal = lazy(() =>
  import('./components/DeleteAccountModal.tsx').then((m) => ({ default: m.DeleteAccountModal })),
);
const ChildHandoverReviewModal = lazy(() =>
  import('./components/ChildHandoverReviewModal.tsx').then((m) => ({ default: m.ChildHandoverReviewModal })),
);
const StewardRequestFlow = lazy(() =>
  import('./components/StewardRequestFlow.tsx').then((m) => ({ default: m.StewardRequestFlow })),
);

const SectionFallback: React.FC<{ label: string }> = ({ label }) => (
  <div className="max-w-5xl mx-auto px-4 py-12 flex items-center justify-center">
    <div className="inline-flex items-center gap-2.5 text-xs font-medium text-gs-muted">
      <div className="w-4 h-4 rounded-full border-2 border-gs-green border-t-transparent animate-spin" />
      <span>{label}</span>
    </div>
  </div>
);

const KNOWN_ROUTES = new Set([
  '/',
  '/profile',
  '/family',
  '/family/tree',
  '/family/wall',
  '/family/traits',
  '/family/groups',
  '/family/invitations',
  '/family/stories',
  '/family/events',
  '/community',
  '/discover',
  '/place',
  '/connections',
  '/settings',
  '/messages',
  '/notifications',
  '/admin',
]);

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
  if (!KNOWN_ROUTES.has(pathname)) {
    window.history.replaceState(null, '', `/${window.location.search || ''}`);
    pathname = '/';
  }
  return {
    isAdminRoute: pathname === '/admin',
    workspaceRoute: getWorkspaceRoute(pathname),
  };
};

const SCREEN_TITLES: Record<WorkspaceSection, string> = {
  overview: 'Home',
  family: 'Family',
  community: 'Community',
  discover: 'Discover',
  profile: 'Profile',
  place: 'Places',
  connections: 'Connections',
  settings: 'Settings',
  messages: 'Messages',
  notifications: 'Notifications',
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
  const { pendingCount, groupsPendingCount, alertsEnabled, refreshInvitationNotifications } =
    useInvitationNotifications();

  const [locationState, setLocationState] = useState(readLocation);
  const [visitedSections, setVisitedSections] = useState<Set<WorkspaceSection>>(
    () => new Set([readLocation().workspaceRoute.section]),
  );
  const [historyBackStack, setHistoryBackStack] = useState<WorkspaceRoute[]>([]);

  const { isAdminRoute, workspaceRoute } = locationState;

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [handoverReviewProfile, setHandoverReviewProfile] = useState<ChildProfileRecord | null>(null);

  // Scoped search states
  const [homeSearchQuery, setHomeSearchQuery] = useState('');
  const [familySearchQuery, setFamilySearchQuery] = useState('');
  const [communitySearchQuery, setCommunitySearchQuery] = useState('');
  const [discoverSearchQuery, setDiscoverSearchQuery] = useState('');
  const [discoverFocusNonce, setDiscoverFocusNonce] = useState(0);

  // Real steward role check (backed by Firestore stewards/{uid})
  const [managedCommunities, setManagedCommunities] = useState<CommunityMembershipSummary[]>([]);
  const [connectionsWaitingCount, setConnectionsWaitingCount] = useState(0);
  const [requestedOpenCommunity, setRequestedOpenCommunity] = useState<RequestedOpenCommunity | null>(null);
  const [requestedJoinCommunity, setRequestedJoinCommunity] = useState<{
    community: CommunityDiscovery;
    nonce: number;
  } | null>(null);
  const [closeWorkspaceSignal, setCloseWorkspaceSignal] = useState(0);
  const [isCommunityWorkspaceOpen, setIsCommunityWorkspaceOpen] = useState(false);
  const [openCommunityName, setOpenCommunityName] = useState<string | undefined>(undefined);
  const [openCommunitySubtitle, setOpenCommunitySubtitle] = useState<string | undefined>(undefined);
  const [isRelativeProfileOpen, setIsRelativeProfileOpen] = useState(false);
  const [closeRelativeProfileSignal, setCloseRelativeProfileSignal] = useState(0);
  const [openProfileTraitsNonce, setOpenProfileTraitsNonce] = useState(0);
  const [activePlaceTarget, setActivePlaceTarget] = useState<PlaceTarget | null>(null);
  const [settingsSubScreen, setSettingsSubScreen] = useState<SettingsSubScreen>('root');
  const [privacySectionKey, setPrivacySectionKey] = useState<ProfileSectionKey | 'photo' | null>(null);
  const [privacyToolScreen, setPrivacyToolScreen] = useState<PrivacyToolScreen | null>(null);
  const [profilePreviewMode, setProfilePreviewMode] = useState<ProfilePreviewViewer>('owner');
  const [activePersonTarget, setActivePersonTarget] = useState<PersonProfileTarget | null>(null);
  const [connectionsRequestsOpen, setConnectionsRequestsOpen] = useState(false);
  const [connectFlowState, setConnectFlowState] = useState<{
    mode: 'connect' | 'edit_label';
    target: ConnectFlowTarget;
  } | null>(null);
  const [connectionsRefreshNonce, setConnectionsRefreshNonce] = useState(0);
  const [sessionRequestedUids, setSessionRequestedUids] = useState<string[]>([]);
  const [discoverPeopleChipNonce, setDiscoverPeopleChipNonce] = useState(0);
  const [openFamilySuggestionsNonce, setOpenFamilySuggestionsNonce] = useState(0);
  const [requestedWallAction, setRequestedWallAction] = useState<{
    type: 'stories' | 'events';
    promptId?: string;
    returnTo?: 'home';
    nonce: number;
  } | null>(null);
  const [requestedAddFamilyMember, setRequestedAddFamilyMember] = useState<
    (HomeAddFamilyRequest & { nonce: number }) | null
  >(null);

  // Unified Notifications state (real Firestore sources, newest first)
  const [notificationItems, setNotificationItems] = useState<AppNotificationItem[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState(0);
  const [hasNotificationAdminRole, setHasNotificationAdminRole] = useState(false);

  // Steward governance switch (OFF by default for pilot), requests & invites
  const [stewardRequestsEnabled, setStewardRequestsEnabled] = useState(false);
  const [pendingStewardInvites, setPendingStewardInvites] = useState<StewardInviteRecord[]>([]);
  const [stewardRequestModal, setStewardRequestModal] = useState<StewardRequestPrefill | null>(null);
  const [activeStewardInviteModal, setActiveStewardInviteModal] = useState<StewardInviteRecord | null>(null);
  const [stewardInviteActionBusy, setStewardInviteActionBusy] = useState(false);
  const [stewardInviteActionError, setStewardInviteActionError] = useState<string | null>(null);
  const [adminLaunchState, setAdminLaunchState] = useState<{
    tab?: 'stewards';
    requestId?: string | null;
  } | null>(null);
  const [adminRefreshNonce, setAdminRefreshNonce] = useState(0);
  const [adminRefreshing, setAdminRefreshing] = useState(false);
  const [adminSigningOut, setAdminSigningOut] = useState(false);

  // Apply saved device text size preference on mount
  useEffect(() => {
    initSavedTextSize();
  }, []);

  // Private & group messaging state (real-time Firestore subscriptions)
  const [messagesSubView, setMessagesSubView] = useState<
    'list' | 'new_message' | 'new_group' | 'chat' | 'family_groups'
  >('list');
  const [focusedFamilyGroupId, setFocusedFamilyGroupId] = useState<string | null>(null);
  const [liveGroupTargetsRefreshNonce, setLiveGroupTargetsRefreshNonce] = useState(0);
  const [newGroupStep, setNewGroupStep] = useState<'pick' | 'name'>('pick');
  const [activeChatTarget, setActiveChatTarget] = useState<OpenChatTarget | null>(null);
  const [directAndGroupConvs, setDirectAndGroupConvs] = useState<ConversationRecord[]>([]);
  const [liveGroupConvsMap, setLiveGroupConvsMap] = useState<Record<string, ConversationRecord>>({});
  const [liveGroupTargets, setLiveGroupTargets] = useState<LiveGroupChatTarget[]>([]);
  const [conversationStates, setConversationStates] = useState<Record<string, ConversationStateRecord>>({});
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [avatarByUid, setAvatarByUid] = useState<Record<string, string>>({});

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

  const wasSignedOutRef = useRef(false);
  const lastAuthUidRef = useRef<string | null>(null);
  const pendingAdminLandingUidRef = useRef<string | null>(null);

  const resetWorkspaceToHome = useCallback(() => {
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', `/${window.location.search || ''}`);
    }
    setLocationState({
      isAdminRoute: false,
      workspaceRoute: { section: 'overview', familyView: 'overview' },
    });
    setVisitedSections(new Set<WorkspaceSection>(['overview']));
    setHistoryBackStack([]);
    setIsProfileMenuOpen(false);
    setIsDeleteModalOpen(false);
    setHandoverReviewProfile(null);
    setHomeSearchQuery('');
    setFamilySearchQuery('');
    setCommunitySearchQuery('');
    setDiscoverSearchQuery('');
    setRequestedOpenCommunity(null);
    setRequestedJoinCommunity(null);
    setIsCommunityWorkspaceOpen(false);
    setOpenCommunityName(undefined);
    setOpenCommunitySubtitle(undefined);
    setIsRelativeProfileOpen(false);
    setActivePlaceTarget(null);
    setSettingsSubScreen('root');
    setPrivacySectionKey(null);
    setPrivacyToolScreen(null);
    setProfilePreviewMode('owner');
    setActivePersonTarget(null);
    setConnectionsRequestsOpen(false);
    setConnectFlowState(null);
    setSessionRequestedUids([]);
    setRequestedWallAction(null);
    setRequestedAddFamilyMember(null);
    setStewardRequestModal(null);
    setActiveStewardInviteModal(null);
    setStewardInviteActionError(null);
    setAdminLaunchState(null);
    setMessagesSubView('list');
    setFocusedFamilyGroupId(null);
    setNewGroupStep('pick');
    setActiveChatTarget(null);
  }, []);

  // Ensure every fresh sign-in resets stale pre-sign-out state,
  // while keeping signed-in page reloads and explicit invite deep links intact.
  useEffect(() => {
    if (loading) return;
    if (!currentUser?.uid) {
      wasSignedOutRef.current = true;
      lastAuthUidRef.current = null;
      pendingAdminLandingUidRef.current = null;
      resetWorkspaceToHome();
      return;
    }
    const uid = currentUser.uid;
    const isFreshSignIn =
      wasSignedOutRef.current ||
      (lastAuthUidRef.current !== null && lastAuthUidRef.current !== uid);
    wasSignedOutRef.current = false;
    lastAuthUidRef.current = uid;
    if (isFreshSignIn) {
      resetWorkspaceToHome();
      pendingAdminLandingUidRef.current = uid;
    }
  }, [loading, currentUser?.uid, resetWorkspaceToHome]);

  // Land platform administrators on the Admin console right after sign-in,
  // unless they are opening an invite deep link or finishing first-time onboarding.
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) return;
    if (pendingAdminLandingUidRef.current !== currentUser.uid) return;
    if (!userOverview) return;

    pendingAdminLandingUidRef.current = null;

    if (
      !userOverview.isPlatformAdmin ||
      !userOverview.user.onboardingCompleted ||
      userOverview.user.status === 'suspended'
    ) {
      return;
    }

    const hasInviteDeepLink =
      Boolean(getPendingInviteCode()) ||
      Boolean(getPendingHandoverCode()) ||
      new URLSearchParams(window.location.search).has('communityInvite');
    if (hasInviteDeepLink) return;

    setAdminLaunchState(null);
    if (window.location.pathname !== '/admin') {
      window.history.replaceState(null, '', '/admin');
    }
    setLocationState({
      isAdminRoute: true,
      workspaceRoute: { section: 'overview', familyView: 'overview' },
    });
  }, [
    loading,
    currentUser?.uid,
    emailVerificationRequired,
    userOverview,
  ]);

  // Redirect legacy /family/stories, /family/events, and /family/groups URLs to their redesigned homes
  useEffect(() => {
    if (locationState.isAdminRoute) return;
    if (locationState.workspaceRoute.section !== 'family') return;
    const fv = locationState.workspaceRoute.familyView;
    if (fv === 'stories' || fv === 'events') {
      setRequestedWallAction({ type: fv, nonce: Date.now() });
      const targetPath = getWorkspacePath('family', 'wall');
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', `${targetPath}${window.location.search || ''}`);
      }
      setLocationState({
        isAdminRoute: false,
        workspaceRoute: { section: 'family', familyView: 'wall' },
      });
      setVisitedSections((visited) => new Set(visited).add('family'));
    } else if (fv === 'groups') {
      setFocusedFamilyGroupId(null);
      setActiveChatTarget(null);
      setMessagesSubView('family_groups');
      const targetPath = getWorkspacePath('messages');
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', `${targetPath}${window.location.search || ''}`);
      }
      setLocationState({
        isAdminRoute: false,
        workspaceRoute: { section: 'messages', familyView: 'overview' },
      });
      setVisitedSections((visited) => new Set(visited).add('messages'));
    }
  }, [
    locationState.isAdminRoute,
    locationState.workspaceRoute.section,
    locationState.workspaceRoute.familyView,
  ]);

  const navigateTo = useCallback(
    (section: WorkspaceSection, familyView: FamilySubView = 'overview') => {
      setConnectFlowState(null);
      setActivePersonTarget(null);
      if (section !== 'place') {
        setActivePlaceTarget(null);
      }
      if (section !== 'settings') {
        setSettingsSubScreen('root');
        setPrivacySectionKey(null);
        setPrivacyToolScreen(null);
      }
      if (section !== 'connections') {
        setConnectionsRequestsOpen(false);
      }
      if (section !== 'profile') {
        setProfilePreviewMode('owner');
      }
      if (section !== 'messages') {
        setMessagesSubView('list');
        setFocusedFamilyGroupId(null);
        setNewGroupStep('pick');
        setActiveChatTarget(null);
      }
      const next: WorkspaceRoute = {
        section,
        familyView: section === 'family' ? familyView : 'overview',
      };
      const path = getWorkspacePath(section, next.familyView);
      if (!locationState.isAdminRoute && path !== getWorkspacePath(locationState.workspaceRoute.section, locationState.workspaceRoute.familyView)) {
        setHistoryBackStack((prev) => [...prev.slice(-15), locationState.workspaceRoute]);
      }
      if (window.location.pathname !== path) window.history.pushState(null, '', path);
      setLocationState({ isAdminRoute: false, workspaceRoute: next });
      setVisitedSections((visited) => new Set(visited).add(section));
    },
    [locationState.isAdminRoute, locationState.workspaceRoute],
  );

  const openPlacePage = useCallback(
    (target: PlaceTarget) => {
      setActivePlaceTarget(target);
      navigateTo('place');
    },
    [navigateTo],
  );

  const openMyPlaces = useCallback(() => {
    setActivePlaceTarget(null);
    navigateTo('place');
  }, [navigateTo]);

  const openPrivacyOverview = useCallback(() => {
    navigateTo('settings');
    setPrivacySectionKey(null);
    setPrivacyToolScreen(null);
    setSettingsSubScreen('privacy');
  }, [navigateTo]);

  const openPrivacySection = useCallback(
    (sectionKey: ProfileSectionKey) => {
      navigateTo('settings');
      setPrivacyToolScreen(null);
      setPrivacySectionKey(sectionKey);
      setSettingsSubScreen('privacy');
    },
    [navigateTo],
  );

  const openNotificationSettings = useCallback(() => {
    navigateTo('settings');
    setPrivacySectionKey(null);
    setPrivacyToolScreen(null);
    setSettingsSubScreen('notifications');
  }, [navigateTo]);

  const openPersonProfile = useCallback((target: PersonProfileTarget) => {
    setConnectFlowState(null);
    setActivePersonTarget(target);
  }, []);

  const openDiscoverPeople = useCallback(() => {
    setDiscoverPeopleChipNonce((n) => n + 1);
    navigateTo('discover');
  }, [navigateTo]);

  const openConnectionRequests = useCallback(() => {
    navigateTo('connections');
    setConnectionsRequestsOpen(true);
  }, [navigateTo]);

  const openMessages = useCallback(
    (target?: OpenChatTarget) => {
      navigateTo('messages');
      setFocusedFamilyGroupId(null);
      if (target) {
        setActiveChatTarget(target);
        setMessagesSubView('chat');
      } else {
        setActiveChatTarget(null);
        setMessagesSubView('list');
        setNewGroupStep('pick');
      }
    },
    [navigateTo],
  );

  const refreshWaitingConnectionsCount = useCallback(() => {
    if (!currentUser?.uid) return;
    listMyConnectionRequestsFs(currentUser.uid)
      .then((res) =>
        setConnectionsWaitingCount(
          res.incoming.filter((r) => r.status === 'pending').length,
        ),
      )
      .catch(() => undefined);
  }, [currentUser?.uid]);

  const navigateToAdmin = useCallback(() => {
    setConnectFlowState(null);
    setActivePersonTarget(null);
    if (!locationState.isAdminRoute) {
      setHistoryBackStack((prev) => [...prev.slice(-15), locationState.workspaceRoute]);
    }
    if (window.location.pathname !== '/admin') {
      window.history.pushState(null, '', '/admin');
    }
    setLocationState((prev) => ({ ...prev, isAdminRoute: true }));
  }, [locationState.isAdminRoute, locationState.workspaceRoute]);

  const handleBack = useCallback(() => {
    if (connectFlowState) {
      setConnectFlowState(null);
      return;
    }
    if (activePersonTarget) {
      setActivePersonTarget(null);
      return;
    }
    if (workspaceRoute.section === 'messages' && !isAdminRoute) {
      if (messagesSubView === 'chat') {
        setActiveChatTarget(null);
        setMessagesSubView('list');
        return;
      }
      if (messagesSubView === 'family_groups') {
        setFocusedFamilyGroupId(null);
        setMessagesSubView('list');
        return;
      }
      if (messagesSubView === 'new_group') {
        if (newGroupStep === 'name') {
          setNewGroupStep('pick');
        } else {
          setMessagesSubView('new_message');
        }
        return;
      }
      if (messagesSubView === 'new_message') {
        setMessagesSubView('list');
        return;
      }
    }
    if (workspaceRoute.section === 'connections' && connectionsRequestsOpen && !isAdminRoute) {
      setConnectionsRequestsOpen(false);
      return;
    }
    if (workspaceRoute.section === 'settings' && settingsSubScreen !== 'root' && !isAdminRoute) {
      if (settingsSubScreen === 'privacy' && privacyToolScreen) {
        if (privacyToolScreen === 'hub') {
          setPrivacyToolScreen(null);
        } else {
          setPrivacyToolScreen('hub');
        }
      } else if (settingsSubScreen === 'privacy' && privacySectionKey) {
        setPrivacySectionKey(null);
      } else {
        setSettingsSubScreen('root');
      }
      return;
    }
    if (isRelativeProfileOpen && workspaceRoute.section === 'family' && !isAdminRoute) {
      setCloseRelativeProfileSignal((n) => n + 1);
      return;
    }
    if (isCommunityWorkspaceOpen && workspaceRoute.section === 'community' && !isAdminRoute) {
      setCloseWorkspaceSignal((n) => n + 1);
      return;
    }
    const previous = historyBackStack[historyBackStack.length - 1];
    if (previous) {
      setHistoryBackStack((prev) => prev.slice(0, -1));
      const path = getWorkspacePath(previous.section, previous.familyView);
      if (window.location.pathname !== path) window.history.pushState(null, '', path);
      setLocationState({ isAdminRoute: false, workspaceRoute: previous });
      setVisitedSections((visited) => new Set(visited).add(previous.section));
      return;
    }
    navigateTo('overview');
  }, [
    activePersonTarget,
    connectFlowState,
    connectionsRequestsOpen,
    historyBackStack,
    isAdminRoute,
    isCommunityWorkspaceOpen,
    isRelativeProfileOpen,
    messagesSubView,
    navigateTo,
    newGroupStep,
    privacySectionKey,
    privacyToolScreen,
    settingsSubScreen,
    workspaceRoute.section,
  ]);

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
  }, [loading, currentUser, emailVerificationRequired, isAdminRoute, workspaceRoute.section, workspaceRoute.familyView, navigateTo]);

  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired || isAdminRoute) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      listMyClaimedChildProfilesFs(currentUser.uid)
        .then((profiles) => {
          if (cancelled) return;
          const pendingReview = profiles.find((p) => !p.reviewCompletedAt);
          if (pendingReview) {
            setHandoverReviewProfile((prev) => prev || pendingReview);
          }
        })
        .catch(() => {});
    }, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading, currentUser?.uid, emailVerificationRequired, isAdminRoute]);

  // Handle ?communityInvite=<communityId>:<inviteId> deep link after sign-in
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired || isAdminRoute) return;
    const params = new URLSearchParams(window.location.search);
    const rawInvite = params.get('communityInvite');
    if (!rawInvite || !rawInvite.includes(':')) return;
    const [cid, invId] = rawInvite.split(':');
    if (!cid || !invId) return;

    let cancelled = false;
    validateCommunityInviteFs(cid, invId)
      .then((res) => {
        if (cancelled || !res) return;
        params.delete('communityInvite');
        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
        window.history.replaceState(null, '', nextUrl);
        navigateTo('community');
        setRequestedOpenCommunity({
          communityId: cid,
          tab: 'about',
          inviteId: invId,
          openJoin: true,
          nonce: Date.now(),
        });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [loading, currentUser?.uid, emailVerificationRequired, isAdminRoute, navigateTo]);

  // Load real community memberships to check active governance steward role
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setManagedCommunities([]);
      return;
    }
    let cancelled = false;
    const loadManaged = () => {
      listMyCommunityMembershipsFs(currentUser.uid)
        .then((items) => {
          if (cancelled) return;
          setManagedCommunities(
            items.filter((m) => m.isSteward && m.stewardRole !== 'field_agent'),
          );
        })
        .catch(() => {
          if (!cancelled) setManagedCommunities([]);
        });
    };
    const timer = window.setTimeout(loadManaged, 600);
    const onChanged = () => loadManaged();
    window.addEventListener('geosmart:community-privacy-changed', onChanged);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('geosmart:community-privacy-changed', onChanged);
    };
  }, [loading, currentUser?.uid, emailVerificationRequired, userOverview?.stats.communitiesCount]);

  // Load initial pending incoming connection requests count
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setConnectionsWaitingCount(0);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      listMyConnectionRequestsFs(currentUser.uid)
        .then((requests) => {
          if (cancelled) return;
          setConnectionsWaitingCount(
            requests.incoming.filter((r) => r.status === 'pending').length,
          );
        })
        .catch(() => {
          if (!cancelled) setConnectionsWaitingCount(0);
        });
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading, currentUser?.uid, emailVerificationRequired]);

  // Real-time messaging listeners (1-to-1, custom groups, and private read/mute states)
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setDirectAndGroupConvs([]);
      setConversationStates({});
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    const unsubConvs = subscribeDirectAndGroupConversationsFs(
      currentUser.uid,
      (items) => {
        setDirectAndGroupConvs(items);
        setMessagesLoading(false);
      },
      () => setMessagesLoading(false),
    );
    const unsubStates = subscribeMyConversationStatesFs(
      currentUser.uid,
      (states) => setConversationStates(states),
    );
    return () => {
      unsubConvs();
      unsubStates();
    };
  }, [loading, currentUser?.uid, emailVerificationRequired]);

  // Load confirmed communities & family groups for live group chats in Messages
  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setLiveGroupTargets([]);
      setLiveGroupConvsMap({});
      return;
    }
    let cancelled = false;
    const loadTargets = () => {
      listMyLiveGroupChatTargetsFs(currentUser.uid)
        .then((targets) => {
          if (!cancelled) setLiveGroupTargets(targets);
        })
        .catch(() => {
          if (!cancelled) setLiveGroupTargets([]);
        });
    };
    const timer = window.setTimeout(
      loadTargets,
      workspaceRoute.section === 'messages' ? 0 : 800,
    );
    window.addEventListener('geosmart:community-privacy-changed', loadTargets);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('geosmart:community-privacy-changed', loadTargets);
    };
  }, [
    loading,
    currentUser?.uid,
    emailVerificationRequired,
    userOverview?.stats.communitiesCount,
    liveGroupTargetsRefreshNonce,
  ]);

  // Subscribe in real time to live community & family group conversation docs
  useEffect(() => {
    if (!currentUser?.uid || emailVerificationRequired || liveGroupTargets.length === 0) {
      setLiveGroupConvsMap({});
      return;
    }
    const unsubs = liveGroupTargets.map((target) =>
      subscribeSingleConversationFs(target.convId, (conv) => {
        setLiveGroupConvsMap((prev) => {
          if (!conv) {
            if (!(target.convId in prev)) return prev;
            const next = { ...prev };
            delete next[target.convId];
            return next;
          }
          return { ...prev, [target.convId]: conv };
        });
      }),
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [currentUser?.uid, emailVerificationRequired, liveGroupTargets]);

  // Load avatars for known connections & family members when viewing Messages
  useEffect(() => {
    if (
      !currentUser?.uid ||
      emailVerificationRequired ||
      workspaceRoute.section !== 'messages'
    ) {
      return;
    }
    let cancelled = false;
    listMessageablePeopleFs(currentUser.uid)
      .then(({ connections, family }) => {
        if (cancelled) return;
        const map: Record<string, string> = {};
        for (const p of [...connections, ...family]) {
          if (p.uid && p.avatarUrl) map[p.uid] = p.avatarUrl;
        }
        setAvatarByUid(map);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, emailVerificationRequired, workspaceRoute.section, connectionsRefreshNonce]);

  const allConversations = useMemo<ConversationRecord[]>(() => {
    const byId = new Map<string, ConversationRecord>();
    for (const c of directAndGroupConvs) byId.set(c.id, c);
    for (const c of Object.values(liveGroupConvsMap) as ConversationRecord[]) byId.set(c.id, c);
    return Array.from(byId.values()).sort((a, b) => b.lastMessageMs - a.lastMessageMs);
  }, [directAndGroupConvs, liveGroupConvsMap]);

  const messagesUnreadCount = useMemo(() => {
    const myUid = currentUser?.uid || '';
    if (!myUid) return 0;
    let total = 0;
    for (const conv of allConversations) {
      total += computeConversationUnreadCount(conv, conversationStates[conv.id], myUid);
    }
    return total;
  }, [allConversations, conversationStates, currentUser?.uid]);

  const handleSearchEverywhere = useCallback(
    (words: string) => {
      setDiscoverSearchQuery(words);
      setDiscoverFocusNonce((n) => n + 1);
      navigateTo('discover');
    },
    [navigateTo],
  );

  const handleWorkspaceOpenChange = useCallback(
    (isOpen: boolean, communityName?: string, subtitle?: string) => {
      setIsCommunityWorkspaceOpen(isOpen);
      setOpenCommunityName(communityName);
      setOpenCommunitySubtitle(isOpen ? subtitle : undefined);
    },
    [],
  );

  const activeSearchQuery = useMemo(() => {
    if (workspaceRoute.section === 'overview') return homeSearchQuery;
    if (workspaceRoute.section === 'family') return familySearchQuery;
    if (workspaceRoute.section === 'community') return communitySearchQuery;
    return '';
  }, [workspaceRoute.section, homeSearchQuery, familySearchQuery, communitySearchQuery]);

  const handleSearchChange = useCallback(
    (query: string) => {
      if (workspaceRoute.section === 'overview') setHomeSearchQuery(query);
      else if (workspaceRoute.section === 'family') setFamilySearchQuery(query);
      else if (workspaceRoute.section === 'community') setCommunitySearchQuery(query);
    },
    [workspaceRoute.section],
  );

  const handleSearchSubmit = useCallback(() => {
    if (workspaceRoute.section === 'overview' && homeSearchQuery.trim()) {
      handleSearchEverywhere(homeSearchQuery.trim());
    }
  }, [workspaceRoute.section, homeSearchQuery, handleSearchEverywhere]);

  const isPlatformAdmin = Boolean(userOverview?.isPlatformAdmin);

  const refreshNotifications = useCallback(async () => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setNotificationItems([]);
      setNotificationsUnreadCount(0);
      setHasNotificationAdminRole(false);
      setNotificationsError(null);
      return;
    }
    setNotificationsLoading(true);
    setNotificationsError(null);
    try {
      const result = await loadUserNotificationsFs({
        uid: currentUser.uid,
        userEmail: currentUser.email,
        isPlatformAdmin,
        familyInvitationsEnabled: alertsEnabled,
      });
      setNotificationItems(result.items);
      setNotificationsUnreadCount(result.unreadCount);
      setHasNotificationAdminRole(result.hasAdminRole);
    } catch {
      setNotificationsError("We couldn't load your notifications. Check your connection and try again.");
    } finally {
      setNotificationsLoading(false);
    }
  }, [
    loading,
    currentUser?.uid,
    currentUser?.email,
    emailVerificationRequired,
    isPlatformAdmin,
    alertsEnabled,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshNotifications();
    }, 550);
    return () => window.clearTimeout(timer);
  }, [
    refreshNotifications,
    connectionsRefreshNonce,
    pendingCount,
    groupsPendingCount,
    managedCommunities.length,
  ]);

  useEffect(() => {
    if (loading || !currentUser?.uid || emailVerificationRequired) return;
    const onRefreshNeeded = () => {
      void refreshNotifications();
    };
    window.addEventListener(USER_PREFS_CHANGED_EVENT, onRefreshNeeded);
    window.addEventListener('geosmart:community-privacy-changed', onRefreshNeeded);
    window.addEventListener('focus', onRefreshNeeded);
    return () => {
      window.removeEventListener(USER_PREFS_CHANGED_EVENT, onRefreshNeeded);
      window.removeEventListener('geosmart:community-privacy-changed', onRefreshNeeded);
      window.removeEventListener('focus', onRefreshNeeded);
    };
  }, [loading, currentUser?.uid, emailVerificationRequired, refreshNotifications]);

  useEffect(() => {
    if (workspaceRoute.section === 'notifications' && currentUser?.uid && !emailVerificationRequired) {
      void refreshNotifications();
    }
  }, [workspaceRoute.section, currentUser?.uid, emailVerificationRequired, refreshNotifications]);

  const handleMarkAnnouncementsRead = useCallback(() => {
    if (!currentUser?.uid) return;
    markNotificationsSeenNow(currentUser.uid);
    setNotificationItems((prev) =>
      prev.map((item) =>
        item.kind === 'community_announcement' ? { ...item, isUnread: false } : item,
      ),
    );
    setNotificationsUnreadCount((prev) => {
      const unreadAnnouncements = notificationItems.filter(
        (item) => item.kind === 'community_announcement' && item.isUnread,
      ).length;
      return Math.max(0, prev - unreadAnnouncements);
    });
  }, [currentUser?.uid, notificationItems]);

  const refreshStewardFeatureAndInvites = useCallback(async () => {
    if (loading || !currentUser?.uid || emailVerificationRequired) {
      setStewardRequestsEnabled(false);
      setPendingStewardInvites([]);
      return;
    }
    try {
      const [enabled, invites] = await Promise.all([
        getStewardRequestsEnabledFs(),
        listMyPendingStewardInvitesFs(currentUser.email || ''),
      ]);
      setStewardRequestsEnabled(enabled === true);
      setPendingStewardInvites(invites);
    } catch {
      // Preserve safe pilot default (false) on error
    }
  }, [loading, currentUser?.uid, currentUser?.email, emailVerificationRequired]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshStewardFeatureAndInvites();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [refreshStewardFeatureAndInvites, locationState.isAdminRoute]);

  useEffect(() => {
    const onFocus = () => {
      void refreshStewardFeatureAndInvites();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshStewardFeatureAndInvites]);

  const openStewardRequest = useCallback(
    (prefill: StewardRequestPrefill) => {
      if (!stewardRequestsEnabled && !prefill.existingRequestId) return;
      setStewardRequestModal(prefill);
    },
    [stewardRequestsEnabled],
  );

  const handleRespondToStewardInviteModal = useCallback(
    async (accept: boolean) => {
      if (!currentUser?.uid || !activeStewardInviteModal) return;
      setStewardInviteActionBusy(true);
      setStewardInviteActionError(null);
      try {
        const displayName =
          userOverview?.person?.firstName
            ? `${userOverview.person.firstName} ${userOverview.person.lastName || ''}`.trim()
            : userOverview?.user.displayName || currentUser.displayName || 'Member';
        if (accept) {
          const res = await acceptStewardInviteFs(
            currentUser.uid,
            displayName,
            activeStewardInviteModal.id,
          );
          setActiveStewardInviteModal(null);
          await Promise.all([
            refreshStewardFeatureAndInvites(),
            refreshNotifications(),
            refreshOverview(),
          ]);
          navigateTo('community');
          setRequestedOpenCommunity({
            communityId: res.communityId,
            tab: 'about',
            nonce: Date.now(),
          });
        } else {
          await declineStewardInviteFs(activeStewardInviteModal.id);
          setActiveStewardInviteModal(null);
          await Promise.all([refreshStewardFeatureAndInvites(), refreshNotifications()]);
        }
      } catch (err) {
        setStewardInviteActionError(
          formatFirestoreUiError(err, 'Could not update your steward invitation right now.'),
        );
      } finally {
        setStewardInviteActionBusy(false);
      }
    },
    [
      currentUser?.uid,
      currentUser?.displayName,
      activeStewardInviteModal,
      userOverview?.person?.firstName,
      userOverview?.person?.lastName,
      userOverview?.user.displayName,
      refreshStewardFeatureAndInvites,
      refreshNotifications,
      refreshOverview,
      navigateTo,
    ],
  );

  const handleSelectNotificationItem = useCallback(
    (item: AppNotificationItem) => {
      if (item.kind === 'steward_invite') {
        const match = pendingStewardInvites.find(
          (inv) =>
            (item.stewardInviteId && inv.id === item.stewardInviteId) ||
            (item.communityId && inv.communityId === item.communityId),
        );
        if (match) {
          setStewardInviteActionError(null);
          setActiveStewardInviteModal(match);
          return;
        }
        if (item.communityId) {
          void refreshStewardFeatureAndInvites();
          navigateTo('community');
          setRequestedOpenCommunity({
            communityId: item.communityId,
            tab: 'about',
            nonce: Date.now(),
          });
        }
        return;
      }
      if (item.kind === 'steward_request_update') {
        setStewardRequestModal({
          existingRequestId: item.stewardRequestId,
          communityId: item.communityId,
          communityName: item.communityName,
        });
        return;
      }
      if (item.kind === 'admin_steward_request') {
        setAdminLaunchState({
          tab: 'stewards',
          requestId: item.stewardRequestId || null,
        });
        navigateToAdmin();
        return;
      }
      if (item.kind === 'connection_request') {
        openConnectionRequests();
        return;
      }
      if (item.kind === 'suggested_edit') {
        setOpenFamilySuggestionsNonce((n) => n + 1);
        navigateTo('family', 'overview');
        return;
      }
      if (item.kind === 'family_invitation') {
        navigateTo('family', 'invitations');
        return;
      }
      if (item.kind === 'family_group_invitation') {
        navigateTo('messages');
        setFocusedFamilyGroupId(null);
        setActiveChatTarget(null);
        setMessagesSubView('family_groups');
        return;
      }
      if (item.kind === 'community_announcement' && item.communityId) {
        if (currentUser?.uid) {
          markNotificationsSeenNow(currentUser.uid);
        }
        navigateTo('community');
        setRequestedOpenCommunity({
          communityId: item.communityId,
          tab: 'updates',
          nonce: Date.now(),
        });
        return;
      }
      if (item.kind === 'admin_join_request' && item.communityId) {
        navigateTo('community');
        setRequestedOpenCommunity({
          communityId: item.communityId,
          tab: 'steward_tools',
          managementSection: 'requests',
          nonce: Date.now(),
        });
        return;
      }
      if (item.kind === 'admin_resource_approval' && item.communityId) {
        navigateTo('community');
        setRequestedOpenCommunity({
          communityId: item.communityId,
          tab: 'steward_tools',
          managementSection: 'resources',
          nonce: Date.now(),
        });
        return;
      }
      if (item.kind === 'admin_place_fact_approval' && item.placeTarget) {
        openPlacePage(item.placeTarget);
      }
    },
    [
      currentUser?.uid,
      navigateTo,
      navigateToAdmin,
      openConnectionRequests,
      openPlacePage,
      pendingStewardInvites,
      refreshStewardFeatureAndInvites,
    ],
  );

  const notificationsCount = notificationsUnreadCount;

  if (loading) {
    return (
      <div className="min-h-screen bg-gs-bg flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-gs-green text-white font-bold flex items-center justify-center animate-pulse text-lg shadow-md">
          GS
        </div>
        <p className="text-sm font-medium text-gs-muted">{t('app.connecting')}</p>
      </div>
    );
  }

  if (!currentUser) {
    return <AuthModal />;
  }

  if (emailVerificationRequired) {
    return (
      <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-4 shadow-md">
          <div className="w-12 h-12 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto">
            <MailCheck className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-gs-text">{t('auth.verifyEmailTitle')}</h2>
          <p className="text-sm text-gs-muted leading-relaxed">
            {t('auth.verifyEmailBody', { email: currentUser.email || '' })}
          </p>
          {getPendingInviteCode() && (
            <p className="text-xs rounded-lg bg-gs-green-tint border border-gs-border text-gs-text px-3 py-2 text-left">
              {t('auth.verifyEmailInviteNote')}
            </p>
          )}
          {verificationNotice && (
            <p className="text-xs rounded-lg bg-gs-green-tint border border-gs-border text-gs-text px-3 py-2">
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
                  console.error('Could not check email verification:', err);
                  setVerificationNotice(
                    "We couldn't check your email right now. Check your connection and try again.",
                  );
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="min-h-11 rounded-[22px] bg-gs-green px-4 py-2.5 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60"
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
                  console.error('Could not resend verification email:', err);
                  setVerificationNotice(
                    "We couldn't send another email right now. Wait a moment and try again.",
                  );
                } finally {
                  setVerificationBusy(false);
                }
              }}
              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 py-2 text-sm font-semibold text-gs-text hover:bg-gs-field disabled:opacity-60"
            >
              {t('auth.verifyEmailResend')}
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={() => void signOut()}
              className="text-xs font-medium text-gs-muted hover:text-gs-text pt-1"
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
      <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-3 shadow-md">
          <h2 className="text-xl font-bold text-gs-text">{t('auth.loadErrorTitle')}</h2>
          <p className="text-sm text-gs-muted">{serviceError}</p>
          <button
            type="button"
            onClick={() => void refreshOverview()}
            className="mt-3 min-h-11 rounded-[22px] bg-gs-green px-5 py-2 text-sm font-bold text-white hover:opacity-95"
          >
            {t('common.tryAgain')}
          </button>
        </div>
      </div>
    );
  }

  if (userOverview?.user.status === 'suspended') {
    return (
      <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-4 shadow-md">
          <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
            ✕
          </div>
          <h2 className="text-xl font-bold text-gs-text">{t('auth.suspendedTitle')}</h2>
          <p className="text-sm text-gs-muted">{t('auth.suspendedBody')}</p>
        </div>
      </div>
    );
  }

  // The admin console is served only from /admin and protected by both UI role check and Firestore rules.
  if (isAdminRoute) {
    if (!isPlatformAdmin) {
      return (
        <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-4 shadow-md">
            <h1 className="text-xl font-bold text-gs-text">{t('auth.adminRequiredTitle')}</h1>
            <p className="text-sm text-gs-muted">{t('auth.adminRequiredBody')}</p>
            <button
              type="button"
              onClick={() => navigateTo('overview')}
              className="inline-flex min-h-11 items-center rounded-[22px] bg-gs-green px-5 py-2 text-sm font-bold text-white"
            >
              {t('auth.returnToApp')}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="h-dvh flex flex-col bg-gs-bg text-gs-text overflow-hidden">
        <header className="h-16 shrink-0 border-b border-gs-border bg-gs-bg px-3 sm:px-6 flex items-center gap-1.5 sm:gap-2">
          <h1 className="text-[20px] font-bold text-gs-text truncate flex-1 min-w-0">
            {t('admin.shellTitle')}
          </h1>
          <button
            type="button"
            onClick={() => navigateTo('overview')}
            aria-label={t('admin.openAppAria')}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 text-[13px] font-semibold text-gs-text whitespace-nowrap hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green transition"
          >
            <Home className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
            <span>{t('admin.openApp')}</span>
          </button>
          {userOverview?.isPlatformAdmin && (
            <button
              type="button"
              onClick={() => setAdminRefreshNonce((n) => n + 1)}
              disabled={adminRefreshing}
              aria-label={t('admin.refreshCurrentAreaAria')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-text hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 transition"
            >
              <RotateCw
                className={`h-5 w-5 ${adminRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}
          <button
            type="button"
            disabled={adminSigningOut}
            onClick={async () => {
              if (adminSigningOut) return;
              setAdminSigningOut(true);
              try {
                await signOut();
              } finally {
                setAdminSigningOut(false);
              }
            }}
            aria-label={t('admin.signOut')}
            title={t('admin.signOut')}
            className="inline-flex h-11 w-11 sm:w-auto sm:px-3.5 shrink-0 items-center justify-center sm:gap-1.5 rounded-full sm:border sm:border-gs-border sm:bg-gs-surface text-[13px] font-semibold text-gs-muted whitespace-nowrap hover:bg-gs-error-bg hover:text-gs-error-fg hover:border-gs-error-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 transition"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t('admin.signOut')}</span>
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
            <AdminConsole
              initialTab={adminLaunchState?.tab}
              initialStewardRequestId={adminLaunchState?.requestId || null}
              refreshNonce={adminRefreshNonce}
              onRefreshingChange={setAdminRefreshing}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  const isViewingConnectFlow = Boolean(connectFlowState);
  const isViewingPersonProfile = !isViewingConnectFlow && Boolean(activePersonTarget);
  const isOverlayActive = isViewingConnectFlow || isViewingPersonProfile;
  const isViewingSettings = workspaceRoute.section === 'settings' && !isOverlayActive;
  const isViewingNotifications = workspaceRoute.section === 'notifications' && !isOverlayActive;
  const isViewingOwnProfile = workspaceRoute.section === 'profile' && !isOverlayActive;
  const isViewingConnections = workspaceRoute.section === 'connections' && !isOverlayActive;
  const isViewingMessages = workspaceRoute.section === 'messages' && !isOverlayActive;
  const isViewingChat = isViewingMessages && messagesSubView === 'chat' && Boolean(activeChatTarget);
  const isViewingPlacePage =
    workspaceRoute.section === 'place' && Boolean(activePlaceTarget) && !isOverlayActive;

  const isDeeperScreen =
    isOverlayActive ||
    !isPrimaryTabSection(workspaceRoute.section) ||
    isCommunityWorkspaceOpen ||
    (workspaceRoute.section === 'family' && isRelativeProfileOpen);

  const privacyToolTitle =
    privacyToolScreen === 'sharing_history'
      ? 'Sharing history'
      : privacyToolScreen === 'consent_records'
        ? 'Consent records'
        : privacyToolScreen === 'branch_permissions'
          ? 'Branch permissions'
          : privacyToolScreen === 'blocked_relatives'
            ? 'Blocked relatives'
            : 'Privacy tools';

  const settingsTitle =
    settingsSubScreen === 'account'
      ? 'Account'
      : settingsSubScreen === 'privacy'
        ? privacyToolScreen
          ? privacyToolTitle
          : privacySectionKey
            ? 'Who can see this?'
            : 'Who sees what'
        : settingsSubScreen === 'notifications'
          ? 'Notifications'
          : settingsSubScreen === 'language'
            ? 'Language and text size'
            : settingsSubScreen === 'help'
              ? 'Help'
              : 'Settings';

  const screenTitle = isViewingConnectFlow
    ? connectFlowState?.mode === 'connect'
      ? 'Connect'
      : 'Change label'
    : isViewingPersonProfile
      ? 'Profile'
      : isViewingMessages
        ? messagesSubView === 'new_message'
          ? 'New message'
          : messagesSubView === 'new_group'
            ? newGroupStep === 'name'
              ? 'Name your group'
              : 'New group'
            : messagesSubView === 'family_groups'
              ? 'Family groups'
              : 'Messages'
        : isViewingConnections && connectionsRequestsOpen
          ? 'Requests'
          : isViewingSettings
            ? settingsTitle
            : workspaceRoute.section === 'family' && isRelativeProfileOpen
              ? 'Profile'
              : workspaceRoute.section === 'community' && isCommunityWorkspaceOpen
                ? openCommunityName || 'Community'
                : isViewingPlacePage
                  ? 'Place'
                  : SCREEN_TITLES[workspaceRoute.section];

  const screenSubtitle =
    !isOverlayActive && workspaceRoute.section === 'community' && isCommunityWorkspaceOpen
      ? openCommunitySubtitle
      : undefined;

  const keepBottomBarOnDeeperScreen =
    isViewingPlacePage ||
    isViewingOwnProfile ||
    isViewingPersonProfile ||
    isViewingConnectFlow ||
    isViewingConnections ||
    isViewingSettings ||
    isViewingNotifications ||
    (isViewingMessages && !isViewingChat);

  const hideMobileBottomBar =
    isViewingChat ||
    (isDeeperScreen && !keepBottomBarOnDeeperScreen) ||
    isDeleteModalOpen ||
    Boolean(handoverReviewProfile) ||
    Boolean(stewardRequestModal) ||
    Boolean(activeStewardInviteModal) ||
    Boolean(userOverview && !userOverview.user.onboardingCompleted);

  return (
    <div className="flex h-dvh flex-col bg-gs-bg font-sans text-gs-text overflow-hidden">
      <Navigation
        section={workspaceRoute.section}
        isDeeperScreen={isDeeperScreen}
        screenTitle={screenTitle}
        screenSubtitle={screenSubtitle}
        searchQuery={activeSearchQuery}
        onSearchChange={handleSearchChange}
        onSearchSubmit={handleSearchSubmit}
        onBack={handleBack}
        onNavigateHome={() => navigateTo('overview')}
        onNavigateProfile={() => {
          setProfilePreviewMode('owner');
          navigateTo('profile');
        }}
        onNavigateConnections={() => {
          setConnectionsRequestsOpen(false);
          navigateTo('connections');
        }}
        onNavigateSettings={() => {
          setSettingsSubScreen('root');
          setPrivacySectionKey(null);
          setPrivacyToolScreen(null);
          navigateTo('settings');
        }}
        onNavigateMessages={() => openMessages()}
        onNavigateNotifications={() => navigateTo('notifications')}
        onNavigateManagedCommunities={(communityId) => {
          navigateTo('community');
          if (communityId) {
            setRequestedOpenCommunity({
              communityId,
              tab: 'steward_tools',
              nonce: Date.now(),
            });
          }
        }}
        onNavigateAdmin={navigateToAdmin}
        isProfileMenuOpen={isProfileMenuOpen}
        onProfileMenuOpenChange={setIsProfileMenuOpen}
        managedCommunities={managedCommunities}
        notificationsCount={notificationsCount}
        messagesCount={messagesUnreadCount}
        connectionsWaitingCount={connectionsWaitingCount}
        isPlatformAdmin={isPlatformAdmin}
      />

      {/* Progressive Onboarding Modal if user hasn't completed it yet */}
      {userOverview && !userOverview.user.onboardingCompleted && (
        <Suspense fallback={null}>
          <OnboardingModal onComplete={() => refreshOverview()} />
        </Suspense>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <WorkspaceNavigation
          route={workspaceRoute}
          onNavigate={(section) => navigateTo(section)}
          variant="sidebar"
        />

        {/* Main workspace viewport */}
        <main
          id="workspace-preview"
          aria-label="Selected workspace preview"
          className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto bg-gs-bg"
        >
          {connectFlowState && (
            <section aria-label={connectFlowState.mode === 'connect' ? 'Connect' : 'Change label'}>
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <HowDoYouKnowView
                  mode={connectFlowState.mode}
                  target={connectFlowState.target}
                  onCancel={() => setConnectFlowState(null)}
                  onCompleted={() => {
                    const targetUid = connectFlowState.target.uid;
                    if (connectFlowState.mode === 'connect') {
                      setSessionRequestedUids((prev) =>
                        prev.includes(targetUid) ? prev : [...prev, targetUid],
                      );
                    }
                    setConnectFlowState(null);
                    setConnectionsRefreshNonce((n) => n + 1);
                    refreshWaitingConnectionsCount();
                  }}
                  onMovedToFamily={() => {
                    setConnectFlowState(null);
                    setActivePersonTarget(null);
                    setConnectionsRefreshNonce((n) => n + 1);
                    refreshWaitingConnectionsCount();
                    navigateTo('family', 'invitations');
                  }}
                />
              </Suspense>
            </section>
          )}

          {!isViewingConnectFlow && activePersonTarget && (
            <section aria-label="Person profile">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <PersonProfileView
                  target={activePersonTarget}
                  refreshNonce={connectionsRefreshNonce}
                  onBack={() => setActivePersonTarget(null)}
                  onOpenPlace={(place) => {
                    setActivePersonTarget(null);
                    openPlacePage(place);
                  }}
                  onOpenMessages={(chatTarget) => {
                    setActivePersonTarget(null);
                    openMessages(chatTarget);
                  }}
                  onStartConnect={(target) =>
                    setConnectFlowState({ mode: 'connect', target })
                  }
                  onStartChangeLabel={(target) =>
                    setConnectFlowState({ mode: 'edit_label', target })
                  }
                  onMovedToFamily={() => {
                    setActivePersonTarget(null);
                    setConnectionsRefreshNonce((n) => n + 1);
                    refreshWaitingConnectionsCount();
                    navigateTo('family', 'invitations');
                  }}
                  onConnectionsChanged={() => {
                    setConnectionsRefreshNonce((n) => n + 1);
                    refreshWaitingConnectionsCount();
                  }}
                />
              </Suspense>
            </section>
          )}

          {visitedSections.has('overview') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'overview'} aria-label="Home preview">
              <ShellSearchPanel
                query={homeSearchQuery}
                onClear={() => setHomeSearchQuery('')}
                onSearchEverywhere={handleSearchEverywhere}
                onOpenFamily={() => navigateTo('family')}
                onOpenCommunity={() => navigateTo('community')}
                onSelectCommunity={(communityId) => {
                  navigateTo('community');
                  setRequestedOpenCommunity({
                    communityId,
                    nonce: Date.now(),
                  });
                }}
                onOpenPlace={openMyPlaces}
                onOpenPlaceTarget={openPlacePage}
              />
              <HomeOverview
                isActive={!isOverlayActive && workspaceRoute.section === 'overview'}
                onNavigate={(tab, familyView) => navigateTo(tab, familyView)}
                onOpenPlace={openPlacePage}
                onOpenCommunityWorkspace={(communityId, tab) => {
                  navigateTo('community');
                  setRequestedOpenCommunity({
                    communityId,
                    tab: tab || 'notices',
                    nonce: Date.now(),
                  });
                }}
                onJoinCommunity={(community) => {
                  navigateTo('community');
                  setRequestedJoinCommunity({
                    community,
                    nonce: Date.now(),
                  });
                }}
                onOpenHandoverReview={(profile) => setHandoverReviewProfile(profile)}
                onOpenAddFamilyMember={(request) => {
                  setRequestedAddFamilyMember({
                    ...request,
                    nonce: Date.now(),
                  });
                  navigateTo('family', 'tree');
                }}
                onOpenStoryPrompt={(promptId) => {
                  setRequestedWallAction({
                    type: 'stories',
                    promptId,
                    returnTo: 'home',
                    nonce: Date.now(),
                  });
                  navigateTo('family', 'wall');
                }}
                onOpenFamilyStories={() => {
                  setRequestedWallAction({
                    type: 'stories',
                    nonce: Date.now(),
                  });
                  navigateTo('family', 'wall');
                }}
                onOpenFamilyEvents={() => {
                  setRequestedWallAction({
                    type: 'events',
                    nonce: Date.now(),
                  });
                  navigateTo('family', 'wall');
                }}
              />
            </section>
          )}

          {visitedSections.has('family') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'family'} aria-label="Family preview">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <FamilyView
                  activeSubView={workspaceRoute.familyView}
                  onSubViewChange={(view) => {
                    setRequestedWallAction(null);
                    navigateTo('family', view);
                  }}
                  onNavigateToPlaces={openMyPlaces}
                  onOpenPlace={openPlacePage}
                  onOpenMessages={(chatTarget) => openMessages(chatTarget)}
                  onOpenMyTraitsInProfile={() => {
                    setProfilePreviewMode('owner');
                    setOpenProfileTraitsNonce((n) => n + 1);
                    navigateTo('profile');
                  }}
                  closeRelativeProfileSignal={closeRelativeProfileSignal}
                  onRelativeProfileOpenChange={setIsRelativeProfileOpen}
                  externalSearchQuery={familySearchQuery}
                  onClearExternalSearch={() => setFamilySearchQuery('')}
                  onSearchEverywhere={handleSearchEverywhere}
                  openSuggestionsNonce={openFamilySuggestionsNonce}
                  requestedWallAction={requestedWallAction}
                  onConsumeWallAction={() => setRequestedWallAction(null)}
                  onReturnHome={() => navigateTo('overview')}
                  requestedAddMember={requestedAddFamilyMember}
                  onConsumeAddMember={() => setRequestedAddFamilyMember(null)}
                />
              </Suspense>
            </section>
          )}

          {visitedSections.has('community') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'community'} aria-label="Community preview">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <CommunityView
                  onNavigateToPlaces={openMyPlaces}
                  onOpenPlace={openPlacePage}
                  onOpenMessages={(chatTarget) => openMessages(chatTarget)}
                  externalSearchQuery={communitySearchQuery}
                  onExternalSearchChange={setCommunitySearchQuery}
                  onSearchEverywhere={handleSearchEverywhere}
                  requestedOpenCommunity={requestedOpenCommunity}
                  requestedJoinCommunity={requestedJoinCommunity}
                  closeWorkspaceSignal={closeWorkspaceSignal}
                  onWorkspaceOpenChange={handleWorkspaceOpenChange}
                  stewardRequestsEnabled={stewardRequestsEnabled}
                  pendingStewardInvites={pendingStewardInvites}
                  onOpenStewardRequest={openStewardRequest}
                  onRefreshStewardInvites={() => {
                    void refreshStewardFeatureAndInvites();
                    void refreshNotifications();
                  }}
                />
              </Suspense>
            </section>
          )}

          {visitedSections.has('discover') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'discover'} aria-label="Discover preview">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <DiscoverView
                  searchQuery={discoverSearchQuery}
                  onSearchChange={setDiscoverSearchQuery}
                  focusSearchNonce={discoverFocusNonce}
                  openPeopleChipNonce={discoverPeopleChipNonce}
                  refreshNonce={connectionsRefreshNonce}
                  requestedPersonUids={sessionRequestedUids}
                  primaryHomePlaceId={userOverview?.user.primaryHomePlaceId ?? null}
                  onOpenPlaces={openMyPlaces}
                  onOpenPlace={openPlacePage}
                  onOpenPerson={openPersonProfile}
                  onStartConnect={(target) =>
                    setConnectFlowState({ mode: 'connect', target })
                  }
                  onOpenCommunity={() => navigateTo('community')}
                  onSelectCommunity={(communityId) => {
                    navigateTo('community');
                    setRequestedOpenCommunity({
                      communityId,
                      nonce: Date.now(),
                    });
                  }}
                  onJoinCommunity={(community) => {
                    navigateTo('community');
                    setRequestedJoinCommunity({
                      community,
                      nonce: Date.now(),
                    });
                  }}
                  onOpenFamily={() => navigateTo('family')}
                  onOpenConnections={() => {
                    setConnectionsRequestsOpen(false);
                    navigateTo('connections');
                  }}
                  onConnectionsChanged={refreshWaitingConnectionsCount}
                  stewardRequestsEnabled={stewardRequestsEnabled}
                  onOpenStewardRequest={openStewardRequest}
                />
              </Suspense>
            </section>
          )}

          {visitedSections.has('profile') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'profile'} aria-label="Profile preview">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <ProfileView
                  onNavigate={(tab) => navigateTo(tab)}
                  onOpenPlace={openPlacePage}
                  onOpenPrivacyOverview={openPrivacyOverview}
                  onOpenPrivacySection={openPrivacySection}
                  openTraitsSignal={openProfileTraitsNonce}
                  initialPreviewMode={profilePreviewMode}
                  onExitPreview={() => setProfilePreviewMode('owner')}
                />
              </Suspense>
            </section>
          )}

          {visitedSections.has('place') && (
            <section hidden={isOverlayActive || workspaceRoute.section !== 'place'} aria-label="Places preview">
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                {activePlaceTarget ? (
                  <PlacePage
                    target={activePlaceTarget}
                    onSelectCommunity={(communityId) => {
                      navigateTo('community');
                      setRequestedOpenCommunity({
                        communityId,
                        nonce: Date.now(),
                      });
                    }}
                    onJoinCommunity={(community) => {
                      navigateTo('community');
                      setRequestedJoinCommunity({
                        community,
                        nonce: Date.now(),
                      });
                    }}
                    onManageMyPlaces={openMyPlaces}
                    onOpenPerson={openPersonProfile}
                    stewardRequestsEnabled={stewardRequestsEnabled}
                    onOpenStewardRequest={openStewardRequest}
                  />
                ) : (
                  <PlaceView onOpenPlace={openPlacePage} />
                )}
              </Suspense>
            </section>
          )}

          {!isOverlayActive && workspaceRoute.section === 'connections' && (
            connectionsRequestsOpen ? (
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <ConnectionRequestsView
                  onOpenPerson={openPersonProfile}
                  onOpenDiscoverPeople={openDiscoverPeople}
                  onConnectionsChanged={() => {
                    setConnectionsRefreshNonce((n) => n + 1);
                    refreshWaitingConnectionsCount();
                  }}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
                <ConnectionsView
                  refreshNonce={connectionsRefreshNonce}
                  onOpenRequests={() => setConnectionsRequestsOpen(true)}
                  onOpenPerson={openPersonProfile}
                  onOpenMessages={(chatTarget) => openMessages(chatTarget)}
                  onOpenDiscoverPeople={openDiscoverPeople}
                  onConnectionsChanged={refreshWaitingConnectionsCount}
                />
              </Suspense>
            )
          )}

          {!isOverlayActive && workspaceRoute.section === 'settings' && (
            <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
              <SettingsView
                subScreen={settingsSubScreen}
                onSubScreenChange={(next) => {
                  setPrivacyToolScreen(null);
                  setSettingsSubScreen(next);
                }}
                privacySectionKey={privacySectionKey}
                onPrivacySectionKeyChange={setPrivacySectionKey}
                privacyToolScreen={privacyToolScreen}
                onPrivacyToolScreenChange={setPrivacyToolScreen}
                onOpenProfile={() => {
                  setProfilePreviewMode('owner');
                  navigateTo('profile');
                }}
                onPreviewProfile={() => {
                  setProfilePreviewMode('everyone');
                  navigateTo('profile');
                }}
                onOpenDeleteAccount={() => setIsDeleteModalOpen(true)}
                hasAdminRole={hasNotificationAdminRole || managedCommunities.length > 0 || isPlatformAdmin}
              />
            </Suspense>
          )}

          {!isOverlayActive && workspaceRoute.section === 'messages' && currentUser?.uid && (
            <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
              {messagesSubView === 'chat' && activeChatTarget ? (
                <ChatView
                  myUid={currentUser.uid}
                  myDisplayName={
                    userOverview?.user.displayName ||
                    `${userOverview?.person?.firstName || ''} ${userOverview?.person?.lastName || ''}`.trim() ||
                    currentUser.displayName ||
                    'You'
                  }
                  myAvatarUrl={userOverview?.profile?.avatarUrl || ''}
                  target={activeChatTarget}
                  initialConversation={(() => {
                    const cid =
                      activeChatTarget.kind === 'conversation'
                        ? activeChatTarget.convId
                        : activeChatTarget.kind === 'direct'
                          ? buildDirectConvId(currentUser.uid, activeChatTarget.uid)
                          : activeChatTarget.kind === 'community'
                            ? buildCommunityConvId(activeChatTarget.communityId)
                            : buildFamilyConvId(activeChatTarget.familyGroupId);
                    return allConversations.find((c) => c.id === cid) || null;
                  })()}
                  conversationState={(() => {
                    const cid =
                      activeChatTarget.kind === 'conversation'
                        ? activeChatTarget.convId
                        : activeChatTarget.kind === 'direct'
                          ? buildDirectConvId(currentUser.uid, activeChatTarget.uid)
                          : activeChatTarget.kind === 'community'
                            ? buildCommunityConvId(activeChatTarget.communityId)
                            : buildFamilyConvId(activeChatTarget.familyGroupId);
                    return conversationStates[cid];
                  })()}
                  liveGroupTargets={liveGroupTargets}
                  avatarByUid={avatarByUid}
                  onBack={() => {
                    setActiveChatTarget(null);
                    setMessagesSubView('list');
                  }}
                  onOpenPerson={openPersonProfile}
                  onOpenFamilyGroupDetails={(familyGroupId) => {
                    setActiveChatTarget(null);
                    setFocusedFamilyGroupId(familyGroupId);
                    setMessagesSubView('family_groups');
                  }}
                />
              ) : messagesSubView === 'family_groups' ? (
                <FamilyGroupsView
                  embedded
                  initialGroupId={focusedFamilyGroupId}
                  onGroupsChanged={() => {
                    setLiveGroupTargetsRefreshNonce((n) => n + 1);
                    void refreshInvitationNotifications();
                    void refreshNotifications();
                  }}
                  onOpenGroupChat={(groupId, groupName) => {
                    setFocusedFamilyGroupId(null);
                    setActiveChatTarget({
                      kind: 'family',
                      familyGroupId: groupId,
                      name: groupName,
                    });
                    setMessagesSubView('chat');
                  }}
                />
              ) : messagesSubView === 'new_group' ? (
                <NewGroupView
                  myUid={currentUser.uid}
                  myDisplayName={
                    userOverview?.user.displayName ||
                    `${userOverview?.person?.firstName || ''} ${userOverview?.person?.lastName || ''}`.trim() ||
                    currentUser.displayName ||
                    'You'
                  }
                  step={newGroupStep}
                  onStepChange={setNewGroupStep}
                  onGroupCreated={(created) => {
                    setNewGroupStep('pick');
                    setActiveChatTarget({ kind: 'conversation', convId: created.id });
                    setMessagesSubView('chat');
                  }}
                />
              ) : messagesSubView === 'new_message' ? (
                <NewMessageView
                  myUid={currentUser.uid}
                  onStartNewGroup={() => {
                    setNewGroupStep('pick');
                    setMessagesSubView('new_group');
                  }}
                  onSelectPerson={(chatTarget) => {
                    setActiveChatTarget(chatTarget);
                    setMessagesSubView('chat');
                  }}
                  onOpenConnections={() => {
                    setConnectionsRequestsOpen(false);
                    navigateTo('connections');
                  }}
                />
              ) : (
                <MessagesView
                  myUid={currentUser.uid}
                  conversations={allConversations}
                  liveGroupTargets={liveGroupTargets}
                  conversationStates={conversationStates}
                  avatarByUid={avatarByUid}
                  loading={messagesLoading}
                  pendingFamilyGroupInvitesCount={groupsPendingCount}
                  onOpenFamilyGroups={() => {
                    setFocusedFamilyGroupId(null);
                    setMessagesSubView('family_groups');
                  }}
                  onOpenChat={(chatTarget) => {
                    setActiveChatTarget(chatTarget);
                    setMessagesSubView('chat');
                  }}
                  onNewMessage={() => setMessagesSubView('new_message')}
                />
              )}
            </Suspense>
          )}

          {!isOverlayActive && workspaceRoute.section === 'notifications' && (
            <Suspense fallback={<SectionFallback label={t('app.loadingView')} />}>
              <NotificationsView
                items={notificationItems}
                loading={notificationsLoading}
                error={notificationsError}
                onRefresh={() => void refreshNotifications()}
                onSelectItem={handleSelectNotificationItem}
                onMarkAnnouncementsRead={handleMarkAnnouncementsRead}
                onOpenDiscover={() => navigateTo('discover')}
                onOpenNotificationSettings={openNotificationSettings}
              />
            </Suspense>
          )}

          {/* Subdued Footer inside scrollable workspace */}
          <footer className="mt-8 border-t border-gs-border bg-gs-surface py-5 text-xs text-gs-muted">
            <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1 text-center sm:text-left">
                <span className="font-bold text-gs-green">{t('app.name')}</span>
                <span aria-hidden="true">·</span>
                <span>{t('app.taglineFull')}</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-[11px] text-gs-muted">
                <LanguageSelector variant="compact" />
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-gs-green" aria-hidden="true" />
                  <span>
                    {t('app.storageLabel')} · {t('app.identityEngine')}
                  </span>
                </span>
              </div>
            </div>
          </footer>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <WorkspaceNavigation
        route={workspaceRoute}
        onNavigate={(section) => navigateTo(section)}
        variant="bottomBar"
        hidden={hideMobileBottomBar}
      />

      {/* Account Deletion Modal */}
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

      {stewardRequestModal && (
        <Suspense fallback={null}>
          <StewardRequestFlow
            prefill={stewardRequestModal}
            stewardRequestsEnabled={stewardRequestsEnabled}
            onClose={() => setStewardRequestModal(null)}
            onGoToProfile={() => {
              setStewardRequestModal(null);
              openMyPlaces();
            }}
            onSubmitted={() => {
              void refreshNotifications();
            }}
          />
        </Suspense>
      )}

      {activeStewardInviteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="steward-invite-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !stewardInviteActionBusy) {
              setActiveStewardInviteModal(null);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[11px] font-bold text-gs-green">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Steward invitation</span>
                </span>
                <h2
                  id="steward-invite-dialog-title"
                  className="text-[17px] font-bold text-gs-text"
                >
                  Steward {activeStewardInviteModal.communityName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={stewardInviteActionBusy}
                onClick={() => setActiveStewardInviteModal(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-[14px] leading-relaxed text-gs-muted">
              {activeStewardInviteModal.invitedByName || 'A GeoSmart administrator'} invited you to steward{' '}
              <span className="font-semibold text-gs-text">
                {activeStewardInviteModal.communityName}
              </span>
              . You only become a steward if you accept below.
            </p>

            {activeStewardInviteModal.message && (
              <p className="rounded-xl bg-gs-bg px-3.5 py-2.5 text-[13px] text-gs-text break-words">
                &ldquo;{activeStewardInviteModal.message}&rdquo;
              </p>
            )}

            {stewardInviteActionError && (
              <p
                role="alert"
                className="rounded-xl bg-gs-error-bg px-3 py-2 text-[13px] font-semibold text-gs-error-fg"
              >
                {stewardInviteActionError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={stewardInviteActionBusy}
                onClick={() => void handleRespondToStewardInviteModal(false)}
                className="min-h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green disabled:opacity-50"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={stewardInviteActionBusy}
                onClick={() => void handleRespondToStewardInviteModal(true)}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-50"
              >
                {stewardInviteActionBusy ? 'Saving…' : 'Accept steward role'}
              </button>
            </div>
          </div>
        </div>
      )}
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
