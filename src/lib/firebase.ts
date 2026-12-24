import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Apply Firebase App Check automatically when a reCAPTCHA v3 site key is configured.
const appCheckSiteKey = (import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY || '').trim();
if (appCheckSiteKey && typeof window !== 'undefined') {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('Firebase App Check initialization skipped:', err);
  }
}

function createFirestoreInstance(): Firestore {
  const canUseIndexedDb =
    typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

  if (canUseIndexedDb) {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        },
        firebaseConfig.firestoreDatabaseId,
      );
    } catch {
      // Fall through to memory-cached Firestore with long-polling auto-detection
    }
  }

  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export function hasVerifiedFirebaseIdentity(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  return typeof user.phoneNumber === 'string' && user.phoneNumber.trim().length > 0;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const recentErrorWriteTimestamps = new Map<string, number>();

function inferSafeErrorCode(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  if (typeof code === 'string' && code.trim()) {
    return code.trim().slice(0, 64);
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  const lower = msg.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) return 'permission-denied';
  if (lower.includes('unavailable') || lower.includes('offline')) return 'unavailable';
  if (lower.includes('resource-exhausted') || lower.includes('quota')) return 'resource-exhausted';
  if (lower.includes('not-found')) return 'not-found';
  return 'firestore-error';
}

function inferSafeModuleFromPath(path: string | null): string {
  if (!path) return 'firestore';
  const seg = path.split('/').filter(Boolean)[0] || 'firestore';
  return seg.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'firestore';
}

function recordSafeSystemErrorAsync(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): void {
  try {
    if (!hasVerifiedFirebaseIdentity(auth.currentUser)) return;
    if (path && path.startsWith('systemErrors')) return;
    const code = inferSafeErrorCode(error);
    const mod = inferSafeModuleFromPath(path);
    const throttleKey = `${code}::${operationType}::${mod}`;
    const nowMs = Date.now();
    const lastMs = recentErrorWriteTimestamps.get(throttleKey) || 0;
    if (nowMs - lastMs < 60_000) return;
    recentErrorWriteTimestamps.set(throttleKey, nowMs);

    const errorId = `err_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    void setDoc(doc(db, 'systemErrors', errorId), {
      id: errorId,
      code,
      operationType,
      module: mod,
      createdAt: serverTimestamp(),
    }).catch(() => {
      // Never recurse or block core flows if error telemetry fails
    });
  } catch {
    // Ignore telemetry failures
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  recordSafeSystemErrorAsync(error, operationType, path);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreUiError(error: unknown, fallback: string): string {
  const safeFallback =
    fallback && fallback.trim()
      ? fallback.trim()
      : 'Something went wrong. Check your connection and try again.';

  if (error) {
    console.error('GeoSmart action error:', error);
  }

  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return safeFallback;

  let extractedMessage = raw;
  let emailVerifiedFlag: boolean | undefined;

  try {
    const parsed = JSON.parse(raw) as {
      error?: unknown;
      authInfo?: { emailVerified?: unknown };
    };
    if (parsed && typeof parsed.error === 'string') {
      extractedMessage = parsed.error;
    }
    if (parsed?.authInfo && typeof parsed.authInfo.emailVerified === 'boolean') {
      emailVerifiedFlag = parsed.authInfo.emailVerified;
    }
  } catch {
    // Not structured JSON error info
  }

  const lower = extractedMessage.toLowerCase();

  if (lower.includes('permission') || lower.includes('insufficient')) {
    if (emailVerifiedFlag === false && !hasVerifiedFirebaseIdentity(auth.currentUser)) {
      return 'Please verify your email address or mobile number first, then try again.';
    }
    return "You don't have permission to make that change right now. Refresh the page and try again.";
  }

  if (
    lower.includes('offline') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    return 'Check your internet connection and try again.';
  }

  if (lower.includes('unauthenticated') || lower.includes('sign in')) {
    return 'Please sign in again to continue.';
  }

  return safeFallback;
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  const probe = () => getDocFromServer(doc(db, 'test', 'connection'));

  try {
    await probe();
  } catch (error) {
    const isOfflineError =
      error instanceof Error && error.message.includes('the client is offline');
    if (!isOfflineError) return;

    // Give experimentalAutoDetectLongPolling a brief moment to switch transports
    // before treating the initial offline response as a configuration error.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    try {
      await probe();
    } catch (retryError) {
      if (
        retryError instanceof Error &&
        retryError.message.includes('the client is offline')
      ) {
        console.error('Please check your Firebase configuration.');
      }
    }
  }
}

void testConnection();
