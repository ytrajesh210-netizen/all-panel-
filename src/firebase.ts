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

  if (rawMessage.startsWith('gms_error:10:') || rawMessage.includes('developer') || rawMessage.includes('10:')) {
    return 'SHA-1 mismatch (Error 10): Add com.pocketdeck.app + SHA-1 68:72:EC:A5:67:EB:99:30:FB:94:4F:9C:71:04:A8:9D:6C:48:C0:92 in Firebase Console → Project Settings.';
  }

  if (rawMessage.startsWith('gms_error:12500:')) {
    return 'Google Sign-In config incomplete (Error 12500): Set Support email & save SHA-1 in Firebase Console → Project Settings.';
  }

  if (rawMessage.startsWith('gms_error:7:')) {
    return 'Network error during Google Sign-In. Check internet connection and try again.';
  }

  if (rawMessage.startsWith('gms_error:') || rawMessage.includes('no credentials available') || rawMessage.includes('cannot find a matching credential')) {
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
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return 'Authentication failed. Check Firebase Sign-in settings and connection.';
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
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
