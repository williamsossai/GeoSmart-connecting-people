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

function anonymizeFirestorePath(path: string | null | undefined): string {
  if (!path || typeof path !== 'string') return 'account record';
  const segments = path.split('/').filter(Boolean);
  if (segments.length === 0) return 'account record';
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) {
        const prev = segments[idx - 1];
        if (prev === 'users' || prev === 'sharedProfiles' || prev === 'admins') return '{uid}';
        return '{id}';
      }
      return seg;
    })
    .join('/');
}

function scrubPiiFromDiagnostic(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '{email}')
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '{id}')
    .trim();
}

export function formatFirestoreUiError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as {
      error?: unknown;
      operationType?: unknown;
      path?: unknown;
      authInfo?: { email?: unknown; emailVerified?: unknown; userId?: unknown };
    };
    if (parsed && typeof parsed.error === 'string') {
      const lower = parsed.error.toLowerCase();
      if (lower.includes('permission') || lower.includes('insufficient')) {
        const op = typeof parsed.operationType === 'string' ? parsed.operationType : 'update';
        const safePath = anonymizeFirestorePath(typeof parsed.path === 'string' ? parsed.path : null);
        const callerIdx = parsed.error.lastIndexOf('[caller=');
        const rawDiag =
          callerIdx >= 0 && parsed.error.trimEnd().endsWith(']')
            ? parsed.error.trimEnd().slice(callerIdx + 1, -1)
            : '';
        const diagSuffix = rawDiag ? ` [${scrubPiiFromDiagnostic(rawDiag)}]` : '';
        const verifiedFlag =
          parsed.authInfo && typeof parsed.authInfo.emailVerified === 'boolean'
            ? parsed.authInfo.emailVerified
            : undefined;
        const emailText =
          parsed.authInfo && typeof parsed.authInfo.email === 'string' && parsed.authInfo.email
            ? ` (${parsed.authInfo.email})`
            : '';
        const verifyHint =
          verifiedFlag === false
            ? `Your signed-in email${emailText} is not marked as verified yet — verify your email and try again.`
            : `Your signed-in account${emailText} is verified, so this request was blocked by a Firestore security rule.`;
        return `Permission was denied for ${op} on ${safePath}. ${verifyHint}${diagSuffix}`;
      }
      return parsed.error;
    }
  } catch {
    // Not a structured FirestoreErrorInfo JSON string
  }
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return 'Permission was denied for this update by a Firestore security rule. Refresh the page and try again.';
  }
  return raw || fallback;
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
