import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

function getFirebaseAdminApp(): App | null {
  const projectId = firebaseConfig?.projectId?.trim();
  if (!projectId || projectId === 'remixed-project-id') return null;
  return getApps().length ? getApp() : initializeApp({ projectId });
}

async function verifyCallerUid(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.split('.').length !== 3) return null;

  const adminApp = getFirebaseAdminApp();
  if (!adminApp) return null;

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    return decoded.uid;
  } catch {
    return null;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function getTelegramEnv(): { botToken: string; chatId: string } | null {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || '';
  if (!botToken || !chatId) return null;
  return { botToken, chatId };
}

async function getTelegramStatus() {
  const env = getTelegramEnv();
  if (!env) {
    return { configured: false, botUsername: null, error: null };
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${env.botToken}/getMe`);
    const data = (await resp.json()) as {
      ok: boolean;
      result?: { username?: string };
      description?: string;
    };
    if (!data.ok) {
      return {
        configured: true,
        botUsername: null,
        error: data.description || 'Token Bot Telegram tidak valid.',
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

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const routePath =
    url.pathname
      .replace(/^\/\.netlify\/functions\/api/, '')
      .replace(/^\/api/, '') || '/';

  if (req.method === 'GET' && routePath === '/health') {
    return jsonResponse({ ok: true });
  }

  if (req.method === 'GET' && routePath === '/auth/status') {
    const uid = await verifyCallerUid(req);
    const telegram = await getTelegramStatus();
    return jsonResponse({
      role: uid ? 'user' : null,
      user: uid ? { id: uid, email: '', name: '' } : null,
      unlockedFolderId: null,
      telegram,
    });
  }

  if (req.method === 'POST' && routePath === '/telegram/upload') {
    const uid = await verifyCallerUid(req);
    if (!uid) {
      return jsonResponse(
        { error: 'Silakan masuk dengan akun Firebase Anda terlebih dahulu.' },
        401
      );
    }

    const env = getTelegramEnv();
    if (!env) {
      return jsonResponse(
        {
          error:
            'TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID belum diatur di Environment Variables Netlify.',
        },
        400
      );
    }

    try {
      const formData = await req.formData();
      const fileEntry = formData.get('photo');
      if (!(fileEntry instanceof Blob)) {
        return jsonResponse({ error: 'Berkas foto tidak ditemukan.' }, 400);
      }

      const rawFilename = formData.get('filename');
      const outputName = cleanFilename(
        typeof rawFilename === 'string' && rawFilename.trim()
          ? rawFilename.trim()
          : 'photo.jpg'
      );
      const captionRaw = formData.get('caption');
      const caption = typeof captionRaw === 'string' ? captionRaw.slice(0, 1000) : outputName;

      const tgForm = new FormData();
      tgForm.append('chat_id', env.chatId);
      tgForm.append('caption', caption);
      tgForm.append('disable_notification', 'true');
      tgForm.append('document', fileEntry, outputName);

      const tgResp = await fetch(`https://api.telegram.org/bot${env.botToken}/sendDocument`, {
        method: 'POST',
        body: tgForm,
      });
      const tgJson = (await tgResp.json()) as {
        ok: boolean;
        description?: string;
        result?: { document?: { file_id?: string } };
      };

      if (!tgResp.ok || !tgJson.ok || !tgJson.result?.document?.file_id) {
        return jsonResponse(
          {
            error: `Gagal mengirim ke Bot Telegram: ${tgJson.description || tgResp.statusText}`,
          },
          502
        );
      }

      return jsonResponse(
        {
          storageProvider: 'telegram',
          telegramFileId: tgJson.result.document.file_id,
          fileSize: fileEntry.size,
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
    const fileId = decodeURIComponent(routePath.slice('/telegram/file/'.length)).trim();
    if (!fileId || !/^[a-zA-Z0-9_-]{8,256}$/.test(fileId)) {
      return jsonResponse({ error: 'ID berkas Telegram tidak valid.' }, 400);
    }

    const env = getTelegramEnv();
    if (!env) {
      return jsonResponse(
        { error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi pada server Netlify.' },
        500
      );
    }

    try {
      const metaResp = await fetch(
        `https://api.telegram.org/bot${env.botToken}/getFile?file_id=${encodeURIComponent(fileId)}`
      );
      const metaJson = (await metaResp.json()) as {
        ok: boolean;
        description?: string;
        result?: { file_path?: string };
      };

      if (!metaResp.ok || !metaJson.ok || !metaJson.result?.file_path) {
        return jsonResponse(
          { error: metaJson.description || 'Gagal mengambil berkas dari Telegram.' },
          502
        );
      }

      const binResp = await fetch(
        `https://api.telegram.org/file/bot${env.botToken}/${metaJson.result.file_path}`
      );
      if (!binResp.ok || !binResp.body) {
        return jsonResponse({ error: 'Gagal mengunduh gambar dari Telegram.' }, 502);
      }

      const headers = new Headers();
      headers.set('Content-Type', 'image/jpeg');
      headers.set('Cache-Control', 'private, max-age=3600');

      const download = url.searchParams.get('download') === '1';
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
