import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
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
    if (emailVerifiedFlag === false) {
      return 'Please verify your email address first, then try again.';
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
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
