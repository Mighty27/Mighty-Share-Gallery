import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export const firebaseProjectInfo = {
  projectId: firebaseConfig.projectId || '',
  databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
  configured: Boolean(
    firebaseConfig.projectId &&
      firebaseConfig.projectId !== 'remixed-project-id' &&
      firebaseConfig.apiKey
  ),
};

export async function checkFirestoreHealth(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = performance.now();
  try {
    const uid = auth.currentUser?.uid;
    if (uid) {
      await getDocFromServer(doc(db, 'users', uid));
    }
    return { ok: true, latencyMs: Math.round(performance.now() - start) };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      error: msg.includes('offline') ? 'Klien sedang offline.' : msg,
    };
  }
}

const UID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const profileSyncQueues = new Map<string, Promise<void>>();

async function performSyncUserProfile(
  firebaseUser: User,
  explicitDisplayName?: string
): Promise<void> {
  const uid = firebaseUser.uid.trim();
  if (!uid || uid.length > 128 || !UID_PATTERN.test(uid)) {
    return;
  }

  const rawEmail = (firebaseUser.email || '').trim().toLowerCase();
  if (rawEmail.length < 3 || rawEmail.length > 160) {
    return;
  }

  const fallbackName = rawEmail.split('@')[0] || 'Pengguna';
  const displayName = (
    explicitDisplayName?.trim() ||
    firebaseUser.displayName?.trim() ||
    fallbackName
  ).slice(0, 80);

  const path = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        displayName,
        email: rawEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const existing = existingSnap.data() as {
    displayName?: string;
    email?: string;
  };
  if (existing.displayName !== displayName || existing.email !== rawEmail) {
    try {
      await updateDoc(userRef, {
        displayName,
        email: rawEmail,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export function syncUserProfileToFirestore(
  firebaseUser: User,
  explicitDisplayName?: string
): Promise<void> {
  const uid = firebaseUser.uid.trim();
  const prev = profileSyncQueues.get(uid) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() => performSyncUserProfile(firebaseUser, explicitDisplayName));
  profileSyncQueues.set(uid, next);
  return next;
}
