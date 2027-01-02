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

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

export interface TelegramCredentialsOverride {
  botToken?: string;
  chatId?: string;
}

function getTelegramCredentials(
  override?: TelegramCredentialsOverride
): { botToken: string; chatId: string; missingReason: string | null } {
  const overrideToken = override?.botToken?.trim();
  const overrideChat = override?.chatId?.trim();
  const botToken = overrideToken || cleanEnvValue(
    process.env.TELEGRAM_BOT_TOKEN ||
      process.env.TELEGRAM_TOKEN ||
      process.env.BOT_TOKEN ||
      process.env.VITE_TELEGRAM_BOT_TOKEN
  );
  const chatId = overrideChat || cleanEnvValue(
    process.env.TELEGRAM_CHAT_ID ||
      process.env.TELEGRAM_CHANNEL_ID ||
      process.env.TELEGRAM_GROUP_ID ||
      process.env.CHAT_ID ||
      process.env.VITE_TELEGRAM_CHAT_ID
  );
  if (!botToken && !chatId) {
    return {
      botToken: '',
      chatId: '',
      missingReason: 'TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID belum terbaca di server.',
    };
  }
  if (!botToken) {
    return {
      botToken: '',
      chatId,
      missingReason: 'TELEGRAM_BOT_TOKEN belum terbaca di server.',
    };
  }
  if (!chatId) {
    return {
      botToken,
      chatId: '',
      missingReason: 'TELEGRAM_CHAT_ID belum terbaca di server.',
    };
  }
  return { botToken, chatId, missingReason: null };
}

export function isTelegramConfigured(override?: TelegramCredentialsOverride): boolean {
  const creds = getTelegramCredentials(override);
  return Boolean(creds.botToken && creds.chatId);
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
  thumbTelegramFileId?: string | null;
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

export async function resizeToThumbnailBuffer(inputBuf: Buffer, maxDim = 320): Promise<Buffer> {
  return sharp(inputBuf)
    .rotate()
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 72, mozjpeg: true })
    .toBuffer();
}

export async function storeConvertedPhoto(
  jpgBuffer: Buffer,
  previewBuffer: Buffer,
  outputFilename: string,
  caption: string,
  thumbBuffer?: Buffer,
  override?: TelegramCredentialsOverride
): Promise<StoredMediaResult> {
  const safeId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const previewRel = path.join('storage', 'previews', `${safeId}.jpg`);
  const previewAbs = resolveSafeStoragePath(previewRel);
  if (!previewAbs) {
    throw new Error('Invalid preview storage path');
  }
  fs.writeFileSync(previewAbs, previewBuffer);

  const tgCreds = getTelegramCredentials(override);
  if (tgCreds.botToken && tgCreds.chatId) {
    const botToken = tgCreds.botToken;
    const chatId = tgCreds.chatId;
    const uploadBuf = await ensureTelegramDownloadableSize(jpgBuffer);

    let effectiveThumb: Buffer | null =
      thumbBuffer && thumbBuffer.length > 0 && thumbBuffer.length <= 195 * 1024
        ? thumbBuffer
        : null;

    if (!effectiveThumb) {
      try {
        const generated = await resizeToThumbnailBuffer(previewBuffer, 320);
        if (generated.length > 0 && generated.length <= 195 * 1024) {
          effectiveThumb = generated;
        }
      } catch {
        effectiveThumb = null;
      }
    }

    type TgSendDocJson = {
      ok?: boolean;
      description?: string;
      result?: {
        document?: {
          file_id?: string;
          thumbnail?: { file_id?: string };
          thumb?: { file_id?: string };
        };
      };
    };

    const sendToTelegram = async (includeThumb: boolean): Promise<{ resp: Response; json: TgSendDocJson }> => {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', caption.slice(0, 1000));
      form.append('disable_notification', 'true');
      form.append(
        'document',
        new Blob([new Uint8Array(uploadBuf)], { type: 'image/jpeg' }),
        outputFilename
      );
      if (includeThumb && effectiveThumb) {
        form.append(
          'thumbnail',
          new Blob([new Uint8Array(effectiveThumb)], { type: 'image/jpeg' }),
          'thumb.jpg'
        );
      }

      const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
        method: 'POST',
        body: form,
      });
      const rawText = await resp.text();
      let json: TgSendDocJson = {};
      try {
        json = JSON.parse(rawText) as TgSendDocJson;
      } catch {
        json = {};
      }
      return { resp, json };
    };

    let { resp: tgResp, json: tgJson } = await sendToTelegram(Boolean(effectiveThumb));
    if (effectiveThumb && (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id)) {
      ({ resp: tgResp, json: tgJson } = await sendToTelegram(false));
    }

    if (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id) {
      throw new Error(
        `Gagal mengirim ke Bot Telegram: ${
          tgJson.description || tgResp.statusText || `HTTP ${tgResp.status}`
        }`
      );
    }

    const thumbTelegramFileId =
      tgJson.result.document.thumbnail?.file_id ||
      tgJson.result.document.thumb?.file_id ||
      null;

    return {
      storageProvider: 'telegram',
      telegramFileId: tgJson.result.document.file_id,
      thumbTelegramFileId,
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

const MAX_CACHE_FILES = 250;

function pruneDiskCache(): void {
  try {
    const entries = fs
      .readdirSync(CACHE_DIR)
      .map((name) => {
        const full = path.join(CACHE_DIR, name);
        try {
          const stat = fs.statSync(full);
          return { full, mtimeMs: stat.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter((x): x is { full: string; mtimeMs: number } => x !== null)
      .sort((a, b) => a.mtimeMs - b.mtimeMs);

    if (entries.length <= MAX_CACHE_FILES) return;
    const toRemove = entries.slice(0, entries.length - MAX_CACHE_FILES);
    for (const item of toRemove) {
      try {
        fs.unlinkSync(item.full);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

export async function fetchFromTelegram(
  fileId: string,
  override?: TelegramCredentialsOverride
): Promise<Buffer> {
  const { botToken } = getTelegramCredentials(override);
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
    `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
    { signal: AbortSignal.timeout(10000) }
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
  const binResp = await fetch(fileUrl, { signal: AbortSignal.timeout(25000) });
  if (!binResp.ok) {
    throw new Error('Gagal mengunduh biner gambar dari Telegram.');
  }

  const arrayBuf = await binResp.arrayBuffer();
  const buf = Buffer.from(arrayBuf);

  if (cacheAbs) {
    try {
      fs.writeFileSync(cacheAbs, buf);
      pruneDiskCache();
    } catch {
      // Cache write failure is non-fatal
    }
  }
  return buf;
}

export async function fetchTelegramThumbnail(
  fileId: string,
  override?: TelegramCredentialsOverride
): Promise<Buffer> {
  const cacheKey = crypto.createHash('sha256').update(fileId).digest('hex').slice(0, 24);
  const thumbRel = path.join('storage', 'cache', `thumb_${cacheKey}.jpg`);
  const thumbAbs = resolveSafeStoragePath(thumbRel);
  if (thumbAbs && fs.existsSync(thumbAbs)) {
    return fs.readFileSync(thumbAbs);
  }

  const fullBuf = await fetchFromTelegram(fileId, override);
  const thumbBuf = await resizeToThumbnailBuffer(fullBuf, 360);

  if (thumbAbs) {
    try {
      fs.writeFileSync(thumbAbs, thumbBuf);
      pruneDiskCache();
    } catch {
      // Cache write failure is non-fatal
    }
  }
  return thumbBuf;
}

export async function getTelegramBotStatus(override?: TelegramCredentialsOverride): Promise<{
  configured: boolean;
  botUsername: string | null;
  error: string | null;
}> {
  const creds = getTelegramCredentials(override);
  if (creds.missingReason) {
    return { configured: false, botUsername: null, error: creds.missingReason };
  }
  const botToken = creds.botToken;
  try {
    const resp = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      signal: AbortSignal.timeout(8000),
    });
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
