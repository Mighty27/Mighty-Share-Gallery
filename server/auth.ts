import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { db, type FolderRow } from './db.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSigningSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_SECRET;
}

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const projectId = raw.projectId?.trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    return projectId;
  } catch {
    return null;
  }
}

let cachedAdminApp: App | null = null;

function getFirebaseAdminApp(): App | null {
  if (cachedAdminApp) return cachedAdminApp;
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;
  cachedAdminApp = getApps().length ? getApp() : initializeApp({ projectId });
  return cachedAdminApp;
}

export function hashSecret(plain: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifySecret(plain: string, storedHash: string, storedSalt: string): boolean {
  try {
    const derived = crypto.scryptSync(plain, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Scoped HMAC tokens remain dedicated strictly to guest folder PIN unlocks
export type FolderTokenPayload = {
  role: 'folder';
  folderId: string;
  exp: number;
};

export function signToken(payload: FolderTokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyFolderToken(token: string | undefined | null): FolderTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as FolderTokenPayload;
    if (
      !parsed ||
      parsed.role !== 'folder' ||
      typeof parsed.folderId !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export async function getAuthenticatedUser(req: Request): Promise<AuthUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  // Quick structural check: Firebase ID tokens are 3-part JWTs
  if (token.split('.').length !== 3) return null;

  const adminApp = getFirebaseAdminApp();
  if (!adminApp) return null;

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    const rawName = typeof decoded.name === 'string' ? decoded.name.trim() : '';
    const name = rawName || (email ? email.split('@')[0] : '') || 'Pengguna';
    const user: AuthUser = {
      userId: decoded.uid,
      email,
      name: name.slice(0, 80),
      emailVerified: Boolean(decoded.email_verified),
    };

    if (user.emailVerified && user.email) {
      db.prepare(`
        UPDATE folders
        SET owner_id = ?
        WHERE owner_email = ? AND (owner_id IS NULL OR owner_id != ?) AND owner_id LIKE 'usr_%'
      `).run(user.userId, user.email, user.userId);
    }

    return user;
  } catch {
    return null;
  }
}

export async function requireUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Silakan masuk dengan akun Firebase Anda terlebih dahulu.' });
    return;
  }
  req.authUser = user;
  next();
}

export function isFolderOwnerWithUser(user: AuthUser | null, folder: FolderRow): boolean {
  if (!user || !folder.owner_id) return false;
  return folder.owner_id === user.userId;
}

export function canAccessFolderWithUser(
  req: Request,
  folder: FolderRow,
  user: AuthUser | null
): boolean {
  if (folder.is_public === 1) {
    return true;
  }
  if (user && folder.owner_id && user.userId === folder.owner_id) {
    return true;
  }
  const token = extractBearerToken(req);
  const folderPayload = verifyFolderToken(token);
  if (folderPayload && folderPayload.folderId === folder.id) {
    return true;
  }
  return false;
}
