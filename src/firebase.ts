import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';

export const OWNER_EMAIL = 'ytrajesh210@gmail.com';
export const GOOGLE_WEB_CLIENT_ID = '228364738650-d0muit8c1oudrt79jqp72g2mlbppbh26.apps.googleusercontent.com';

export const firebaseConfig = {
  apiKey: 'AIzaSyDxc60ZlokRqDY4tS1q_-j6RrtyeV0lDkI',
  authDomain: 'all-app-f507d.firebaseapp.com',
  projectId: 'all-app-f507d',
  storageBucket: 'all-app-f507d.firebasestorage.app',
  messagingSenderId: '228364738650',
  appId: '1:228364738650:web:90e472c73da4c0c1833863',
  measurementId: 'G-67GBEBXWKP',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
});

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let pendingNativeGoogleReject: ((reason?: unknown) => void) | null = null;

export interface OptimisticGoogleUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  emailVerified: boolean;
}

type OptimisticUserListener = (user: OptimisticGoogleUser | null) => void;
type OptimisticErrorListener = (message: string) => void;

let optimisticUserListener: OptimisticUserListener | null = null;
let optimisticErrorListener: OptimisticErrorListener | null = null;

export function subscribeGoogleOptimisticAuth(
  onUser: OptimisticUserListener,
  onError: OptimisticErrorListener
): () => void {
  optimisticUserListener = onUser;
  optimisticErrorListener = onError;
  return () => {
    if (optimisticUserListener === onUser) optimisticUserListener = null;
    if (optimisticErrorListener === onError) optimisticErrorListener = null;
  };
}

export function prepareNativeGoogleSignIn(): void {
  if (typeof window === 'undefined') return;
  const webClientId = GOOGLE_WEB_CLIENT_ID.trim();
  if (!webClientId) return;
  window.MexiNative?.prepareGoogleSignIn?.(webClientId);
}

function decodeGoogleJwtPayload(idToken: string): OptimisticGoogleUser | null {
  try {
    const parts = idToken.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const payload = JSON.parse(json) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
      email_verified?: boolean;
    };
    if (!payload.sub || !payload.email) return null;
    return {
      uid: `google_${payload.sub}`,
      email: payload.email,
      displayName: payload.name || payload.email.split('@')[0] || 'Member',
      photoURL: typeof payload.picture === 'string' ? payload.picture : '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

function requestNativeGoogleIdToken(webClientId: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (pendingNativeGoogleReject) {
      pendingNativeGoogleReject(new Error('cancelled'));
      pendingNativeGoogleReject = null;
    }

    const cleanup = () => {
      pendingNativeGoogleReject = null;
      if (typeof window !== 'undefined') {
        delete window.__mexiResolveGoogleAuth;
      }
    };

    pendingNativeGoogleReject = (err: unknown) => {
      cleanup();
      reject(err);
    };

    window.__mexiResolveGoogleAuth = (idToken: string | null, errorMsg: string | null) => {
      cleanup();
      if (idToken) {
        resolve(idToken);
        return;
      }
      reject(new Error(errorMsg || 'cancelled'));
    };

    window.MexiNative?.startGoogleSignIn?.(webClientId);
  });
}

export function isOwnerUser(user: User | null | undefined): boolean {
  if (!user || !user.email) return false;
  return user.email.trim().toLowerCase() === OWNER_EMAIL && user.emailVerified !== false;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  return credential.user;
}

export async function registerWithEmail(
  displayName: string,
  email: string,
  password: string
): Promise<User> {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim();
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName });
  }
  return credential.user;
}

export async function signInWithGoogleAccount(): Promise<User | null> {
  if (typeof window !== 'undefined' && typeof window.MexiNative?.startGoogleSignIn === 'function') {
    const webClientId = GOOGLE_WEB_CLIENT_ID.trim();
    if (!webClientId) {
      const err = new Error('Missing Google Web Client ID');
      (err as { code?: string }).code = 'auth/missing-web-client-id';
      throw err;
    }
    const idToken = await requestNativeGoogleIdToken(webClientId);
    const credential = GoogleAuthProvider.credential(idToken);
    const decoded = decodeGoogleJwtPayload(idToken);

    if (decoded && optimisticUserListener) {
      optimisticUserListener(decoded);
      void signInWithCredential(auth, credential).catch((err) => {
        optimisticUserListener?.(null);
        const msg = formatAuthError(err) || 'Google Sign-In failed. Please try again.';
        optimisticErrorListener?.(msg);
      });
      return null;
    }

    const result = await signInWithCredential(auth, credential);
    return result.user;
  }

  const isAndroidWebView = typeof window !== 'undefined' && Boolean(window.MexiNative);
  if (isAndroidWebView) {
    await signInWithRedirect(auth, googleProvider);
    return null;
  }

  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function resolveGoogleRedirectSignIn(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth);
    return res?.user ?? null;
  } catch {
    return null;
  }
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export function formatAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  const rawOriginal = error instanceof Error ? error.message : String(error || '');
  const rawMessage = rawOriginal.toLowerCase().trim();
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (
    rawMessage === 'user_cancelled' ||
    rawMessage === 'cancelled' ||
    rawMessage === 'activity is cancelled by the user.'
  ) {
    return '';
  }

  if (code === 'auth/missing-web-client-id' || rawMessage.includes('missing_web_client_id')) {
    return 'Add your Firebase Web Client ID in src/firebase.ts (Authentication → Google → Web SDK configuration).';
  }

  if (rawMessage.startsWith('gms_error:')) {
    const codeMatch = rawOriginal.match(/gms_error:([^|:]+)/i);
    const shaMatch = rawOriginal.match(/sha1=([^|]+)/i);
    const gmsCode = codeMatch?.[1] || 'unknown';
    const apkSha1 = shaMatch?.[1] || 'unknown';

    if (gmsCode === '12501') {
      return '';
    }
    if (gmsCode === '10') {
      return `SHA-1 mismatch (Code 10). APK SHA-1: ${apkSha1} — add this exact SHA-1 to com.pocketdeck.app in Firebase Console.`;
    }
    if (gmsCode === '12500') {
      return `Firebase Google config incomplete (Code 12500). Set Support email in Project Settings & save SHA-1: ${apkSha1}`;
    }
    if (gmsCode === '7') {
      return 'Network error during Google Sign-In (Code 7). Check connection and try again.';
    }
    return `Google Sign-In failed (Code ${gmsCode}). APK SHA-1: ${apkSha1} — make sure this SHA-1 + Support email are saved in Firebase Console.`;
  }

  if (rawMessage.includes('no credentials available') || rawMessage.includes('cannot find a matching credential')) {
    return `Google Sign-In failed (${rawOriginal}). Check Firebase Project Settings → SHA-1 & Support email.`;
  }

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Try again or create an account.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Tap Sign In instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/operation-not-allowed':
      return 'Enable Google & Email/Password sign-in in Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/unauthorized-domain':
      return `Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    case 'auth/popup-closed-by-user':
      return '';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return `Authentication failed${code ? ` (${code})` : ''}. Check Firebase Sign-in settings and connection.`;
  }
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
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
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

export async function testFirestoreConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch {
    // Firestore listener handles offline caching and live reconnects automatically.
  }
}
