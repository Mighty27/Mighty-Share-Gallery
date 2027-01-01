import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type ServerlessRuntime = 'vercel' | 'netlify';

export interface ServerlessApiOptions {
  firebaseProjectId?: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

// Basic per-instance sliding-window rate limiter for proxy endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cur = rateBuckets.get(key);
  if (!cur || now >= cur.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateBuckets.size > 500) {
      for (const [k, v] of rateBuckets) {
        if (now >= v.resetAt) rateBuckets.delete(k);
      }
    }
    return true;
  }
  if (cur.count >= maxRequests) {
    return false;
  }
  cur.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const forwarded =
    req.headers.get('x-vercel-forwarded-for') ||
    req.headers.get('x-forwarded-for') ||
    '';
  if (forwarded) return forwarded.split(',')[0].trim();
  return (
    req.headers.get('x-real-ip') ||
    req.headers.get('x-nf-client-connection-ip') ||
    'unknown'
  );
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

function resolveFirebaseProjectId(overrideId?: string): string {
  const envCandidates = [
    overrideId,
    process.env.FIREBASE_PROJECT_ID,
    process.env.VITE_FIREBASE_PROJECT_ID,
  ];
  for (const val of envCandidates) {
    const cleaned = cleanEnvValue(val);
    if (cleaned && cleaned !== 'remixed-project-id') return cleaned;
  }

  const fileCandidates: Array<string | URL> = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    new URL('../firebase-applet-config.json', import.meta.url),
  ];
  for (const target of fileCandidates) {
    try {
      if (fs.existsSync(target)) {
        const parsed = JSON.parse(fs.readFileSync(target, 'utf8')) as { projectId?: string };
        const cleaned = cleanEnvValue(parsed.projectId);
        if (cleaned && cleaned !== 'remixed-project-id') return cleaned;
      }
    } catch {
      // try next candidate
    }
  }
  return '';
}

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const resp = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    throw new Error(`Gagal memuat sertifikat publik Firebase (HTTP ${resp.status}).`);
  }

  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function decodeBase64UrlBytes(segment: string): Buffer | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(padded, 'base64');
  } catch {
    return null;
  }
}

async function verifyCallerUid(req: Request, overrideProjectId?: string): Promise<string | null> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = resolveFirebaseProjectId(overrideProjectId);
  if (!projectId) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
  }>(payloadB64);
  const signature = decodeBase64UrlBytes(sigB64);

  if (!header || !payload || !signature) return null;
  if (header.alg !== 'RS256' || !header.kid) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;

  try {
    let certs = await getGooglePublicCerts(false);
    let certPem = certs[header.kid];
    // Handle Google key rotation by force-refreshing once when kid is missing
    if (!certPem) {
      certs = await getGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const valid = verifier.verify(certPem, signature);
    return valid ? payload.sub : null;
  } catch {
    return null;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function readTelegramCredentials(): {
  botToken: string;
  chatId: string;
  missingReason: string | null;
} {
  const botToken = cleanEnvValue(
    process.env.TELEGRAM_BOT_TOKEN ||
      process.env.TELEGRAM_TOKEN ||
      process.env.BOT_TOKEN ||
      process.env.VITE_TELEGRAM_BOT_TOKEN
  );
  const chatId = cleanEnvValue(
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

function getTelegramEnv(): { botToken: string; chatId: string } | null {
  const creds = readTelegramCredentials();
  if (!creds.botToken || !creds.chatId) return null;
  return { botToken: creds.botToken, chatId: creds.chatId };
}

async function getTelegramStatus(hostLabel: string) {
  const creds = readTelegramCredentials();
  if (creds.missingReason) {
    return {
      configured: false,
      botUsername: null,
      error: `${creds.missingReason} Pastikan Environment Variables diset pada ${hostLabel} lalu Redeploy.`,
    };
  }

  try {
    const resp = await fetch(`https://api.telegram.org/bot${creds.botToken}/getMe`, {
      signal: AbortSignal.timeout(8000),
    });
    const raw = await resp.text();
    const data = JSON.parse(raw) as {
      ok: boolean;
      result?: { username?: string };
      description?: string;
    };
    if (!data.ok) {
      return {
        configured: false,
        botUsername: null,
        error: data.description || 'Token Bot Telegram ditolak oleh API Telegram.',
      };
    }
    return {
      configured: true,
      botUsername: data.result?.username || null,
      error: null,
    };
  } catch (err) {
    return {
      configured: true,
      botUsername: null,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Telegram API.',
    };
  }
}

function cleanFilename(name: string | null): string {
  const base = (name || 'photo.jpg').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  if (!base.toLowerCase().endsWith('.jpg') && !base.toLowerCase().endsWith('.jpeg')) {
    return `${base}.jpg`;
  }
  return base;
}

export async function handleServerlessApiRequest(
  req: Request,
  runtime: ServerlessRuntime,
  options?: ServerlessApiOptions
): Promise<Response> {
  const url = new URL(req.url, 'https://localhost');
  const routePath =
    url.pathname
      .replace(/^\/\.netlify\/functions\/api/, '')
      .replace(/^\/api/, '') || '/';
  const hostLabel = runtime === 'vercel' ? 'Vercel' : 'Netlify';

  if (req.method === 'GET' && routePath === '/health') {
    return jsonResponse({ ok: true, runtime });
  }

  if (req.method === 'GET' && routePath === '/auth/status') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    const telegram = await getTelegramStatus(hostLabel);
    return jsonResponse({
      role: uid ? 'user' : null,
      user: uid ? { id: uid, email: '', name: '' } : null,
      unlockedFolderId: null,
      runtime,
      telegram,
    });
  }

  if (req.method === 'POST' && routePath === '/telegram/upload') {
    const ip = getClientIp(req);
    if (!checkRateLimit(`upload:${ip}`, 120, 60_000)) {
      return jsonResponse({ error: 'Terlalu banyak permintaan unggah. Coba sebentar lagi.' }, 429);
    }

    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse(
        { error: 'Sesi masuk tidak valid atau kedaluwarsa. Silakan masuk ulang.' },
        401
      );
    }

    const env = getTelegramEnv();
    if (!env) {
      return jsonResponse(
        {
          error: `TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID belum diatur di Environment Variables ${hostLabel}.`,
        },
        400
      );
    }

    try {
      const formData = await req.formData();
      const fileEntry = formData.get('photo');
      if (!(fileEntry instanceof Blob) || fileEntry.size <= 0) {
        return jsonResponse({ error: 'Berkas foto tidak ditemukan.' }, 400);
      }

      if (fileEntry.size > 4.3 * 1024 * 1024) {
        return jsonResponse(
          { error: `Ukuran foto melebihi batas unggahan serverless ${hostLabel} (maks ~4 MB).` },
          413
        );
      }

      const rawFilename = formData.get('filename');
      const outputName = cleanFilename(
        typeof rawFilename === 'string' && rawFilename.trim()
          ? rawFilename.trim()
          : 'photo.jpg'
      );
      const captionRaw = formData.get('caption');
      const caption = typeof captionRaw === 'string' ? captionRaw.slice(0, 1000) : outputName;

      // Materialize fresh Blob bytes so Node/Undici FormData never stalls on Request streams
      const photoBytes = new Uint8Array(await fileEntry.arrayBuffer());
      const freshBlob = new Blob([photoBytes], { type: 'image/jpeg' });

      const thumbEntry = formData.get('thumb');
      let freshThumbBlob: Blob | null = null;
      if (thumbEntry instanceof Blob && thumbEntry.size > 0 && thumbEntry.size <= 195 * 1024) {
        const thumbBytes = new Uint8Array(await thumbEntry.arrayBuffer());
        freshThumbBlob = new Blob([thumbBytes], { type: 'image/jpeg' });
      }

      type TgSendDocJson = {
        ok?: boolean;
        error_code?: number;
        description?: string;
        parameters?: {
          retry_after?: number;
        };
        result?: {
          document?: {
            file_id?: string;
            thumbnail?: { file_id?: string };
            thumb?: { file_id?: string };
          };
        };
      };

      const sendToTelegram = async (
        includeThumb: boolean
      ): Promise<{ resp: Response; json: TgSendDocJson }> => {
        const tgForm = new FormData();
        tgForm.append('chat_id', env.chatId);
        tgForm.append('caption', caption);
        tgForm.append('disable_notification', 'true');
        tgForm.append('document', freshBlob, outputName);
        if (includeThumb && freshThumbBlob) {
          tgForm.append('thumbnail', freshThumbBlob, 'thumb.jpg');
        }

        const resp = await fetch(`https://api.telegram.org/bot${env.botToken}/sendDocument`, {
          method: 'POST',
          body: tgForm,
          signal: AbortSignal.timeout(25000),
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

      let { resp: tgResp, json: tgJson } = await sendToTelegram(Boolean(freshThumbBlob));
      if (
        freshThumbBlob &&
        tgResp.status !== 429 &&
        tgJson.error_code !== 429 &&
        (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id)
      ) {
        ({ resp: tgResp, json: tgJson } = await sendToTelegram(false));
      }

      if (tgResp.status === 429 || tgJson.error_code === 429) {
        const retryAfter = Math.max(1, Math.min(60, Number(tgJson.parameters?.retry_after || 5)));
        return jsonResponse(
          {
            error: tgJson.description || `Batas laju Telegram tercapai. Tunggu ${retryAfter} detik.`,
            retryAfter,
          },
          429
        );
      }

      if (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id) {
        return jsonResponse(
          {
            error: `Gagal mengirim ke Bot Telegram: ${
              tgJson.description || tgResp.statusText || `HTTP ${tgResp.status}`
            }`,
          },
          502
        );
      }

      const thumbTelegramFileId =
        tgJson.result.document.thumbnail?.file_id ||
        tgJson.result.document.thumb?.file_id ||
        '';

      return jsonResponse(
        {
          storageProvider: 'telegram',
          telegramFileId: tgJson.result.document.file_id,
          thumbTelegramFileId,
          fileSize: photoBytes.byteLength,
        },
        201
      );
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Gagal mengunggah berkas ke Bot Telegram.',
        },
        500
      );
    }
  }

  if (req.method === 'GET' && routePath.startsWith('/telegram/file/')) {
    const ip = getClientIp(req);
    if (!checkRateLimit(`file:${ip}`, 300, 60_000)) {
      return jsonResponse({ error: 'Terlalu banyak permintaan media. Coba sebentar lagi.' }, 429);
    }

    const fileId = decodeURIComponent(routePath.slice('/telegram/file/'.length)).trim();
    if (!fileId || !/^[a-zA-Z0-9_-]{8,256}$/.test(fileId)) {
      return jsonResponse({ error: 'ID berkas Telegram tidak valid.' }, 400);
    }

    const env = getTelegramEnv();
    if (!env) {
      return jsonResponse(
        { error: `TELEGRAM_BOT_TOKEN belum dikonfigurasi pada server ${hostLabel}.` },
        500
      );
    }

    const signingSecret = cleanEnvValue(process.env.MEDIA_SIGNING_SECRET);
    const download = url.searchParams.get('download') === '1';
    const isThumb = url.searchParams.get('thumb') === '1';
    if (signingSecret) {
      const sig = url.searchParams.get('sig') || '';
      const exp = Number(url.searchParams.get('exp') || '0');
      if (!sig || !Number.isFinite(exp) || exp < Date.now()) {
        return jsonResponse({ error: 'Tanda tangan URL media tidak valid atau kedaluwarsa.' }, 403);
      }
      const expected = crypto
        .createHmac('sha256', signingSecret)
        .update(`${fileId}:${exp}`)
        .digest('base64url');
      const a = Buffer.from(sig);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return jsonResponse({ error: 'Akses berkas ditolak.' }, 403);
      }
    }

    try {
      const metaResp = await fetch(
        `https://api.telegram.org/bot${env.botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      const metaRaw = await metaResp.text();
      let metaJson: {
        ok?: boolean;
        description?: string;
        result?: { file_path?: string };
      } = {};
      try {
        metaJson = JSON.parse(metaRaw);
      } catch {
        metaJson = {};
      }

      const filePath = metaJson.result?.file_path?.trim() || '';
      if (
        !metaResp.ok ||
        !metaJson.ok ||
        !filePath ||
        filePath.includes('..') ||
        !/^[a-zA-Z0-9_./-]+$/.test(filePath)
      ) {
        return jsonResponse(
          {
            error:
              metaJson.description ||
              `Gagal mengambil metadata berkas dari Telegram (HTTP ${metaResp.status}).`,
          },
          502
        );
      }

      const binResp = await fetch(
        `https://api.telegram.org/file/bot${env.botToken}/${filePath}`,
        { signal: AbortSignal.timeout(25000) }
      );
      if (!binResp.ok || !binResp.body) {
        return jsonResponse(
          { error: `Gagal mengunduh gambar dari Telegram (HTTP ${binResp.status}).` },
          502
        );
      }

      const headers = new Headers();
      headers.set('Content-Type', 'image/jpeg');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('X-Thumbnail-Fallback', isThumb ? 'client-downsample' : '0');
      headers.set(
        'Cache-Control',
        download ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
      );

      if (download) {
        const name = cleanFilename(url.searchParams.get('name'));
        headers.set('Content-Disposition', `attachment; filename="${name}"`);
      }

      const contentLen = binResp.headers.get('content-length');
      if (contentLen) headers.set('Content-Length', contentLen);

      return new Response(binResp.body, { status: 200, headers });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error ? err.message : 'Gagal mengakses berkas Telegram.',
        },
        502
      );
    }
  }

  return jsonResponse({ error: 'Endpoint API tidak ditemukan.' }, 404);
}
