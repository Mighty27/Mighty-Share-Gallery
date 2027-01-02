import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { db, type FolderRow, type PhotoRow } from './server/db.ts';
import {
  canAccessFolderWithUser,
  extractBearerToken,
  getAuthenticatedUser,
  hashSecret,
  isFolderOwnerWithUser,
  requireUser,
  signToken,
  verifyFolderToken,
  verifySecret,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { convertImageToFullQualityJpg, detectRawFormat } from './server/converter.ts';
import {
  fetchFromTelegram,
  fetchTelegramThumbnail,
  getTelegramBotStatus,
  resizeToThumbnailBuffer,
  resolveSafeStoragePath,
  storeConvertedPhoto,
  type TelegramCredentialsOverride,
} from './server/telegram.ts';
import { completeProgressJob, emitProgress, subscribeProgress } from './server/progress.ts';
import { handleOnboardingTeamAndManagedBotRoutes } from './server/serverlessApi.ts';
import { getManagerBotConfig, unsealPayload, type SealedPayload } from './server/workspaceBotService.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

const UPLOAD_TMP_DIR = path.join(os.tmpdir(), 'mightyshare-uploads');
fs.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_TMP_DIR),
    filename: (_req, file, cb) => {
      const safeExt = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB per RAW file
    files: 100,
  },
});

const singleConvertUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024,
    files: 1,
  },
});

const telegramDirectUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024,
    files: 2,
  },
});

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return base || `folder-${crypto.randomBytes(3).toString('hex')}`;
}

function sanitizePhotoDto(row: PhotoRow) {
  let exif = {};
  if (row.exif_json) {
    try {
      exif = JSON.parse(row.exif_json);
    } catch {
      exif = {};
    }
  }
  return {
    id: row.id,
    folderId: row.folder_id,
    title: row.title,
    originalFilename: row.original_filename,
    originalFormat: row.original_format,
    wasRaw: Boolean(row.was_raw),
    fileSize: row.file_size,
    width: row.width,
    height: row.height,
    storageProvider: row.storage_provider,
    metadataPreserved: Boolean(row.metadata_preserved),
    exif,
    createdAt: row.created_at,
  };
}

function cleanDownloadFilename(originalFilename: string, title: string): string {
  const base = path.parse(originalFilename).name || title || 'photo';
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return `${safe || 'photo'}.jpg`;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, runtime: 'node' });
});

// Auth & system status
app.get('/api/auth/status', async (req, res) => {
  const authUser = await getAuthenticatedUser(req);
  const folderPayload = !authUser ? verifyFolderToken(extractBearerToken(req)) : null;
  const telegram = await getTelegramBotStatus();
  const manager = getManagerBotConfig();

  res.json({
    role: authUser ? 'user' : folderPayload ? 'folder' : null,
    user: authUser
      ? { id: authUser.userId, email: authUser.email, name: authUser.name }
      : null,
    unlockedFolderId: folderPayload ? folderPayload.folderId : null,
    runtime: 'node',
    telegram,
    managerBot: {
      configured: manager.configured,
      username: manager.username || null,
    },
  });
});

// Bridge onboarding, team invite/join, and Telegram Managed Bots routes to shared serverless handler
app.use(async (req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }
  const routePath = req.path.replace(/^\/api/, '') || '/';
  const handledPaths = [
    '/onboarding/create-workspace',
    '/teams/invite',
    '/teams/join',
    '/teams/members',
    '/telegram/pair-init',
    '/telegram/manager-webhook',
    '/telegram/pair-status',
    '/telegram/manual-connect',
    '/telegram/detect-chat',
    '/telegram/verify',
  ];
  const matches = handledPaths.some((p) => routePath === p || routePath.startsWith(`${p}/`));
  if (!matches) {
    next();
    return;
  }

  try {
    const fullUrl = `${req.protocol}://${req.get('host') || 'localhost'}${req.originalUrl}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v) && v.length > 0) headers.set(k, v.join(', '));
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const bodyText = hasBody && req.body && Object.keys(req.body).length > 0
      ? JSON.stringify(req.body)
      : undefined;

    const webReq = new Request(fullUrl, {
      method: req.method,
      headers,
      body: bodyText,
    });
    const webRes = await handleOnboardingTeamAndManagedBotRoutes(webReq, routePath, 'node');
    if (!webRes) {
      next();
      return;
    }
    res.status(webRes.status);
    webRes.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal memproses permintaan API.',
    });
  }
});

// List all discoverable folders (never exposes PIN hashes or private photo IDs)
app.get('/api/folders', async (req, res) => {
  const authUser = await getAuthenticatedUser(req);
  const rows = db
    .prepare('SELECT * FROM folders ORDER BY is_public DESC, created_at DESC')
    .all() as unknown as FolderRow[];

  const countStmt = db.prepare('SELECT COUNT(*) as total FROM photos WHERE folder_id = ?');
  const coverStmt = db.prepare(
    'SELECT id FROM photos WHERE folder_id = ? ORDER BY created_at DESC LIMIT 1'
  );

  const folders = rows.map((f) => {
    const unlocked = canAccessFolderWithUser(req, f, authUser);
    const isOwner = isFolderOwnerWithUser(authUser, f);
    const countRow = countStmt.get(f.id) as { total: number };
    const coverRow = unlocked ? (coverStmt.get(f.id) as { id: string } | undefined) : undefined;
    return {
      id: f.id,
      slug: f.slug,
      name: f.name,
      description: f.description,
      isPublic: Boolean(f.is_public),
      unlocked,
      isOwner,
      ownerEmail: f.owner_email ?? null,
      photoCount: countRow.total,
      coverPhotoId: coverRow?.id ?? null,
      createdAt: f.created_at,
    };
  });

  res.json({ folders });
});

// Dedicated endpoint: folders owned by the currently signed-in account
app.get('/api/my/folders', requireUser, (req: AuthenticatedRequest, res) => {
  const userId = req.authUser!.userId;
  const rows = db
    .prepare('SELECT * FROM folders WHERE owner_id = ? ORDER BY created_at DESC')
    .all(userId) as unknown as FolderRow[];

  const statsStmt = db.prepare(
    'SELECT COUNT(*) as total, COALESCE(SUM(file_size), 0) as totalBytes, COALESCE(SUM(was_raw), 0) as rawCount FROM photos WHERE folder_id = ?'
  );
  const coverStmt = db.prepare(
    'SELECT id FROM photos WHERE folder_id = ? ORDER BY created_at DESC LIMIT 1'
  );

  const folders = rows.map((f) => {
    const stats = statsStmt.get(f.id) as {
      total: number;
      totalBytes: number;
      rawCount: number;
    };
    const coverRow = coverStmt.get(f.id) as { id: string } | undefined;
    return {
      id: f.id,
      slug: f.slug,
      name: f.name,
      description: f.description,
      isPublic: Boolean(f.is_public),
      unlocked: true,
      isOwner: true,
      ownerEmail: f.owner_email ?? req.authUser!.email,
      photoCount: stats.total,
      totalBytes: stats.totalBytes,
      rawCount: stats.rawCount,
      coverPhotoId: coverRow?.id ?? null,
      createdAt: f.created_at,
    };
  });

  res.json({ folders });
});

// Lookup single folder by slug (for direct share links)
app.get('/api/folders/by-slug/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim();
  const folder = db
    .prepare('SELECT * FROM folders WHERE slug = ?')
    .get(slug) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }

  const authUser = await getAuthenticatedUser(req);
  const unlocked = canAccessFolderWithUser(req, folder, authUser);
  const isOwner = isFolderOwnerWithUser(authUser, folder);
  const countRow = db
    .prepare('SELECT COUNT(*) as total FROM photos WHERE folder_id = ?')
    .get(folder.id) as { total: number };

  res.json({
    folder: {
      id: folder.id,
      slug: folder.slug,
      name: folder.name,
      description: folder.description,
      isPublic: Boolean(folder.is_public),
      unlocked,
      isOwner,
      ownerEmail: folder.owner_email ?? null,
      photoCount: countRow.total,
      createdAt: folder.created_at,
    },
  });
});

// Create folder (owned strictly by signed-in user)
app.post('/api/folders', requireUser, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const isPublic = req.body?.isPublic === true || req.body?.isPublic === 1;
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

  if (name.length < 2 || name.length > 80) {
    res.status(400).json({ error: 'Nama folder harus 2 hingga 80 karakter.' });
    return;
  }

  if (!isPublic && (pin.length < 4 || pin.length > 12)) {
    res.status(400).json({ error: 'Folder privat wajib memiliki PIN 4 hingga 12 karakter.' });
    return;
  }

  const id = `fld_${crypto.randomBytes(6).toString('hex')}`;
  let slug = slugify(name);
  const existing = db.prepare('SELECT id FROM folders WHERE slug = ?').get(slug);
  if (existing) {
    slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const pinCreds = !isPublic ? hashSecret(pin) : null;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO folders (id, slug, name, description, is_public, pin_hash, pin_salt, owner_id, owner_email, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    slug,
    name,
    description.slice(0, 300),
    isPublic ? 1 : 0,
    pinCreds?.hash ?? null,
    pinCreds?.salt ?? null,
    user.userId,
    user.email,
    now
  );

  res.status(201).json({
    folder: {
      id,
      slug,
      name,
      description: description.slice(0, 300),
      isPublic,
      unlocked: true,
      isOwner: true,
      ownerEmail: user.email,
      photoCount: 0,
      totalBytes: 0,
      rawCount: 0,
      coverPhotoId: null,
      createdAt: now,
    },
  });
});

// Update folder PIN or visibility (owner only)
app.patch('/api/folders/:id', requireUser, (req: AuthenticatedRequest, res) => {
  const folderId = String(req.params.id || '');
  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }
  if (folder.owner_id !== req.authUser!.userId) {
    res.status(403).json({ error: 'Anda hanya dapat mengelola folder milik akun Anda sendiri.' });
    return;
  }

  const name =
    typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
      ? req.body.name.trim().slice(0, 80)
      : folder.name;
  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 300)
      : folder.description;
  const isPublic =
    typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : Boolean(folder.is_public);
  const newPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

  let pinHash = folder.pin_hash;
  let pinSalt = folder.pin_salt;

  if (isPublic) {
    pinHash = null;
    pinSalt = null;
  } else if (newPin.length > 0) {
    if (newPin.length < 4 || newPin.length > 12) {
      res.status(400).json({ error: 'PIN folder harus 4 hingga 12 karakter.' });
      return;
    }
    const creds = hashSecret(newPin);
    pinHash = creds.hash;
    pinSalt = creds.salt;
  } else if (!pinHash || !pinSalt) {
    res.status(400).json({ error: 'Masukkan PIN untuk mengunci folder privat.' });
    return;
  }

  db.prepare(`
    UPDATE folders
    SET name = ?, description = ?, is_public = ?, pin_hash = ?, pin_salt = ?
    WHERE id = ?
  `).run(name, description, isPublic ? 1 : 0, pinHash, pinSalt, folderId);

  res.json({ ok: true });
});

// Delete folder (owner only)
app.delete('/api/folders/:id', requireUser, (req: AuthenticatedRequest, res) => {
  const folderId = String(req.params.id || '');
  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }
  if (folder.owner_id !== req.authUser!.userId) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus folder milik akun Anda sendiri.' });
    return;
  }

  const photos = db
    .prepare('SELECT * FROM photos WHERE folder_id = ?')
    .all(folderId) as unknown as PhotoRow[];

  for (const p of photos) {
    if (p.storage_provider === 'local' && p.local_path) {
      const abs = resolveSafeStoragePath(p.local_path);
      if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
    }
    if (p.storage_provider !== 'showcase' && p.preview_path) {
      const absPrev = resolveSafeStoragePath(p.preview_path);
      if (absPrev && fs.existsSync(absPrev)) fs.unlinkSync(absPrev);
    }
  }

  db.prepare('DELETE FROM folders WHERE id = ?').run(folderId);
  res.json({ ok: true });
});

// Unlock a specific PIN-protected folder (returns strictly folder-scoped token)
app.post('/api/folders/:id/unlock', (req, res) => {
  const folderId = String(req.params.id || '');
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }

  if (folder.is_public === 1) {
    res.json({
      token: null,
      folderId: folder.id,
      isPublic: true,
    });
    return;
  }

  if (!pin || !folder.pin_hash || !folder.pin_salt) {
    res.status(401).json({ error: 'PIN salah atau tidak valid.' });
    return;
  }

  if (!verifySecret(pin, folder.pin_hash, folder.pin_salt)) {
    res.status(401).json({ error: 'PIN folder salah. Akses ditolak.' });
    return;
  }

  // Token scoped strictly to this exact folderId only
  const token = signToken({
    role: 'folder',
    folderId: folder.id,
    exp: Date.now() + 6 * 60 * 60 * 1000,
  });

  res.json({
    token,
    folderId: folder.id,
    folderName: folder.name,
  });
});

// Get public photos across all public folders
app.get('/api/photos/public', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT p.*
      FROM photos p
      JOIN folders f ON p.folder_id = f.id
      WHERE f.is_public = 1
      ORDER BY p.created_at DESC
    `)
    .all() as unknown as PhotoRow[];

  res.json({ photos: rows.map(sanitizePhotoDto) });
});

// Get photos inside a specific folder (strict isolation check)
app.get('/api/folders/:id/photos', async (req, res) => {
  const folderId = String(req.params.id || '');
  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }

  const authUser = await getAuthenticatedUser(req);
  if (!canAccessFolderWithUser(req, folder, authUser)) {
    res.status(403).json({ error: 'Folder ini terkunci PIN. Masukkan PIN folder terlebih dahulu.' });
    return;
  }

  const rows = db
    .prepare('SELECT * FROM photos WHERE folder_id = ? ORDER BY created_at DESC')
    .all(folderId) as unknown as PhotoRow[];

  res.json({
    folder: {
      id: folder.id,
      slug: folder.slug,
      name: folder.name,
      description: folder.description,
      isPublic: Boolean(folder.is_public),
      unlocked: true,
      isOwner: isFolderOwnerWithUser(authUser, folder),
    },
    photos: rows.map(sanitizePhotoDto),
  });
});

// View photo preview (strictly enforces folder isolation)
app.get('/api/photos/:id/view', async (req, res) => {
  const photoId = String(req.params.id || '');
  const photo = db
    .prepare('SELECT * FROM photos WHERE id = ?')
    .get(photoId) as unknown as PhotoRow | undefined;

  if (!photo) {
    res.status(404).json({ error: 'Foto tidak ditemukan.' });
    return;
  }

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(photo.folder_id) as unknown as FolderRow | undefined;

  const authUser = await getAuthenticatedUser(req);
  if (!folder || !canAccessFolderWithUser(req, folder, authUser)) {
    res.status(403).json({ error: 'Akses ditolak. Foto berada dalam folder terkunci PIN.' });
    return;
  }

  if (photo.preview_path) {
    const absPrev = resolveSafeStoragePath(photo.preview_path);
    if (absPrev && fs.existsSync(absPrev)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', folder.is_public ? 'public, max-age=3600' : 'private, no-store');
      res.sendFile(absPrev);
      return;
    }
  }

  if (photo.storage_provider === 'telegram' && photo.telegram_file_id) {
    try {
      const buf = await fetchFromTelegram(photo.telegram_file_id);
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buf);
      return;
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat foto dari Telegram.',
      });
      return;
    }
  }

  if (photo.local_path) {
    const absLocal = resolveSafeStoragePath(photo.local_path);
    if (absLocal && fs.existsSync(absLocal)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.sendFile(absLocal);
      return;
    }
  }

  res.status(404).json({ error: 'Berkas foto tidak tersedia.' });
});

// Download full-quality JPG with original EXIF metadata preserved
app.get('/api/photos/:id/download', async (req, res) => {
  const photoId = String(req.params.id || '');
  const photo = db
    .prepare('SELECT * FROM photos WHERE id = ?')
    .get(photoId) as unknown as PhotoRow | undefined;

  if (!photo) {
    res.status(404).json({ error: 'Foto tidak ditemukan.' });
    return;
  }

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(photo.folder_id) as unknown as FolderRow | undefined;

  const authUser = await getAuthenticatedUser(req);
  if (!folder || !canAccessFolderWithUser(req, folder, authUser)) {
    res.status(403).json({ error: 'Akses ditolak. Masukkan PIN folder untuk mengunduh foto ini.' });
    return;
  }

  const downloadName = cleanDownloadFilename(photo.original_filename, photo.title);

  if (photo.storage_provider === 'telegram' && photo.telegram_file_id) {
    try {
      const buf = await fetchFromTelegram(photo.telegram_file_id);
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
      return;
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengunduh foto dari Telegram.',
      });
      return;
    }
  }

  if (photo.local_path) {
    const absLocal = resolveSafeStoragePath(photo.local_path);
    if (absLocal && fs.existsSync(absLocal)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.sendFile(absLocal);
      return;
    }
  }

  res.status(404).json({ error: 'Berkas asli tidak ditemukan.' });
});

// Delete photo (folder owner only)
app.delete('/api/photos/:id', requireUser, (req: AuthenticatedRequest, res) => {
  const photoId = String(req.params.id || '');
  const photo = db
    .prepare('SELECT * FROM photos WHERE id = ?')
    .get(photoId) as unknown as PhotoRow | undefined;

  if (!photo) {
    res.status(404).json({ error: 'Foto tidak ditemukan.' });
    return;
  }

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(photo.folder_id) as unknown as FolderRow | undefined;

  if (!folder || folder.owner_id !== req.authUser!.userId) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus foto di dalam folder akun Anda.' });
    return;
  }

  if (photo.storage_provider === 'local' && photo.local_path) {
    const abs = resolveSafeStoragePath(photo.local_path);
    if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
  }
  if (photo.storage_provider !== 'showcase' && photo.preview_path) {
    const absPrev = resolveSafeStoragePath(photo.preview_path);
    if (absPrev && fs.existsSync(absPrev)) fs.unlinkSync(absPrev);
  }

  db.prepare('DELETE FROM photos WHERE id = ?').run(photoId);
  res.json({ ok: true });
});

// Real-time SSE upload progress channel (authenticated user only)
app.get('/api/upload/progress/:jobId', requireUser, (req, res) => {
  const jobId = String(req.params.jobId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!jobId) {
    res.status(400).end();
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const unsubscribe = subscribeProgress(jobId, res);
  req.on('close', () => {
    unsubscribe();
  });
});

// Multi-file upload + auto RAW->JPG 100% converter + EXIF preservation + Telegram Bot storage
app.post('/api/upload', requireUser, upload.array('photos', 100), async (req: AuthenticatedRequest, res) => {
  const files = (req.files as Express.Multer.File[]) || [];
  const folderId = typeof req.body?.folderId === 'string' ? req.body.folderId.trim() : '';
  const jobId =
    typeof req.body?.jobId === 'string' && req.body.jobId.trim()
      ? req.body.jobId.trim().replace(/[^a-zA-Z0-9_-]/g, '')
      : crypto.randomUUID();

  if (!folderId) {
    res.status(400).json({ error: 'Pilih folder tujuan terlebih dahulu.' });
    return;
  }

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tujuan tidak ditemukan.' });
    return;
  }

  if (folder.owner_id !== req.authUser!.userId) {
    res.status(403).json({ error: 'Anda hanya dapat mengunggah foto ke folder milik akun Anda.' });
    return;
  }

  if (files.length === 0) {
    res.status(400).json({ error: 'Tidak ada berkas foto yang dipilih.' });
    return;
  }

  const uploadedPhotos: ReturnType<typeof sanitizePhotoDto>[] = [];
  const errors: { filename: string; error: string }[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const origName = file.originalname || `foto_${i + 1}`;
    try {
      const fileBuffer = file.path ? fs.readFileSync(file.path) : file.buffer;
      const detectedRaw = detectRawFormat(fileBuffer, origName);

      emitProgress({
        jobId,
        fileIndex: i,
        totalFiles: files.length,
        filename: origName,
        stage: 'metadata',
        percent: 52,
        message: detectedRaw.isRaw
          ? `File RAW (${detectedRaw.format}) terdeteksi — membaca EXIF asli...`
          : 'Mengekstrak metadata EXIF asli...',
      });

      emitProgress({
        jobId,
        fileIndex: i,
        totalFiles: files.length,
        filename: origName,
        stage: 'converting',
        percent: 68,
        message: detectedRaw.isRaw
          ? `Auto-konversi RAW ${detectedRaw.format} → JPG 100% + EXIF...`
          : 'Mengonversi ke JPG Kualitas 100% & mempertahankan EXIF...',
      });

      const converted = await convertImageToFullQualityJpg(fileBuffer, origName);

      emitProgress({
        jobId,
        fileIndex: i,
        totalFiles: files.length,
        filename: origName,
        stage: 'uploading_telegram',
        percent: 85,
        message: 'Mengarsipkan ke Bot Telegram tanpa kompresi...',
      });

      const title = path.parse(origName).name.replace(/[_-]+/g, ' ').trim() || origName;
      const jpgDownloadName = cleanDownloadFilename(origName, title);
      const caption = `${title} · Folder: ${folder.name} · Asal: ${converted.originalFormat}`;

      const stored = await storeConvertedPhoto(
        converted.jpgBuffer,
        converted.previewBuffer,
        jpgDownloadName,
        caption
      );

      const photoId = `pho_${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO photos (
          id, folder_id, title, original_filename, original_format, was_raw,
          mime_type, file_size, width, height, storage_provider, telegram_file_id,
          local_path, preview_path, exif_json, metadata_preserved, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'image/jpeg', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        photoId,
        folder.id,
        title.slice(0, 120),
        origName.slice(0, 180),
        converted.originalFormat,
        converted.wasRaw ? 1 : 0,
        stored.finalSize,
        converted.width,
        converted.height,
        stored.storageProvider,
        stored.telegramFileId,
        stored.localPath,
        stored.previewPath,
        JSON.stringify(converted.exif),
        converted.metadataPreserved ? 1 : 0,
        now
      );

      const row = db
        .prepare('SELECT * FROM photos WHERE id = ?')
        .get(photoId) as unknown as PhotoRow;
      const dto = sanitizePhotoDto(row);
      uploadedPhotos.push(dto);

      emitProgress({
        jobId,
        fileIndex: i,
        totalFiles: files.length,
        filename: origName,
        stage: 'done',
        percent: 100,
        message:
          stored.storageProvider === 'telegram'
            ? 'Tersimpan di Bot Telegram (JPG 100%)'
            : 'Tersimpan di penyimpanan lokal (JPG 100%)',
        result: {
          id: dto.id,
          title: dto.title,
          originalFormat: dto.originalFormat,
          wasRaw: dto.wasRaw,
          fileSize: dto.fileSize,
          width: dto.width,
          height: dto.height,
          storageProvider: dto.storageProvider,
          metadataPreserved: dto.metadataPreserved,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses berkas.';
      errors.push({ filename: origName, error: msg });
      emitProgress({
        jobId,
        fileIndex: i,
        totalFiles: files.length,
        filename: origName,
        stage: 'error',
        percent: 100,
        message: msg,
      });
    } finally {
      if (file.path && fs.existsSync(file.path)) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }

  completeProgressJob(jobId, {
    uploadedCount: uploadedPhotos.length,
    failedCount: errors.length,
  });

  res.status(uploadedPhotos.length > 0 ? 201 : 400).json({
    jobId,
    photos: uploadedPhotos,
    errors,
  });
});

// Standalone RAW -> JPG 100% converter endpoint (preserves EXIF metadata)
app.post('/api/convert', singleConvertUpload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Unggah satu berkas gambar atau RAW untuk dikonversi.' });
    return;
  }

  try {
    const converted = await convertImageToFullQualityJpg(file.buffer, file.originalname || 'image');
    const outName = cleanDownloadFilename(file.originalname || 'converted', 'converted');
    const summaryPayload = {
      originalFilename: file.originalname,
      outputFilename: outName,
      originalFormat: converted.originalFormat,
      wasRaw: converted.wasRaw,
      width: converted.width,
      height: converted.height,
      fileSize: converted.jpgBuffer.length,
      metadataPreserved: converted.metadataPreserved,
      exif: converted.exif,
    };

    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
    res.setHeader(
      'X-Conversion-Summary',
      Buffer.from(JSON.stringify(summaryPayload), 'utf8').toString('base64')
    );
    res.setHeader('Access-Control-Expose-Headers', 'X-Conversion-Summary, Content-Disposition');
    res.send(converted.jpgBuffer);
  } catch (err) {
    res.status(422).json({
      error:
        err instanceof Error
          ? `Gagal mengonversi berkas: ${err.message}`
          : 'Format berkas tidak didukung untuk konversi.',
    });
  }
});

// Telegram direct upload endpoint (shared contract with Netlify Function)
app.post(
  '/api/telegram/upload',
  requireUser,
  telegramDirectUpload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'thumb', maxCount: 1 },
  ]),
  async (req, res) => {
    const fileMap = req.files as Record<string, Express.Multer.File[]> | undefined;
    const file = fileMap?.photo?.[0];
    const thumbFile = fileMap?.thumb?.[0];
    if (!file) {
      res.status(400).json({ error: 'Berkas foto tidak ditemukan.' });
      return;
    }

    const rawFilename =
      typeof req.body?.filename === 'string' && req.body.filename.trim()
        ? req.body.filename.trim()
        : file.originalname || 'photo.jpg';
    const outName = cleanDownloadFilename(rawFilename, 'photo');
    const caption =
      typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 1000) : outName;

    let credsOverride: TelegramCredentialsOverride | undefined;
    const uploadSealRaw = typeof req.body?.uploadSeal === 'string' ? req.body.uploadSeal.trim() : '';
    const requestedWs = typeof req.body?.workspaceId === 'string' ? req.body.workspaceId.trim() : '';
    if (uploadSealRaw) {
      const unsealed = unsealPayload<Extract<SealedPayload, { scope: 'upload' }>>(
        uploadSealRaw,
        'upload',
        'node'
      );
      if (!unsealed || (requestedWs && unsealed.workspaceId !== requestedWs)) {
        res.status(403).json({ error: 'Kredensial Bot Telegram workspace tidak valid atau kedaluwarsa.' });
        return;
      }
      credsOverride = { botToken: unsealed.botToken, chatId: unsealed.chatId };
    }

    try {
      const stored = await storeConvertedPhoto(
        file.buffer,
        file.buffer,
        outName,
        caption,
        thumbFile?.buffer,
        credsOverride
      );
      const localTokenId =
        stored.localPath ? `local_${path.basename(stored.localPath, '.jpg')}` : null;
      res.status(201).json({
        storageProvider: stored.storageProvider,
        telegramFileId: stored.telegramFileId || localTokenId || '',
        thumbTelegramFileId: stored.thumbTelegramFileId || '',
        fileSize: stored.finalSize,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim berkas ke Bot Telegram.',
      });
    }
  }
);

// Telegram file proxy endpoint (shared contract with Netlify Function)
app.get('/api/telegram/file/:fileId', async (req, res) => {
  const fileId = String(req.params.fileId || '').trim();
  if (!fileId || !/^[a-zA-Z0-9_-]{8,256}$/.test(fileId)) {
    res.status(400).json({ error: 'ID berkas tidak valid.' });
    return;
  }

  const download = req.query.download === '1';
  const isThumb = req.query.thumb === '1';
  const rawName = typeof req.query.name === 'string' ? req.query.name : 'photo.jpg';
  const downloadName = cleanDownloadFilename(rawName, 'photo');

  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (fileId.startsWith('local_')) {
    const safeId = fileId.slice(6).replace(/[^a-zA-Z0-9_-]/g, '');
    const localRel = path.join('storage', 'photos', `${safeId}.jpg`);
    const mappedPhoto = db
      .prepare('SELECT * FROM photos WHERE local_path = ? LIMIT 1')
      .get(localRel) as unknown as PhotoRow | undefined;
    if (mappedPhoto) {
      const parentFolder = db
        .prepare('SELECT * FROM folders WHERE id = ?')
        .get(mappedPhoto.folder_id) as unknown as FolderRow | undefined;
      const authUser = await getAuthenticatedUser(req);
      if (!parentFolder || !canAccessFolderWithUser(req, parentFolder, authUser)) {
        res.status(403).json({ error: 'Akses berkas ditolak. Folder terkunci.' });
        return;
      }
    }

    const absLocal = resolveSafeStoragePath(localRel);
    if (absLocal && fs.existsSync(absLocal)) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader(
        'Cache-Control',
        download ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
      );
      if (isThumb && !download) {
        const thumbBuf = await resizeToThumbnailBuffer(fs.readFileSync(absLocal), 360);
        res.send(thumbBuf);
        return;
      }
      if (download) {
        res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      }
      res.sendFile(absLocal);
      return;
    }
    res.status(404).json({ error: 'Berkas lokal tidak ditemukan.' });
    return;
  }

  // Enforce SQLite folder isolation if this telegramFileId is tracked in local SQLite
  const trackedPhoto = db
    .prepare('SELECT * FROM photos WHERE telegram_file_id = ? LIMIT 1')
    .get(fileId) as unknown as PhotoRow | undefined;
  if (trackedPhoto) {
    const parentFolder = db
      .prepare('SELECT * FROM folders WHERE id = ?')
      .get(trackedPhoto.folder_id) as unknown as FolderRow | undefined;
    const authUser = await getAuthenticatedUser(req);
    if (!parentFolder || !canAccessFolderWithUser(req, parentFolder, authUser)) {
      res.status(403).json({ error: 'Akses berkas ditolak. Masukkan PIN folder terlebih dahulu.' });
      return;
    }
  }

  const sealParam = typeof req.query.seal === 'string' ? req.query.seal.trim() : '';
  let credsOverride: TelegramCredentialsOverride | undefined;
  if (sealParam) {
    const unsealed = unsealPayload<Extract<SealedPayload, { scope: 'read' | 'upload' }>>(
      sealParam,
      ['read', 'upload'],
      'node'
    );
    if (!unsealed) {
      res.status(403).json({ error: 'Token akses media workspace tidak valid.' });
      return;
    }
    credsOverride = { botToken: unsealed.botToken };
  }

  try {
    const buf =
      isThumb && !download
        ? await fetchTelegramThumbnail(fileId, credsOverride)
        : await fetchFromTelegram(fileId, credsOverride);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader(
      'Cache-Control',
      download ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
    );
    if (download) {
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
      res.setHeader('Content-Length', String(buf.length));
    }
    res.send(buf);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal mengambil berkas dari Telegram.',
    });
  }
});

// Global error handler for multer / unexpected errors
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'code' in err) {
    const multerErr = err as { code?: string; message?: string };
    if (multerErr.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Ukuran berkas melebihi batas maksimal 150 MB per foto.' });
      return;
    }
    if (multerErr.code === 'LIMIT_FILE_COUNT') {
      res.status(400).json({ error: 'Maksimal 100 foto dalam satu kali unggahan.' });
      return;
    }
  }
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mighty Share Workspace server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
