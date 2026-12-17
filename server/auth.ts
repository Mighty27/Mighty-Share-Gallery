import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, type FolderRow, type UserRow } from './db.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getSigningSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_SECRET;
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

export type TokenPayload =
  | { role: 'user'; userId: string; email: string; name: string; exp: number }
  | { role: 'folder'; folderId: string; exp: number };

export function signToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string | undefined | null): TokenPayload | null {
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
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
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

export interface AuthenticatedRequest extends Request {
  authUser?: {
    userId: string;
    email: string;
    name: string;
  };
}

export function getAuthenticatedUser(req: Request): {
  userId: string;
  email: string;
  name: string;
} | null {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.role !== 'user') return null;
  return {
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
  };
}

export function requireUser(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Silakan masuk dengan akun Anda terlebih dahulu.' });
    return;
  }
  req.authUser = user;
  next();
}

export function findUserByEmail(email: string): UserRow | undefined {
  const normalized = email.trim().toLowerCase();
  return db.prepare('SELECT * FROM users WHERE email = ?').get(normalized) as unknown as
    | UserRow
    | undefined;
}

export function createUserAccount(
  email: string,
  name: string,
  password: string
): UserRow {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = name.trim().slice(0, 60) || normalizedEmail.split('@')[0] || 'Pengguna';
  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const { hash, salt } = hashSecret(password);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, password_salt, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, normalizedEmail, cleanName, hash, salt, now);

  return {
    id,
    email: normalizedEmail,
    name: cleanName,
    password_hash: hash,
    password_salt: salt,
    created_at: now,
  };
}

export function isFolderOwner(req: Request, folder: FolderRow): boolean {
  const user = getAuthenticatedUser(req);
  if (!user || !folder.owner_id) return false;
  return folder.owner_id === user.userId;
}

export function canAccessFolder(req: Request, folder: FolderRow): boolean {
  if (folder.is_public === 1) {
    return true;
  }
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  if (!payload) return false;

  // Owner of this specific folder has access to manage/view it
  if (payload.role === 'user' && folder.owner_id && payload.userId === folder.owner_id) {
    return true;
  }
  // Visitor who unlocked this exact folder with its PIN
  if (payload.role === 'folder' && payload.folderId === folder.id) {
    return true;
  }
  return false;
}
