import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  auth,
  formatFirestoreUiError,
  googleAuthProvider,
  hasVerifiedFirebaseIdentity,
} from '../lib/firebase.ts';
import {
  ensureUserDocumentFs,
  getUserOverviewFs,
  shouldTriggerWelcomeEmailFs,
} from '../lib/firestore-repo.ts';
import type { GeoSmartOverview } from '../types.ts';
import { getOfflineOverview, saveOfflineOverview, setOfflineUserScope } from '../lib/offline-vault.ts';

export interface AppAuthUser {
  uid: string;
  email: string | null;
  phoneNumber?: string | null;
  displayName: string | null;
  photoURL?: string | null;
  emailVerified?: boolean;
  getIdToken?: () => Promise<string>;
}

interface AuthContextType {
  currentUser: AppAuthUser | User | null;
  idToken: string | null;
  loading: boolean;
  emailVerificationRequired: boolean;
  serviceError: string | null;
  userOverview: GeoSmartOverview | null;
  refreshOverview: () => Promise<void>;
  refreshAuthSession: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, name?: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  checkVerification: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const LEGACY_SESSION_KEY = 'geosmart_session';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<AppAuthUser | User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [userOverview, setUserOverview] = useState<GeoSmartOverview | null>(null);
  const welcomeEmailCheckedRef = useRef<Set<string>>(new Set());

  const triggerWelcomeEmailIfEligible = async (user: User): Promise<void> => {
    if (!user.emailVerified || !navigator.onLine) return;
    if (welcomeEmailCheckedRef.current.has(user.uid)) return;
    welcomeEmailCheckedRef.current.add(user.uid);
    try {
      const eligible = await shouldTriggerWelcomeEmailFs(user.uid);
      if (!eligible) return;
      const token = await user.getIdToken();
      const response = await fetch('/api/auth/welcome-email', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        console.warn('Welcome email request returned non-OK status:', response.status, body?.status || '');
      }
    } catch (err) {
      console.warn('Welcome email request failed (will retry on next verified session):', err);
    }
  };

  const loadVerifiedUserOverview = async (
    user: User,
    options?: { hasCachedOverview?: boolean },
  ): Promise<boolean> => {
    try {
      const ensuredDoc = await ensureUserDocumentFs(user);
      void triggerWelcomeEmailIfEligible(user);
      const data = await getUserOverviewFs(user.uid, ensuredDoc);
      setServiceError(null);
      setUserOverview(data);
      void saveOfflineOverview(user.uid, data);
      return true;
    } catch (err) {
      console.error('Failed to load Firestore user overview:', err);
      if (options?.hasCachedOverview) {
        return true;
      }
      const offlineOverview = await getOfflineOverview<GeoSmartOverview>(user.uid);
      if (offlineOverview && !navigator.onLine) {
        setUserOverview(offlineOverview);
        setServiceError(null);
        return true;
      }
      const message = formatFirestoreUiError(
        err,
        'Your account is signed in, but GeoSmart could not load your details. Check your connection and try again.',
      );
      setServiceError(message);
      return false;
    }
  };

  const refreshOverview = async () => {
    const fbUser = auth.currentUser;
    if (fbUser && hasVerifiedFirebaseIdentity(fbUser)) {
      setServiceError(null);
      await loadVerifiedUserOverview(fbUser);
    }
  };

  const refreshAuthSession = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    await fbUser.reload();
    const token = await fbUser.getIdToken(true);
    setCurrentUser({
      uid: fbUser.uid,
      email: fbUser.email,
      phoneNumber: fbUser.phoneNumber,
      displayName: fbUser.displayName,
      photoURL: fbUser.photoURL,
      emailVerified: fbUser.emailVerified,
      getIdToken: () => fbUser.getIdToken(),
    });
    setIdToken(token);
    if (hasVerifiedFirebaseIdentity(fbUser)) {
      setEmailVerificationRequired(false);
      await loadVerifiedUserOverview(fbUser);
    }
  };

  useEffect(() => {
    localStorage.removeItem(LEGACY_SESSION_KEY);
    let authRunId = 0;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const runId = ++authRunId;
      if (user) {
        setOfflineUserScope(user.uid);
        setCurrentUser(user);

        if (!hasVerifiedFirebaseIdentity(user)) {
          setEmailVerificationRequired(true);
          setIdToken(null);
          setUserOverview(null);
          setServiceError(null);
          setLoading(false);
          return;
        }

        setEmailVerificationRequired(false);

        // Hydrate immediately from the encrypted local snapshot so returning users
        // enter the app right away while live Firestore data refreshes in the background.
        const cachedOverview = await getOfflineOverview<GeoSmartOverview>(user.uid);
        if (runId !== authRunId) return;

        if (cachedOverview) {
          setUserOverview(cachedOverview);
          setServiceError(null);
          setLoading(false);
          void user
            .getIdToken()
            .then((token) => {
              if (runId === authRunId) setIdToken(token);
            })
            .catch(() => undefined);
          void loadVerifiedUserOverview(user, { hasCachedOverview: true });
          return;
        }

        try {
          const tokenPromise = user
            .getIdToken()
            .then((token) => {
              if (runId === authRunId) setIdToken(token);
            })
            .catch((error) => {
              console.warn('Could not prefetch auth ID token:', error);
            });
          await Promise.all([tokenPromise, loadVerifiedUserOverview(user)]);
        } catch (error) {
          console.error('Error initializing signed-in user session:', error);
          const offlineOverview = await getOfflineOverview<GeoSmartOverview>(user.uid);
          if (runId !== authRunId) return;
          if (offlineOverview) {
            setUserOverview(offlineOverview);
            setServiceError(null);
          } else {
            setServiceError('Your account is signed in, but GeoSmart could not verify your session. Reconnect and try again.');
          }
        }
        if (runId === authRunId) {
          setLoading(false);
        }
      } else {
        setOfflineUserScope(null);
        setCurrentUser(null);
        setIdToken(null);
        setEmailVerificationRequired(false);
        setUserOverview(null);
        setServiceError(null);
        setLoading(false);
      }
    });

    return () => {
      authRunId += 1;
      unsubscribe();
    };
  }, []);

  const handleSignInWithGoogle = async () => {
    await signInWithPopup(auth, googleAuthProvider);
  };

  const handleSignInWithEmail = async (email: string, pass: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);
    if (!cred.user.emailVerified) {
      setEmailVerificationRequired(true);
    }
  };

  const handleSignUpWithEmail = async (email: string, pass: string, name?: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), pass);
    if (name?.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    if (!cred.user.emailVerified) {
      await sendEmailVerification(cred.user);
      setEmailVerificationRequired(true);
    }
  };

  const handleResetPassword = async (email: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      throw new Error('Enter your email address first so we can send a password reset link.');
    }
    await sendPasswordResetEmail(auth, cleanEmail);
  };

  const handleResendVerificationEmail = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      throw new Error('Please sign in first.');
    }
    await sendEmailVerification(fbUser);
  };

  const handleCheckVerification = async (): Promise<boolean> => {
    const fbUser = auth.currentUser;
    if (!fbUser) return false;
    await fbUser.reload();
    if (fbUser.emailVerified) {
      const token = await fbUser.getIdToken(true);
      setCurrentUser(fbUser);
      setIdToken(token);
      setEmailVerificationRequired(false);
      await loadVerifiedUserOverview(fbUser);
      return true;
    }
    return false;
  };

  const handleSignOut = async () => {
    localStorage.removeItem(LEGACY_SESSION_KEY);
    welcomeEmailCheckedRef.current.clear();
    setCurrentUser(null);
    setOfflineUserScope(null);
    setIdToken(null);
    setEmailVerificationRequired(false);
    setUserOverview(null);
    setServiceError(null);
    try {
      await fbSignOut(auth);
    } catch (err) {
      console.warn('Firebase signout skipped:', err);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        idToken,
        loading,
        emailVerificationRequired,
        serviceError,
        userOverview,
        refreshOverview,
        refreshAuthSession,
        signInWithGoogle: handleSignInWithGoogle,
        signInWithEmail: handleSignInWithEmail,
        signUpWithEmail: handleSignUpWithEmail,
        resetPassword: handleResetPassword,
        resendVerificationEmail: handleResendVerificationEmail,
        checkVerification: handleCheckVerification,
        signOut: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
