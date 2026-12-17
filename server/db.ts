import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'gallery.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_public INTEGER NOT NULL DEFAULT 1,
    pin_hash TEXT,
    pin_salt TEXT,
    owner_id TEXT,
    owner_email TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    folder_id TEXT NOT NULL,
    title TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    original_format TEXT NOT NULL,
    was_raw INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
    file_size INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    storage_provider TEXT NOT NULL,
    telegram_file_id TEXT,
    local_path TEXT,
    preview_path TEXT,
    exif_json TEXT,
    metadata_preserved INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
  );
`);

function ensureFolderOwnerColumns(): void {
  const cols = db.prepare('PRAGMA table_info(folders)').all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has('owner_id')) {
    db.exec('ALTER TABLE folders ADD COLUMN owner_id TEXT');
  }
  if (!colNames.has('owner_email')) {
    db.exec('ALTER TABLE folders ADD COLUMN owner_email TEXT');
  }
}

function migrateLegacyAdminUser(): void {
  const userCount = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
  if (userCount.total > 0) return;

  const emailRow = db.prepare('SELECT value FROM settings WHERE key = ?').get('admin_email') as
    | { value: string }
    | undefined;
  const passRow = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get('admin_passcode_hash') as { value: string } | undefined;

  if (!emailRow?.value || !passRow?.value) return;
  const [salt, hash] = passRow.value.split(':');
  if (!salt || !hash) return;

  const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const email = emailRow.value.trim().toLowerCase();
  const name = email.split('@')[0] || 'Fotografer';
  const now = new Date().toISOString();

  db.prepare(`
    INSERT OR IGNORE INTO users (id, email, name, password_hash, password_salt, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, email, name, hash, salt, now);

  db.prepare(`
    UPDATE folders
    SET owner_id = ?, owner_email = ?
    WHERE owner_id IS NULL AND id != 'fld_editorial_showcase'
  `).run(userId, email);
}

ensureFolderOwnerColumns();
migrateLegacyAdminUser();

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
}

export interface FolderRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_public: number;
  pin_hash: string | null;
  pin_salt: string | null;
  owner_id: string | null;
  owner_email: string | null;
  created_at: string;
}

export interface PhotoRow {
  id: string;
  folder_id: string;
  title: string;
  original_filename: string;
  original_format: string;
  was_raw: number;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  storage_provider: string;
  telegram_file_id: string | null;
  local_path: string | null;
  preview_path: string | null;
  exif_json: string | null;
  metadata_preserved: number;
  created_at: string;
}

export function seedInitialShowcase(): void {
  const countRow = db.prepare('SELECT COUNT(*) as total FROM folders').get() as { total: number };
  if (countRow.total > 0) {
    return;
  }

  const now = new Date().toISOString();
  const folderId = 'fld_editorial_showcase';

  db.prepare(`
    INSERT INTO folders (id, slug, name, description, is_public, pin_hash, pin_salt, created_at)
    VALUES (?, ?, ?, ?, 1, NULL, NULL, ?)
  `).run(
    folderId,
    'jurnal-cahaya-nusantara',
    'Jurnal Cahaya Nusantara',
    'Koleksi pilihan fotografi dokumenter, arsitektur brutalist, dan bentang alam vulkanik beresolusi penuh.',
    now
  );

  const showcaseItems = [
    {
      filename: 'hero_bromo_dawn_1797514958027.jpg',
      title: 'Fajar Kaldera Tengger',
      originalFilename: 'L1040821.DNG',
      originalFormat: 'DNG',
      wasRaw: 1,
      width: 1920,
      height: 1080,
      exif: {
        make: 'Leica Camera AG',
        model: 'Leica M11',
        lens: 'Summilux-M 35mm f/1.4 ASPH',
        focalLength: '35 mm',
        aperture: 'f/8.0',
        shutterSpeed: '1/125 s',
        iso: 64,
        dateTimeOriginal: '2026-08-14 05:32:18',
        colorSpace: 'sRGB IEC61966-2.1',
      },
    },
    {
      filename: 'gallery_brutalist_light_1797514961243.jpg',
      title: 'Geometri Beton & Bayangan',
      originalFilename: 'DSCF4912.RAF',
      originalFormat: 'RAF',
      wasRaw: 1,
      width: 1600,
      height: 1200,
      exif: {
        make: 'FUJIFILM',
        model: 'GFX 100 II',
        lens: 'GF 30mm f/5.6 Tilt-Shift',
        focalLength: '30 mm',
        aperture: 'f/11',
        shutterSpeed: '1/250 s',
        iso: 100,
        dateTimeOriginal: '2026-09-02 15:14:09',
        colorSpace: 'sRGB IEC61966-2.1',
      },
    },
    {
      filename: 'gallery_street_monochrome_1797514960763.jpg',
      title: 'Penyangrai Kopi Senja',
      originalFilename: 'ILCE-7RV_0319.ARW',
      originalFormat: 'ARW',
      wasRaw: 1,
      width: 1200,
      height: 1600,
      exif: {
        make: 'SONY',
        model: 'ILCE-7RM5',
        lens: 'FE 50mm F1.2 GM',
        focalLength: '50 mm',
        aperture: 'f/2.0',
        shutterSpeed: '1/320 s',
        iso: 400,
        dateTimeOriginal: '2026-10-11 16:45:22',
        colorSpace: 'sRGB IEC61966-2.1',
      },
    },
    {
      filename: 'gallery_coastal_horizon_1797514961084.jpg',
      title: 'Pasang Surut Pasir Vulkanik',
      originalFilename: 'R5_8824.CR3',
      originalFormat: 'CR3',
      wasRaw: 1,
      width: 1600,
      height: 1200,
      exif: {
        make: 'Canon',
        model: 'Canon EOS R5',
        lens: 'RF 24-70mm F2.8 L IS USM',
        focalLength: '28 mm',
        aperture: 'f/13',
        shutterSpeed: '1.3 s',
        iso: 100,
        dateTimeOriginal: '2026-11-05 17:58:04',
        colorSpace: 'sRGB IEC61966-2.1',
      },
    },
  ];

  const insertPhoto = db.prepare(`
    INSERT INTO photos (
      id, folder_id, title, original_filename, original_format, was_raw,
      mime_type, file_size, width, height, storage_provider, telegram_file_id,
      local_path, preview_path, exif_json, metadata_preserved, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'image/jpeg', ?, ?, ?, 'showcase', NULL, ?, ?, ?, 1, ?)
  `);

  for (const item of showcaseItems) {
    const assetRel = path.join('src', 'assets', 'images', item.filename);
    const fullPath = path.resolve(process.cwd(), assetRel);
    let size = 480000;
    if (fs.existsSync(fullPath)) {
      size = fs.statSync(fullPath).size;
    }
    insertPhoto.run(
      `pho_${crypto.randomUUID().slice(0, 12)}`,
      folderId,
      item.title,
      item.originalFilename,
      item.originalFormat,
      item.wasRaw,
      size,
      item.width,
      item.height,
      assetRel,
      assetRel,
      JSON.stringify(item.exif),
      now
    );
  }
}

seedInitialShowcase();
