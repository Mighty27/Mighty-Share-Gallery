import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
const PHOTOS_DIR = path.join(STORAGE_ROOT, 'photos');
const PREVIEWS_DIR = path.join(STORAGE_ROOT, 'previews');
const CACHE_DIR = path.join(STORAGE_ROOT, 'cache');

fs.mkdirSync(PHOTOS_DIR, { recursive: true });
fs.mkdirSync(PREVIEWS_DIR, { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });

export function isTelegramConfigured(): boolean {
  return Boolean(
    process.env.TELEGRAM_BOT_TOKEN?.trim() && process.env.TELEGRAM_CHAT_ID?.trim()
  );
}

export function resolveSafeStoragePath(relativePath: string): string | null {
  const normalized = path.resolve(process.cwd(), relativePath);
  const allowedRoots = [
    path.resolve(process.cwd(), 'storage'),
    path.resolve(process.cwd(), 'src', 'assets', 'images'),
  ];
  for (const root of allowedRoots) {
    if (normalized.startsWith(root + path.sep)) {
      return normalized;
    }
  }
  return null;
}

export interface StoredMediaResult {
  storageProvider: 'telegram' | 'local';
  telegramFileId: string | null;
  localPath: string | null;
  previewPath: string;
  finalSize: number;
}

const TELEGRAM_DOWNLOAD_LIMIT = 19.5 * 1024 * 1024; // Bot API getFile max is 20MB

async function ensureTelegramDownloadableSize(jpgBuffer: Buffer): Promise<Buffer> {
  if (jpgBuffer.length <= TELEGRAM_DOWNLOAD_LIMIT) {
    return jpgBuffer;
  }
  for (const quality of [98, 95, 92, 88]) {
    const fitted = await sharp(jpgBuffer)
      .withMetadata()
      .jpeg({ quality, chromaSubsampling: quality >= 95 ? '4:4:4' : '4:2:0' })
      .toBuffer();
    if (fitted.length <= TELEGRAM_DOWNLOAD_LIMIT) {
      return fitted;
    }
  }
  return sharp(jpgBuffer)
    .withMetadata()
    .jpeg({ quality: 84 })
    .toBuffer();
}

export async function storeConvertedPhoto(
  jpgBuffer: Buffer,
  previewBuffer: Buffer,
  outputFilename: string,
  caption: string
): Promise<StoredMediaResult> {
  const safeId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const previewRel = path.join('storage', 'previews', `${safeId}.jpg`);
  const previewAbs = resolveSafeStoragePath(previewRel);
  if (!previewAbs) {
    throw new Error('Invalid preview storage path');
  }
  fs.writeFileSync(previewAbs, previewBuffer);

  if (isTelegramConfigured()) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN!.trim();
    const chatId = process.env.TELEGRAM_CHAT_ID!.trim();
    const uploadBuf = await ensureTelegramDownloadableSize(jpgBuffer);

    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', caption.slice(0, 1000));
    form.append('disable_notification', 'true');
    form.append(
      'document',
      new Blob([new Uint8Array(uploadBuf)], { type: 'image/jpeg' }),
      outputFilename
    );

    const tgResp = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    const tgRawText = await tgResp.text();
    let tgJson: {
      ok?: boolean;
      description?: string;
      result?: { document?: { file_id?: string } };
    } = {};
    try {
      tgJson = JSON.parse(tgRawText);
    } catch {
      tgJson = {};
    }

    if (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id) {
      throw new Error(
        `Gagal mengirim ke Bot Telegram: ${
          tgJson.description || tgResp.statusText || `HTTP ${tgResp.status}`
        }`
      );
    }

    return {
      storageProvider: 'telegram',
      telegramFileId: tgJson.result.document.file_id,
      localPath: null,
      previewPath: previewRel,
      finalSize: uploadBuf.length,
    };
  }

  const localRel = path.join('storage', 'photos', `${safeId}.jpg`);
  const localAbs = resolveSafeStoragePath(localRel);
  if (!localAbs) {
    throw new Error('Invalid local storage path');
  }
  fs.writeFileSync(localAbs, jpgBuffer);

  return {
    storageProvider: 'local',
    telegramFileId: null,
    localPath: localRel,
    previewPath: previewRel,
    finalSize: jpgBuffer.length,
  };
}

export async function fetchFromTelegram(fileId: string): Promise<Buffer> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) {
    throw new Error('TELEGRAM_BOT_TOKEN belum dikonfigurasi pada server.');
  }

  const cacheKey = crypto.createHash('sha256').update(fileId).digest('hex').slice(0, 24);
  const cacheRel = path.join('storage', 'cache', `${cacheKey}.jpg`);
  const cacheAbs = resolveSafeStoragePath(cacheRel);
  if (cacheAbs && fs.existsSync(cacheAbs)) {
    return fs.readFileSync(cacheAbs);
  }

  const metaResp = await fetch(
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
  );
  const metaJson = (await metaResp.json()) as {
    ok: boolean;
    description?: string;
    result?: { file_path?: string };
  };

  if (!metaResp.ok || !metaJson.ok || !metaJson.result?.file_path) {
    throw new Error(metaJson.description || 'Gagal mengambil file dari Telegram.');
  }

  const fileUrl = `https://api.telegram.org/file/bot${botToken}/${metaJson.result.file_path}`;
  const binResp = await fetch(fileUrl);
  if (!binResp.ok) {
    throw new Error('Gagal mengunduh biner gambar dari Telegram.');
  }

  const arrayBuf = await binResp.arrayBuffer();
  const buf = Buffer.from(arrayBuf);

  if (cacheAbs) {
    try {
      fs.writeFileSync(cacheAbs, buf);
    } catch {
      // Cache write failure is non-fatal
    }
  }
  return buf;
}

export async function getTelegramBotStatus(): Promise<{
  configured: boolean;
  botUsername: string | null;
  error: string | null;
}> {
  if (!isTelegramConfigured()) {
    return { configured: false, botUsername: null, error: null };
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN!.trim();
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    const data = (await resp.json()) as {
      ok: boolean;
      result?: { username?: string };
      description?: string;
    };
    if (!data.ok) {
      return { configured: true, botUsername: null, error: data.description || 'Token tidak valid' };
    }
    return { configured: true, botUsername: data.result?.username || null, error: null };
  } catch (err) {
    return {
      configured: true,
      botUsername: null,
      error: err instanceof Error ? err.message : 'Koneksi Telegram gagal',
    };
  }
}
