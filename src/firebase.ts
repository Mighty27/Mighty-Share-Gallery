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

export interface RawUserProfileDoc {
  uid: string;
  displayName: string;
  email: string;
  workspaceId?: string | null;
  role?: 'owner' | 'editor' | 'viewer' | null;
  onboardingCompleted?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export async function getUserProfile(uid: string): Promise<RawUserProfileDoc | null> {
  const cleanUid = uid.trim();
  if (!cleanUid || cleanUid.length > 128 || !UID_PATTERN.test(cleanUid)) {
    return null;
  }
  await auth.authStateReady().catch(() => {});
  if (!auth.currentUser || auth.currentUser.uid !== cleanUid) {
    return null;
  }
  const inFlight = profileSyncQueues.get(cleanUid);
  if (inFlight) {
    await inFlight.catch(() => {});
  }
  const path = `users/${cleanUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', cleanUid));
    if (!snap.exists()) return null;
    return snap.data() as RawUserProfileDoc;
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== cleanUid) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function performEnsureUserProfile(params: {
  uid: string;
  name?: string;
  email?: string;
}): Promise<RawUserProfileDoc | null> {
  const cleanUid = params.uid.trim();
  if (!cleanUid || cleanUid.length > 128 || !UID_PATTERN.test(cleanUid)) {
    return null;
  }
  await auth.authStateReady().catch(() => {});
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== cleanUid) {
    return null;
  }

  const rawEmail = (params.email || fbUser.email || '').trim().toLowerCase().slice(0, 160);
  const safeEmail =
    rawEmail.length >= 3 ? rawEmail : `${cleanUid}@mightyshare.local`.slice(0, 160);
  const fallbackName = safeEmail.split('@')[0] || 'Pengguna';
  const displayName = (
    params.name?.trim() ||
    fbUser.displayName?.trim() ||
    fallbackName
  ).slice(0, 80);

  const path = `users/${cleanUid}`;
  const userRef = doc(db, 'users', cleanUid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    if (!auth.currentUser || auth.currentUser.uid !== cleanUid) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const newProfile = {
      uid: cleanUid,
      displayName,
      email: safeEmail,
      workspaceId: null,
      role: null,
      onboardingCompleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, newProfile);
      const createdSnap = await getDoc(userRef).catch(() => null);
      if (createdSnap && createdSnap.exists()) {
        return createdSnap.data() as RawUserProfileDoc;
      }
      return {
        uid: cleanUid,
        displayName,
        email: safeEmail,
        workspaceId: null,
        role: null,
        onboardingCompleted: false,
      };
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== cleanUid) {
        return null;
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const existing = existingSnap.data() as RawUserProfileDoc;
  if (existing.displayName !== displayName || existing.email !== safeEmail) {
    try {
      await updateDoc(userRef, {
        displayName,
        email: safeEmail,
        updatedAt: serverTimestamp(),
      });
      return { ...existing, displayName, email: safeEmail };
    } catch {
      return existing;
    }
  }
  return existing;
}

export function ensureUserProfileReady(params: {
  uid: string;
  name?: string;
  email?: string;
}): Promise<RawUserProfileDoc | null> {
  const cleanUid = params.uid.trim();
  const prev = profileSyncQueues.get(cleanUid) ?? Promise.resolve();
  let result: RawUserProfileDoc | null = null;
  const next = prev
    .catch(() => {})
    .then(async () => {
      result = await performEnsureUserProfile(params);
    });
  profileSyncQueues.set(cleanUid, next);
  return next.then(() => result);
}

async function performSyncUserProfile(
  firebaseUser: User,
  explicitDisplayName?: string
): Promise<void> {
  const uid = firebaseUser.uid.trim();
  if (!uid || uid.length > 128 || !UID_PATTERN.test(uid)) {
    return;
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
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
    if (!auth.currentUser || auth.currentUser.uid !== uid) {
      return;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return;
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid,
        displayName,
        email: rawEmail,
        workspaceId: null,
        role: null,
        onboardingCompleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        return;
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const existing = existingSnap.data() as RawUserProfileDoc;
  if (existing.displayName !== displayName || existing.email !== rawEmail) {
    try {
      await updateDoc(userRef, {
        displayName,
        email: rawEmail,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        return;
      }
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
