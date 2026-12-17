import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { db, type FolderRow, type PhotoRow } from './server/db.ts';
import {
  canAccessFolder,
  createUserAccount,
  extractBearerToken,
  findUserByEmail,
  hashSecret,
  isFolderOwner,
  requireUser,
  signToken,
  verifySecret,
  verifyToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { convertImageToFullQualityJpg, detectRawFormat } from './server/converter.ts';
import {
  fetchFromTelegram,
  getTelegramBotStatus,
  resolveSafeStoragePath,
  storeConvertedPhoto,
} from './server/telegram.ts';
import { completeProgressJob, emitProgress, subscribeProgress } from './server/progress.ts';

const PORT = 3000;
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB per RAW file
    files: 30,
  },
});

const singleConvertUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024,
    files: 1,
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

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Auth & system status
app.get('/api/auth/status', async (req, res) => {
  const token = extractBearerToken(req);
  const payload = verifyToken(token);
  const telegram = await getTelegramBotStatus();

  res.json({
    role: payload?.role ?? null,
    user:
      payload?.role === 'user'
        ? { id: payload.userId, email: payload.email, name: payload.name }
        : null,
    unlockedFolderId: payload?.role === 'folder' ? payload.folderId : null,
    telegram,
  });
});

// Register a new uploader account (email + name + password)
app.post('/api/auth/register', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
    return;
  }
  if (name.length > 0 && name.length < 2) {
    res.status(400).json({ error: 'Nama minimal 2 karakter.' });
    return;
  }
  if (password.length < 6 || password.length > 64) {
    res.status(400).json({ error: 'Password minimal 6 karakter (maksimal 64).' });
    return;
  }

  const existing = findUserByEmail(email);
  if (existing) {
    res.status(409).json({ error: 'Email ini sudah terdaftar. Silakan masuk.' });
    return;
  }

  const user = createUserAccount(email, name, password);
  const token = signToken({
    role: 'user',
    userId: user.id,
    email: user.email,
    name: user.name,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });

  res.status(201).json({
    token,
    user: { id: user.id, email: user.email, name: user.name },
  });
});

// Login with email + password
app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Masukkan email dan password Anda.' });
    return;
  }

  const user = findUserByEmail(email);
  if (!user || !verifySecret(password, user.password_hash, user.password_salt)) {
    res.status(401).json({ error: 'Email atau password salah.' });
    return;
  }

  const token = signToken({
    role: 'user',
    userId: user.id,
    email: user.email,
    name: user.name,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  });

  res.json({
    token,
    user: { id: user.id, email: user.email, name: user.name },
  });
});

// List all discoverable folders (never exposes PIN hashes or private photo IDs)
app.get('/api/folders', (req, res) => {
  const rows = db
    .prepare('SELECT * FROM folders ORDER BY is_public DESC, created_at DESC')
    .all() as unknown as FolderRow[];

  const countStmt = db.prepare('SELECT COUNT(*) as total FROM photos WHERE folder_id = ?');
  const coverStmt = db.prepare(
    'SELECT id FROM photos WHERE folder_id = ? ORDER BY created_at DESC LIMIT 1'
  );

  const folders = rows.map((f) => {
    const unlocked = canAccessFolder(req, f);
    const isOwner = isFolderOwner(req, f);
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
app.get('/api/folders/by-slug/:slug', (req, res) => {
  const slug = String(req.params.slug || '').trim();
  const folder = db
    .prepare('SELECT * FROM folders WHERE slug = ?')
    .get(slug) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }

  const unlocked = canAccessFolder(req, folder);
  const isOwner = isFolderOwner(req, folder);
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
app.get('/api/folders/:id/photos', (req, res) => {
  const folderId = String(req.params.id || '');
  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ?')
    .get(folderId) as unknown as FolderRow | undefined;

  if (!folder) {
    res.status(404).json({ error: 'Folder tidak ditemukan.' });
    return;
  }

  if (!canAccessFolder(req, folder)) {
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
      isOwner: isFolderOwner(req, folder),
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

  if (!folder || !canAccessFolder(req, folder)) {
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

  if (!folder || !canAccessFolder(req, folder)) {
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
app.post('/api/upload', requireUser, upload.array('photos', 30), async (req: AuthenticatedRequest, res) => {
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
      const detectedRaw = detectRawFormat(file.buffer, origName);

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

      const converted = await convertImageToFullQualityJpg(file.buffer, origName);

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

// Global error handler for multer / unexpected errors
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'code' in err) {
    const multerErr = err as { code?: string; message?: string };
    if (multerErr.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Ukuran berkas melebihi batas maksimal 150 MB per foto.' });
      return;
    }
    if (multerErr.code === 'LIMIT_FILE_COUNT') {
      res.status(400).json({ error: 'Maksimal 30 foto dalam satu kali unggahan.' });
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
    console.log(`LensaArsip server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
