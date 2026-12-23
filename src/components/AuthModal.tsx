import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  ShieldCheck,
  Mail,
  Lock,
  User,
  AlertCircle,
  CheckCircle2,
  Share2,
  Smartphone,
  Clock,
} from 'lucide-react';
import { getPendingInviteCode } from '../lib/branch-sharing.ts';
import { LanguageSelector } from './LanguageSelector.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import { MobileAuthForm, type MobileAuthPublicStatusClient } from './MobileAuthForm.tsx';

const EXPECTED_USER_AUTH_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/email-already-in-use',
  'auth/weak-password',
  'auth/invalid-email',
  'auth/too-many-requests',
]);

function mapAuthErrorMessage(err: any, fallbackMessage: string): string | null {
  const code = typeof err?.code === 'string' ? err.code : '';
  if (!EXPECTED_USER_AUTH_CODES.has(code)) {
    console.warn('Unexpected sign-in error:', code || err);
  }
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email and password sign-in is not available right now. Please tap "Continue with Google" instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'That email or password does not match. Check your details and try again, or tap "Continue with Google".';
    case 'auth/email-already-in-use':
      return 'An account with this email address already exists. Try signing in instead, or tap "Continue with Google".';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 8 characters).';
    case 'auth/invalid-email':
      return 'Please enter a valid email address and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was closed before it finished. Tap "Continue with Google" to try again.';
    case 'auth/cancelled-popup-request':
      return null;
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Check your internet connection and try again.';
    case 'auth/unauthorized-domain':
      return 'Sign-in is not available on this web address right now. Please try again later or contact support.';
    default:
      return fallbackMessage;
  }
}

export const AuthModal: React.FC = () => {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword } = useAuth();
  const { t } = useTranslation();
  const [pendingInviteCode] = useState<string | null>(() => getPendingInviteCode());
  const [mode, setMode] = useState<'signin' | 'signup'>(() => (getPendingInviteCode() ? 'signup' : 'signin'));
  const [authChannel, setAuthChannel] = useState<'default' | 'mobile'>('default');
  const [mobileStatus, setMobileStatus] = useState<MobileAuthPublicStatusClient | null>(null);
  const [mobileStatusLoaded, setMobileStatusLoaded] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadMobileStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/mobile/status');
      const data = (await res.json()) as MobileAuthPublicStatusClient;
      setMobileStatus(data);
    } catch {
      setMobileStatus(null);
    } finally {
      setMobileStatusLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadMobileStatus();
  }, [loadMobileStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === 'signup') {
        await signUpWithEmail(email, password, displayName.trim() || undefined);
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err: any) {
      setError(mapAuthErrorMessage(err, t('auth.errorGeneric')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setError(mapAuthErrorMessage(err, t('auth.errorGeneric')));
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await resetPassword(email);
      setNotice(t('auth.resetSent', { email: email.trim() }));
    } catch (err: any) {
      setError(mapAuthErrorMessage(err, t('auth.errorGeneric')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-gs-surface rounded-2xl shadow-lg border border-gs-border overflow-hidden">
        {/* Brand Header */}
        <div className="bg-gs-green px-6 py-8 text-center text-gs-surface">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-gs-surface/15 text-gs-on-green-label font-bold text-xl mb-3">
            GS
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gs-surface">{t('app.name')}</h1>
          <p className="text-sm text-gs-on-green-body mt-1">
            {t('app.taglineFull')}
          </p>
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8">
          {pendingInviteCode && (
            <div className="mb-5 p-3.5 rounded-2xl bg-gs-green-tint border border-gs-border text-gs-text text-xs flex items-start gap-2.5">
              <Share2 className="w-4 h-4 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-gs-text">{t('auth.inviteBannerTitle')}</p>
                <p className="text-gs-muted leading-relaxed">
                  {t('auth.inviteBannerBody')}
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 p-3 rounded-xl bg-gs-error-bg border border-gs-border text-gs-error-fg text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 p-3 rounded-xl bg-gs-success-bg border border-gs-border text-gs-success-fg text-xs flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-gs-success-fg" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {authChannel === 'mobile' && mobileStatus?.enabled ? (
            <MobileAuthForm
              mode="signin"
              mobileStatus={mobileStatus}
              onStatusRefresh={loadMobileStatus}
              onCancel={() => {
                setAuthChannel('default');
                setError(null);
                setNotice(null);
              }}
            />
          ) : (
            <>
              <div className="space-y-2.5">
                {/* 1. Google Sign-in Button */}
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={submitting}
                  className="w-full min-h-11 flex items-center justify-center gap-3 py-2.5 px-5 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field font-semibold text-sm transition disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <svg className="w-5 h-5 shrink-0 text-gs-text" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.26v3.15C3.25 21.37 7.34 24 12 24z"
                    />
                    <path
                      fill="currentColor"
                      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.26C.46 8.16 0 9.94 0 12s.46 3.84 1.26 5.42l4.02-3.15z"
                    />
                    <path
                      fill="currentColor"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.25 2.63 1.26 6.58l4.02 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                    />
                  </svg>
                  <span>{t('auth.continueGoogle')}</span>
                </button>

                {/* 2. Mobile Number Sign-in Button (hidden when disabled by administrator) */}
                {mobileStatusLoaded && mobileStatus?.enabled && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setAuthChannel('mobile');
                      }}
                      disabled={submitting || !mobileStatus.available}
                      className="w-full min-h-11 flex items-center justify-center gap-3 py-2.5 px-5 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field font-semibold text-sm transition disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                    >
                      <Smartphone className="w-5 h-5 shrink-0 text-gs-green" aria-hidden="true" />
                      <span>Continue with mobile number</span>
                    </button>

                    {!mobileStatus.available && (
                      <div
                        role="status"
                        className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs text-gs-muted flex items-start gap-2"
                      >
                        <Clock className="w-4 h-4 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-semibold text-gs-text">Mobile verification temporarily unavailable</p>
                          <p className="leading-snug">{mobileStatus.message}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="relative my-6 text-center">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gs-border"></div>
                </div>
                <span className="relative px-3 bg-gs-surface text-xs text-gs-muted font-medium uppercase tracking-wider">
                  {mode === 'signup' ? t('auth.createEmailDivider') : t('auth.signInEmailDivider')}
                </span>
              </div>

              {/* 3. Continue with Email Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-gs-text uppercase tracking-wide mb-1">
                      {t('auth.fullName')}
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={t('auth.fullNamePlaceholder')}
                        className="w-full min-h-11 pl-9 pr-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gs-text uppercase tracking-wide mb-1">
                    {t('auth.email')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('auth.emailPlaceholder')}
                      className="w-full min-h-11 pl-9 pr-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-semibold text-gs-text uppercase tracking-wide">
                      {t('auth.password')}
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleForgotPassword()}
                        className="min-h-11 inline-flex items-center px-1 text-xs font-semibold text-gs-green hover:underline disabled:opacity-50"
                      >
                        {t('auth.forgotPassword')}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      type="password"
                      required
                      minLength={mode === 'signup' ? 8 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-11 pl-9 pr-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                </div>

                {/* One green main pill button */}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-11 mt-2 py-2.5 px-5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span>{mode === 'signup' ? t('auth.createAccount') : t('auth.signIn')}</span>
                </button>
              </form>

              <div className="mt-6 pt-4 border-t border-gs-border text-center text-xs text-gs-muted">
                {mode === 'signin' ? (
                  <p>
                    {t('auth.newToApp')}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError(null);
                        setNotice(null);
                      }}
                      className="min-h-11 inline-flex items-center px-1 font-semibold text-gs-green hover:underline"
                    >
                      {t('auth.createEmailLink')}
                    </button>
                  </p>
                ) : (
                  <p>
                    {t('auth.alreadyHaveAccount')}{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signin');
                        setError(null);
                        setNotice(null);
                      }}
                      className="min-h-11 inline-flex items-center px-1 font-semibold text-gs-green hover:underline"
                    >
                      {t('auth.signInInstead')}
                    </button>
                  </p>
                )}
              </div>
            </>
          )}

          <div className="mt-4 pt-3 border-t border-gs-border flex flex-col items-center gap-2.5">
            <LanguageSelector variant="compact" />
            <div className="flex items-center justify-center gap-1.5 text-[11px] text-gs-muted text-center">
              <ShieldCheck className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
              <span>{t('auth.securityFooter')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
