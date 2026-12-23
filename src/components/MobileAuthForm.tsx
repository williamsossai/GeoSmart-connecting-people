import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  RecaptchaVerifier,
  linkWithPhoneNumber,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { PHONE_COUNTRIES, buildE164PhoneNumber } from '../lib/phone-countries.ts';

export interface MobileAuthPublicStatusClient {
  enabled: boolean;
  available: boolean;
  reasonCode: string;
  message: string;
  nextResetAtUtc: string;
  resetSchedule: 'midnight_utc';
}

interface MobileAuthFormProps {
  mode: 'signin' | 'link';
  mobileStatus: MobileAuthPublicStatusClient | null;
  onStatusRefresh?: () => Promise<void> | void;
  onSuccess?: (verifiedPhone: string) => Promise<void> | void;
  onCancel?: () => void;
}

function formatUtcResetDisplay(iso: string | undefined): string {
  if (!iso) return '00:00 UTC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '00:00 UTC';
  const local = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `00:00 UTC (${local} local time)`;
}

function mapPhoneAuthError(err: unknown, mode: 'signin' | 'link'): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Please enter a valid international mobile number.';
    case 'auth/missing-phone-number':
      return 'Enter your mobile number to continue.';
    case 'auth/quota-exceeded':
      return 'SMS verification quota has been reached for now. Please try again later or sign in with Google or email.';
    case 'auth/too-many-requests':
      return 'Too many verification attempts. Please wait a while before trying again.';
    case 'auth/operation-not-allowed':
      return 'Mobile phone sign-in is not yet enabled in Firebase Authentication for this project.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return 'Security verification could not be completed. Refresh the page and try again.';
    case 'auth/network-request-failed':
      return 'Check your internet connection and try again.';
    case 'auth/invalid-verification-code':
      return 'That 6-digit code does not match. Check the message and try again.';
    case 'auth/code-expired':
      return 'That verification code has expired. Request a new code to continue.';
    case 'auth/credential-already-in-use':
    case 'auth/account-exists-with-different-credential':
      return mode === 'link'
        ? 'This mobile number is already linked to another GeoSmart account.'
        : 'This mobile number is already associated with another sign-in method.';
    case 'auth/provider-already-linked':
      return 'A mobile number is already linked to your account.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign out and sign back in before linking a mobile number.';
    default:
      return err instanceof Error && err.message && !err.message.includes('Firebase:')
        ? err.message
        : 'Could not complete mobile verification. Please try again or use Google or email.';
  }
}

export const MobileAuthForm: React.FC<MobileAuthFormProps> = ({
  mode,
  mobileStatus,
  onStatusRefresh,
  onSuccess,
  onCancel,
}) => {
  const recaptchaContainerId = `gs-recaptcha-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const verifierRef = useRef<RecaptchaVerifier | null>(null);
  const confirmationRef = useRef<ConfirmationResult | null>(null);

  const [step, setStep] = useState<'phone' | 'otp' | 'done'>('phone');
  const [countryIso, setCountryIso] = useState('NG');
  const [phoneInput, setPhoneInput] = useState('');
  const [e164Target, setE164Target] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedCountry = PHONE_COUNTRIES.find((c) => c.iso === countryIso) || PHONE_COUNTRIES[0];

  const clearRecaptcha = useCallback(() => {
    if (verifierRef.current) {
      try {
        verifierRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      verifierRef.current = null;
    }
    const el = document.getElementById(recaptchaContainerId);
    if (el) {
      el.innerHTML = '';
    }
  }, [recaptchaContainerId]);

  useEffect(() => {
    return () => {
      clearRecaptcha();
    };
  }, [clearRecaptcha]);

  useEffect(() => {
    if (resendCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCountdown]);

  const initiateVerification = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);

    if (mobileStatus && !mobileStatus.available) {
      setError(mobileStatus.message);
      return;
    }

    const parsed = buildE164PhoneNumber(countryIso, phoneInput);
    if ('error' in parsed) {
      setError(parsed.error);
      return;
    }

    if (mode === 'link' && !auth.currentUser) {
      setError('You must be signed in to link a mobile number.');
      return;
    }

    setSending(true);
    let reservationId: string | undefined;
    let reservationToken: string | undefined;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'link' && auth.currentUser) {
        const idToken = await auth.currentUser.getIdToken();
        headers.Authorization = `Bearer ${idToken}`;
      }

      // Step 1: Atomically reserve SMS quota on the trusted backend BEFORE invoking Firebase Phone Auth
      const reserveRes = await fetch('/api/auth/mobile/reserve', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phoneE164: parsed.e164,
          countryIso: parsed.countryIso,
          purpose: mode,
        }),
      });
      const reserveData = (await reserveRes.json().catch(() => ({}))) as {
        allowed?: boolean;
        code?: string;
        message?: string;
        reservationId?: string;
        reservationToken?: string;
        retryAfterSeconds?: number;
      };

      if (!reserveRes.ok || !reserveData.allowed || !reserveData.reservationId || !reserveData.reservationToken) {
        setError(
          reserveData.message ||
            'Mobile verification is temporarily unavailable. Please use Google or email sign-in.',
        );
        if (reserveData.retryAfterSeconds) {
          setResendCountdown(reserveData.retryAfterSeconds);
        }
        await onStatusRefresh?.();
        return;
      }

      reservationId = reserveData.reservationId;
      reservationToken = reserveData.reservationToken;

      // Step 2: Prepare invisible reCAPTCHA verifier and invoke Firebase Phone Auth
      clearRecaptcha();
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible',
      });
      verifierRef.current = verifier;

      const confirmation =
        mode === 'link' && auth.currentUser
          ? await linkWithPhoneNumber(auth.currentUser, parsed.e164, verifier)
          : await signInWithPhoneNumber(auth, parsed.e164, verifier);

      confirmationRef.current = confirmation;
      setE164Target(parsed.e164);

      // Step 3: Record SMS initiation with the backend (note: initiated by Firebase, not claiming carrier delivery)
      await fetch('/api/auth/mobile/confirm-initiated', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reservationId, reservationToken }),
      }).catch(() => {});

      setOtpCode('');
      setStep('otp');
      setResendCountdown(45);
      setNotice(
        'A 6-digit verification code has been requested via SMS. Enter it below once it arrives.',
      );
      await onStatusRefresh?.();
    } catch (err: unknown) {
      // Release reservation on initiation failure so failed attempts do NOT permanently consume daily quota
      if (reservationId && reservationToken) {
        const errCode = (err as { code?: string })?.code || 'firebase_initiation_failed';
        await fetch('/api/auth/mobile/release', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reservationId,
            reservationToken,
            outcome: 'failed',
            errorCode: errCode,
          }),
        }).catch(() => {});
      }
      clearRecaptcha();
      setError(mapPhoneAuthError(err, mode));
      await onStatusRefresh?.();
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const digits = otpCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter all 6 digits of your verification code.');
      return;
    }
    if (!confirmationRef.current) {
      setError('Your verification session expired. Please request a new code.');
      setStep('phone');
      return;
    }

    setVerifying(true);
    try {
      await confirmationRef.current.confirm(digits);
      setOtpCode('');
      confirmationRef.current = null;
      clearRecaptcha();
      setStep('done');
      setNotice(
        mode === 'link'
          ? 'Your mobile number is now verified and linked to your account.'
          : 'Mobile number verified. Signing you in…',
      );
      await onSuccess?.(e164Target);
    } catch (err: unknown) {
      setError(mapPhoneAuthError(err, mode));
    } finally {
      setVerifying(false);
    }
  };

  const isTemporarilyUnavailable = Boolean(mobileStatus && !mobileStatus.available);

  return (
    <div className="space-y-4">
      {/* Invisible reCAPTCHA mount target */}
      <div id={recaptchaContainerId} className="sr-only" aria-hidden="true" />

      {isTemporarilyUnavailable && mobileStatus && (
        <div
          role="status"
          className="rounded-xl border border-gs-border bg-gs-bg p-3.5 text-xs text-gs-text space-y-1.5"
        >
          <div className="flex items-start gap-2">
            <Clock className="w-4 h-4 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold text-gs-text">Mobile verification temporarily unavailable</p>
              <p className="text-gs-muted leading-relaxed">{mobileStatus.message}</p>
              {(mobileStatus.reasonCode === 'DAILY_QUOTA_EXHAUSTED' ||
                mobileStatus.reasonCode === 'ZERO_COST_SPENDING_LIMIT') && (
                <p className="text-[11px] font-medium text-gs-green tabular-nums">
                  Next daily reset: {formatUtcResetDisplay(mobileStatus.nextResetAtUtc)}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-gs-error-bg border border-gs-border text-gs-error-fg text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="p-3 rounded-xl bg-gs-success-bg border border-gs-border text-gs-success-fg text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words">{notice}</span>
        </div>
      )}

      {step === 'phone' && (
        <form onSubmit={initiateVerification} className="space-y-3.5">
          <div>
            <label
              htmlFor={`mobile-country-${mode}`}
              className="block text-xs font-semibold text-gs-text uppercase tracking-wide mb-1"
            >
              Country or region
            </label>
            <select
              id={`mobile-country-${mode}`}
              value={countryIso}
              disabled={sending || isTemporarilyUnavailable}
              onChange={(e) => {
                setCountryIso(e.target.value);
                setError(null);
              }}
              className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green disabled:opacity-60"
            >
              {PHONE_COUNTRIES.map((c) => (
                <option key={c.iso} value={c.iso}>
                  {c.name} (+{c.dialCode})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`mobile-number-${mode}`}
              className="block text-xs font-semibold text-gs-text uppercase tracking-wide mb-1"
            >
              Mobile number
            </label>
            <div className="flex items-stretch gap-2">
              <span
                aria-hidden="true"
                className="min-h-11 px-3 rounded-xl border border-gs-border bg-gs-bg text-gs-text text-sm font-semibold inline-flex items-center justify-center shrink-0 tabular-nums"
              >
                +{selectedCountry.dialCode}
              </span>
              <div className="relative flex-1 min-w-0">
                <Smartphone
                  className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id={`mobile-number-${mode}`}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  required
                  disabled={sending || isTemporarilyUnavailable}
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    setError(null);
                  }}
                  placeholder={selectedCountry.example}
                  className="w-full min-h-11 pl-9 pr-3 py-2 text-sm border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green disabled:opacity-60 tabular-nums"
                />
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-gs-muted leading-snug flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Your mobile number stays private to your account and is never shown on profiles,
                family trees, or communities.
              </span>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                disabled={sending}
                className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-field transition disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Back</span>
              </button>
            )}
            <button
              type="submit"
              disabled={sending || isTemporarilyUnavailable || !phoneInput.trim()}
              className="flex-1 min-h-11 py-2.5 px-5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              {sending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Requesting code…</span>
                </>
              ) : (
                <span>Send 6-digit SMS code</span>
              )}
            </button>
          </div>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={handleVerifyOtp} className="space-y-3.5">
          <div className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs text-gs-muted flex items-center justify-between gap-2">
            <span className="truncate">
              Code requested for <strong className="text-gs-text tabular-nums">{e164Target}</strong>
            </span>
            <button
              type="button"
              disabled={verifying || sending}
              onClick={() => {
                setStep('phone');
                setOtpCode('');
                setError(null);
                setNotice(null);
              }}
              className="min-h-11 px-2 text-xs font-semibold text-gs-green hover:underline shrink-0"
            >
              Change
            </button>
          </div>

          <div>
            <label
              htmlFor={`mobile-otp-${mode}`}
              className="block text-xs font-semibold text-gs-text uppercase tracking-wide mb-1"
            >
              6-digit verification code
            </label>
            <div className="relative">
              <KeyRound
                className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id={`mobile-otp-${mode}`}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                disabled={verifying}
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="123456"
                className="w-full min-h-11 pl-9 pr-3 py-2 text-base tracking-[0.25em] font-bold border border-gs-border bg-gs-field text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={verifying || otpCode.length !== 6}
            className="w-full min-h-11 py-2.5 px-5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            {verifying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>Verifying code…</span>
              </>
            ) : (
              <span>{mode === 'link' ? 'Verify and link number' : 'Verify and continue'}</span>
            )}
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={sending || verifying || resendCountdown > 0 || isTemporarilyUnavailable}
              onClick={() => void initiateVerification()}
              className="min-h-11 px-2 text-xs font-semibold text-gs-green hover:underline disabled:text-gs-muted disabled:no-underline inline-flex items-center gap-1.5 tabular-nums"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>
                {resendCountdown > 0 ? `Resend code in ${resendCountdown}s` : 'Resend verification code'}
              </span>
            </button>
            {onCancel && (
              <button
                type="button"
                disabled={verifying || sending}
                onClick={onCancel}
                className="min-h-11 px-2 text-xs font-semibold text-gs-muted hover:text-gs-text"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
