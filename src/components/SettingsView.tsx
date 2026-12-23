import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { useInvitationNotifications } from './InvitationNotificationsContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { PrivacySettingsView, type PrivacyTargetKey } from './PrivacySettingsView.tsx';
import { PrivacyToolsView, type PrivacyToolScreen } from './PrivacyToolsView.tsx';
import { MobileAuthForm, type MobileAuthPublicStatusClient } from './MobileAuthForm.tsx';
import { auth } from '../lib/firebase.ts';
import { exportUserDataFs } from '../lib/firestore-repo.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import {
  formatTextSizeLabel,
  readNotificationPrefs,
  readTextSize,
  saveNotificationPrefs,
  saveTextSize,
  USER_PREFS_CHANGED_EVENT,
  type NotificationCategoryPreferences,
  type TextSizeOption,
} from '../lib/user-preferences.ts';
import type { ProfileSectionKey } from '../types.ts';

export type SettingsSubScreen =
  | 'root'
  | 'account'
  | 'privacy'
  | 'notifications'
  | 'language'
  | 'help';

interface SettingsViewProps {
  subScreen: SettingsSubScreen;
  onSubScreenChange: (next: SettingsSubScreen) => void;
  privacySectionKey: PrivacyTargetKey | null;
  onPrivacySectionKeyChange: (key: PrivacyTargetKey | null) => void;
  privacyToolScreen: PrivacyToolScreen | null;
  onPrivacyToolScreenChange: (tool: PrivacyToolScreen | null) => void;
  onOpenProfile: () => void;
  onPreviewProfile: () => void;
  onOpenDeleteAccount: () => void;
  hasAdminRole: boolean;
}

interface HelpFaqItem {
  id: string;
  question: string;
  answer: string;
  showAccountLink?: boolean;
}

const HELP_FAQS: HelpFaqItem[] = [
  {
    id: 'privacy',
    question: 'Who can see my profile and family tree?',
    answer:
      'Everything starts private. Each section of your profile has its own audience (Everyone, Family and connections, Family, or Only me), and new sections start as Family only. Sections someone is not allowed to see never appear to them, not even as locked rows.',
  },
  {
    id: 'living-relatives',
    question: 'Why do some living relatives only show a short name?',
    answer:
      'Living relatives who have not joined GeoSmart appear only as minimal placeholders (first name or initials and relationship). Richer personal details require that person to join and consent.',
  },
  {
    id: 'links',
    question: 'What is the difference between Family, Connections and Communities?',
    answer:
      'Family links come from your family tree. Connections are non-relatives (friends, colleagues or neighbours) after a request is accepted, with a private label only you can see. Communities are groups linked to a place that you choose to join.',
  },
  {
    id: 'trust-labels',
    question: 'What do the trust labels on places mean?',
    answer:
      'Facts on Place pages show how well they are known: Official record, Open data, Estimated, or Community verified. Only real people can award Community verified, and updates about land, resources or leaders need approval before they appear.',
  },
  {
    id: 'export-delete',
    question: 'How do I download or delete my data?',
    answer:
      'You can download a full copy of your records or permanently delete your account and all data at any time from Account settings.',
    showAccountLink: true,
  },
];

const TEXT_SIZE_OPTIONS: Array<{
  value: TextSizeOption;
  label: string;
  description: string;
  sampleClass: string;
}> = [
  {
    value: 'small',
    label: 'Small',
    description: 'Fits a little more on smaller screens',
    sampleClass: 'text-[13px]',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Recommended default reading size',
    sampleClass: 'text-[15px]',
  },
  {
    value: 'large',
    label: 'Large',
    description: 'Easier to read with larger words',
    sampleClass: 'text-[17px]',
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  subScreen,
  onSubScreenChange,
  privacySectionKey,
  onPrivacySectionKeyChange,
  privacyToolScreen,
  onPrivacyToolScreenChange,
  onOpenProfile,
  onPreviewProfile,
  onOpenDeleteAccount,
  hasAdminRole,
}) => {
  const { currentUser, userOverview, resetPassword, refreshAuthSession, signOut } = useAuth();
  const { alertsEnabled, updateInvitationAlerts } = useInvitationNotifications();
  const { locale, activeLanguage, languages, setLocale } = useTranslation();

  const [textSize, setTextSize] = useState<TextSizeOption>(() => readTextSize());
  const [notifPrefs, setNotifPrefs] = useState<NotificationCategoryPreferences>(() =>
    readNotificationPrefs(currentUser?.uid),
  );
  const [savingFamilyAlerts, setSavingFamilyAlerts] = useState(false);

  const [signingOut, setSigningOut] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [exportingData, setExportingData] = useState(false);
  const [openFaqId, setOpenFaqId] = useState<string | null>('privacy');
  const [linkingMobile, setLinkingMobile] = useState(false);
  const [mobileStatus, setMobileStatus] = useState<MobileAuthPublicStatusClient | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    setNotifPrefs(readNotificationPrefs(currentUser?.uid));
  }, [currentUser?.uid]);

  useEffect(() => {
    const syncPrefs = () => {
      setTextSize(readTextSize());
      setNotifPrefs(readNotificationPrefs(currentUser?.uid));
    };
    window.addEventListener(USER_PREFS_CHANGED_EVENT, syncPrefs);
    return () => window.removeEventListener(USER_PREFS_CHANGED_EVENT, syncPrefs);
  }, [currentUser?.uid]);

  useEffect(() => {
    setFeedback(null);
    setLinkingMobile(false);
    if (subScreen === 'account') {
      void fetch('/api/auth/mobile/status')
        .then((r) => r.json())
        .then((data: MobileAuthPublicStatusClient) => setMobileStatus(data))
        .catch(() => setMobileStatus(null));
    }
  }, [subScreen]);

  const showTempFeedback = (kind: 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
    if (kind === 'success') {
      window.setTimeout(() => {
        setFeedback((prev) => (prev?.text === text ? null : prev));
      }, 3600);
    }
  };

  const firstName = userOverview?.person?.firstName || '';
  const lastName = userOverview?.person?.lastName || '';
  const displayName =
    userOverview?.user.displayName ||
    (firstName ? `${firstName} ${lastName}`.trim() : currentUser?.email?.split('@')[0] || 'Member');
  const accountEmail = currentUser?.email || userOverview?.user.email || '';
  const accountPhone = auth.currentUser?.phoneNumber || currentUser?.phoneNumber || '';

  const providerSummary = useMemo(() => {
    const providers = auth.currentUser?.providerData || [];
    const ids = new Set(providers.map((p) => p.providerId));
    return {
      hasGoogle: ids.has('google.com'),
      hasPassword: ids.has('password'),
      hasPhone: ids.has('phone') || Boolean(accountPhone),
    };
  }, [currentUser?.uid, accountPhone]);

  const handleSendPasswordReset = async () => {
    if (!accountEmail || sendingReset) return;
    setSendingReset(true);
    setFeedback(null);
    try {
      await resetPassword(accountEmail);
      showTempFeedback(
        'success',
        `We sent a password reset link to ${accountEmail}. Check your inbox.`,
      );
    } catch {
      showTempFeedback(
        'error',
        "We couldn't send a password reset link right now. Check your connection and try again.",
      );
    } finally {
      setSendingReset(false);
    }
  };

  const handleExportData = async () => {
    if (!currentUser?.uid || exportingData) return;
    setExportingData(true);
    setFeedback(null);
    try {
      const exportData = await exportUserDataFs(currentUser.uid);
      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json',
      });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `geosmart-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showTempFeedback('success', 'Your data copy has been downloaded.');
    } catch {
      showTempFeedback(
        'error',
        "We couldn't prepare your data copy. Check your connection and try again.",
      );
    } finally {
      setExportingData(false);
    }
  };

  const handleToggleLocalNotifPref = (key: keyof NotificationCategoryPreferences) => {
    if (!currentUser?.uid) return;
    const next: NotificationCategoryPreferences = {
      ...notifPrefs,
      [key]: !notifPrefs[key],
    };
    setNotifPrefs(next);
    saveNotificationPrefs(currentUser.uid, next);
    showTempFeedback('success', 'Saved');
  };

  const handleToggleFamilyAlerts = async () => {
    if (savingFamilyAlerts) return;
    setSavingFamilyAlerts(true);
    setFeedback(null);
    try {
      await updateInvitationAlerts(!alertsEnabled);
      showTempFeedback('success', 'Saved');
    } catch {
      showTempFeedback(
        'error',
        "We couldn't save that change. Check your connection and try again.",
      );
    } finally {
      setSavingFamilyAlerts(false);
    }
  };

  const handleSelectTextSize = (nextSize: TextSizeOption) => {
    setTextSize(nextSize);
    saveTextSize(nextSize);
    showTempFeedback('success', 'Saved');
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      setSigningOut(false);
      showTempFeedback('error', "We couldn't sign you out right now. Please try again.");
    }
  };

  const feedbackBanner = feedback ? (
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
  ) : null;

  // SUB-SCREEN 2: Privacy -> "Who sees what", "Who can see this?" & "Privacy tools"
  if (subScreen === 'privacy') {
    if (privacyToolScreen) {
      return (
        <PrivacyToolsView
          activeTool={privacyToolScreen}
          onSelectTool={onPrivacyToolScreenChange}
        />
      );
    }
    return (
      <PrivacySettingsView
        initialSectionKey={privacySectionKey}
        onActiveSectionChange={onPrivacySectionKeyChange}
        onOpenPrivacyTools={() => {
          onPrivacySectionKeyChange(null);
          onPrivacyToolScreenChange('hub');
        }}
        onPreviewProfile={onPreviewProfile}
      />
    );
  }

  // SUB-SCREEN 1: Account (email, password, sign-in, export, and account deletion)
  if (subScreen === 'account') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedbackBanner}

        {/* Email & sign-in details */}
        <section
          aria-label="Email and sign-in"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-3.5"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Mail className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-gs-muted">Email address</div>
              <div className="mt-0.5 break-all text-[15px] font-bold text-gs-text">
                {accountEmail || 'No email on file'}
              </div>
              {currentUser?.emailVerified && (
                <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-gs-success-bg px-2.5 py-0.5 text-[12px] font-semibold text-gs-success-fg">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Verified</span>
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-gs-border pt-3.5 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Smartphone className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <div className="text-[13px] font-medium text-gs-muted">Mobile number (private)</div>
                <div className="mt-0.5 break-all text-[15px] font-bold text-gs-text tabular-nums">
                  {accountPhone || 'Not linked'}
                </div>
                {accountPhone ? (
                  <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-gs-success-bg px-2.5 py-0.5 text-[12px] font-semibold text-gs-success-fg">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Verified · Visible only to you</span>
                  </div>
                ) : (
                  <p className="mt-1 text-[12px] leading-snug text-gs-muted">
                    Add a verified mobile number as an alternative sign-in method for this existing account. Never shown to anyone else.
                  </p>
                )}
              </div>

              {!accountPhone && mobileStatus?.enabled && !linkingMobile && (
                <button
                  type="button"
                  disabled={!mobileStatus.available}
                  onClick={() => setLinkingMobile(true)}
                  className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center gap-2 hover:bg-gs-field transition disabled:opacity-55"
                >
                  <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Link verified mobile number</span>
                </button>
              )}

              {!accountPhone && mobileStatus?.enabled && !mobileStatus.available && !linkingMobile && (
                <p className="text-[12px] text-gs-muted leading-snug">{mobileStatus.message}</p>
              )}

              {!accountPhone && linkingMobile && (
                <div className="pt-2 border-t border-gs-border">
                  <MobileAuthForm
                    mode="link"
                    mobileStatus={mobileStatus}
                    onStatusRefresh={async () => {
                      const r = await fetch('/api/auth/mobile/status').catch(() => null);
                      if (r?.ok) {
                        setMobileStatus((await r.json()) as MobileAuthPublicStatusClient);
                      }
                    }}
                    onSuccess={async () => {
                      await refreshAuthSession();
                      setLinkingMobile(false);
                      showTempFeedback(
                        'success',
                        'Verified mobile number linked to your existing account.',
                      );
                    }}
                    onCancel={() => setLinkingMobile(false)}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-gs-border pt-3.5 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-gs-muted">How you sign in</div>
              <div className="mt-0.5 text-[15px] font-semibold text-gs-text">
                {[
                  providerSummary.hasGoogle ? 'Google account' : null,
                  providerSummary.hasPassword ? 'Email and password' : null,
                  providerSummary.hasPhone ? 'Verified mobile number' : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Verified sign-in'}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-gs-muted">
                {providerSummary.hasPhone && !providerSummary.hasGoogle && !providerSummary.hasPassword
                  ? 'You sign in using SMS verification codes sent to your private mobile number.'
                  : providerSummary.hasGoogle && !providerSummary.hasPassword
                    ? 'Your sign-in is protected by your Google account.'
                    : 'You sign in with your verified credentials.'}
              </p>
            </div>
          </div>
        </section>

        {/* Password (shown when account has an email address) */}
        {accountEmail && (
          <section
            aria-label="Password"
            className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-3"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <KeyRound className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[16px] font-bold text-gs-text">Password</h2>
                <p className="mt-0.5 text-[13px] leading-snug text-gs-muted">
                  {providerSummary.hasGoogle && !providerSummary.hasPassword
                    ? 'You sign in with Google. If you also want an email password, we can send a link to set one.'
                    : 'We can email you a secure link to choose a new password.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={!accountEmail || sendingReset}
              onClick={() => void handleSendPasswordReset()}
              className="flex min-h-[48px] w-full items-center justify-center rounded-[24px] bg-gs-green px-4 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
            >
              {sendingReset ? 'Sending link…' : 'Send password reset link'}
            </button>
          </section>
        )}

        {/* Download a copy of your data */}
        <section
          aria-label="Download your data"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <Download className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold text-gs-text">Download your data</h2>
              <p className="mt-0.5 text-[13px] leading-snug text-gs-muted">
                Save a full copy of your profile, family tree, places and stories to your device.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={exportingData}
            onClick={() => void handleExportData()}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[24px] border-[1.5px] border-gs-border bg-gs-surface px-4 text-[15px] font-bold text-gs-text transition hover:bg-gs-field disabled:opacity-60"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{exportingData ? 'Preparing your copy…' : 'Download a copy of my data'}</span>
          </button>
        </section>

        {/* Account deletion */}
        <section
          aria-label="Delete account"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
              <Trash2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-bold text-gs-text">Delete account</h2>
              <p className="mt-0.5 text-[13px] leading-snug text-gs-muted">
                Permanently erase your profile, family tree, stories, places, connections and sign-in account. You will be asked to confirm before anything is removed.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenDeleteAccount}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[24px] border border-gs-error-fg/25 bg-gs-error-bg px-4 text-[15px] font-bold text-gs-error-fg transition hover:opacity-90"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Delete my account</span>
          </button>
        </section>
      </div>
    );
  }

  // SUB-SCREEN 3: Notifications (choose what to be told about)
  if (subScreen === 'notifications') {
    const toggleRows: Array<{
      id: string;
      title: string;
      description: string;
      checked: boolean;
      disabled?: boolean;
      onToggle: () => void;
    }> = [
      {
        id: 'connection-requests',
        title: 'Connection requests',
        description: 'When someone asks to connect with you.',
        checked: notifPrefs.connectionRequests,
        onToggle: () => handleToggleLocalNotifPref('connectionRequests'),
      },
      {
        id: 'suggested-edits',
        title: 'Suggested edits to review',
        description: 'When a relative suggests an update to your profile.',
        checked: notifPrefs.suggestedEdits,
        onToggle: () => handleToggleLocalNotifPref('suggestedEdits'),
      },
      {
        id: 'family-invitations',
        title: 'Family invitations',
        description: 'Invitations to join a shared family branch or family group.',
        checked: alertsEnabled,
        disabled: savingFamilyAlerts,
        onToggle: () => void handleToggleFamilyAlerts(),
      },
      {
        id: 'community-announcements',
        title: 'Community announcements',
        description: 'Announcements shared in communities you have joined.',
        checked: notifPrefs.communityAnnouncements,
        onToggle: () => handleToggleLocalNotifPref('communityAnnouncements'),
      },
    ];

    if (hasAdminRole) {
      toggleRows.push({
        id: 'admin-approvals',
        title: 'Join requests and approvals',
        description: 'Join requests and opportunities waiting for your review.',
        checked: notifPrefs.adminApprovals,
        onToggle: () => handleToggleLocalNotifPref('adminApprovals'),
      });
    }

    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
        {feedbackBanner}

        <p className="text-[13px] leading-snug text-gs-muted">
          Choose what you want to be told about in your Notifications list.
        </p>

        <section
          aria-label="Notification preferences"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 divide-y divide-gs-border"
        >
          {toggleRows.map((row) => (
            <div key={row.id} className="flex min-h-[68px] items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-gs-text">{row.title}</div>
                <p className="mt-0.5 text-[13px] leading-snug text-gs-muted">
                  {row.description}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={row.checked}
                aria-label={row.title}
                disabled={row.disabled}
                onClick={row.onToggle}
                className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-60"
              >
                <span
                  className={`relative block h-8 w-[52px] rounded-2xl transition-colors ${
                    row.checked ? 'bg-gs-green' : 'bg-gs-border'
                  }`}
                >
                  <span
                    className={`absolute top-[3px] block h-[26px] w-[26px] rounded-full bg-gs-surface transition-all ${
                      row.checked ? 'right-[3px]' : 'left-[3px]'
                    }`}
                  />
                </span>
              </button>
            </div>
          ))}
        </section>

        <p className="px-1 text-[12px] leading-relaxed text-gs-muted">
          Switching a category off hides those alerts from your Notifications list on this device. You can still check them anytime in Connections, Family or Community.
        </p>
      </div>
    );
  }

  // SUB-SCREEN 4: Language and text size
  if (subScreen === 'language') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-4">
        {feedbackBanner}

        {/* Text size */}
        <section aria-label="Text size" className="space-y-2">
          <h2 className="px-1 text-[15px] font-bold text-gs-text">Text size</h2>
          <div
            role="radiogroup"
            aria-label="Choose text size"
            className="space-y-2"
          >
            {TEXT_SIZE_OPTIONS.map((opt) => {
              const selected = textSize === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectTextSize(opt.value)}
                  className={`flex min-h-[68px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-2.5 text-left transition ${
                    selected
                      ? 'border-2 border-gs-green bg-gs-green-tint'
                      : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className={`block font-bold text-gs-text ${opt.sampleClass}`}>
                      {opt.label}
                    </span>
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
        </section>

        {/* Language */}
        <section aria-label="Language" className="space-y-2">
          <h2 className="px-1 text-[15px] font-bold text-gs-text">Language</h2>
          <div
            role="radiogroup"
            aria-label="Choose language"
            className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
          >
            {languages.map((lang) => {
              const selected = locale === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    setLocale(lang.code);
                    showTempFeedback('success', 'Saved');
                  }}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 py-2.5 text-left transition hover:opacity-90"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-gs-text">
                      {lang.nativeLabel}
                      {lang.nativeLabel !== lang.label ? ` · ${lang.label}` : ''}
                    </span>
                    {!lang.ready && (
                      <span className="mt-0.5 block text-[12px] text-gs-muted">
                        Translations coming soon — shows Plain English for now
                      </span>
                    )}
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
        </section>
      </div>
    );
  }

  // SUB-SCREEN 5: Help (questions, feedback and safety)
  if (subScreen === 'help') {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-4">
        <section aria-label="Common questions" className="space-y-2">
          <h2 className="px-1 text-[15px] font-bold text-gs-text">Common questions</h2>
          <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 divide-y divide-gs-border">
            {HELP_FAQS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="py-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      {item.question}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="pb-3.5 pr-4 space-y-2">
                      <p className="text-[14px] leading-relaxed text-gs-muted">{item.answer}</p>
                      {item.showAccountLink && (
                        <button
                          type="button"
                          onClick={() => onSubScreenChange('account')}
                          className="inline-flex min-h-10 items-center text-[14px] font-bold text-gs-green hover:underline"
                        >
                          Open Account settings
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section
          aria-label="Safety and privacy"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-2"
        >
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
            </span>
            <h2 className="text-[15px] font-bold text-gs-text">Your safety on GeoSmart</h2>
          </div>
          <p className="text-[14px] leading-relaxed text-gs-muted">
            GeoSmart does not sell your data, run advertising, upload your phone contacts, or store DNA data. You can remove a connection, leave a community, or change who sees any part of your profile at any time.
          </p>
          <button
            type="button"
            onClick={() => {
              onPrivacySectionKeyChange(null);
              onSubScreenChange('privacy');
            }}
            className="inline-flex min-h-10 items-center text-[14px] font-bold text-gs-green hover:underline"
          >
            Review who sees what
          </button>
        </section>

        <section
          aria-label="Feedback"
          className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 space-y-1.5"
        >
          <h2 className="text-[15px] font-bold text-gs-text">Questions and feedback</h2>
          <p className="text-[14px] leading-relaxed text-gs-muted">
            If you spot an error about a place, use the place page to suggest a correction for its approver. For community concerns, reach out to your community administrators inside the community page.
          </p>
        </section>
      </div>
    );
  }

  // ROOT SETTINGS SCREEN (matches Settings.dc_c13bae62.html & Screen Recipes §2)
  const languageSummary = `${activeLanguage.nativeLabel || activeLanguage.label}, ${formatTextSizeLabel(textSize)} text`;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-2 pb-8 space-y-3">
      {feedbackBanner}

      {/* Profile summary card */}
      <div className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3">
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex w-full items-center gap-3 text-left transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green rounded-xl"
        >
          <UserAvatar
            firstName={firstName}
            lastName={lastName}
            displayName={displayName}
            avatarUrl={userOverview?.profile?.avatarUrl}
            avatarStyle={userOverview?.profile?.avatarStyle}
            size="lg"
            showFrame={false}
            showFlair={false}
            fallbackClassName="bg-gs-green text-white font-bold text-[18px]"
            className="h-14! w-14! text-[18px]"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-bold text-gs-text">{displayName}</div>
            <div className="text-[14px] font-bold text-gs-green">View profile</div>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>

      {/* Exactly five settings rows */}
      <nav
        aria-label="Settings options"
        className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
      >
        <button
          type="button"
          onClick={() => onSubScreenChange('account')}
          className="flex min-h-[68px] w-full items-center gap-3 py-2 text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <User className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-gs-text">Account</span>
            <span className="block text-[13px] leading-[1.3] text-gs-muted">
              Email, password and sign-in
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            onPrivacySectionKeyChange(null);
            onSubScreenChange('privacy');
          }}
          className="flex min-h-[68px] w-full items-center gap-3 py-2 text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Lock className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-gs-text">Privacy</span>
            <span className="block text-[13px] leading-[1.3] text-gs-muted">
              Who sees what, and being suggested
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onSubScreenChange('notifications')}
          className="flex min-h-[68px] w-full items-center gap-3 py-2 text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Bell className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-gs-text">Notifications</span>
            <span className="block text-[13px] leading-[1.3] text-gs-muted">
              Choose what you are told about
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onSubScreenChange('language')}
          className="flex min-h-[68px] w-full items-center gap-3 py-2 text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green"
          >
            Aa
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-gs-text">
              Language and text size
            </span>
            <span className="block text-[13px] leading-[1.3] text-gs-muted">
              {languageSummary}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onSubScreenChange('help')}
          className="flex min-h-[68px] w-full items-center gap-3 py-2 text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <HelpCircle className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold text-gs-text">Help</span>
            <span className="block text-[13px] leading-[1.3] text-gs-muted">
              Questions, feedback and safety
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </nav>

      {/* Sign out button */}
      <button
        type="button"
        disabled={signingOut}
        onClick={() => void handleSignOut()}
        className="h-[52px] w-full rounded-[26px] border-[1.5px] border-gs-border bg-gs-surface text-[15px] font-bold text-gs-text transition hover:bg-gs-field disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
      >
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
};
