import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  callTelegramApi,
  cleanEnvValue,
  consumeOrReadManagedPairing,
  generateTeamInviteCode,
  getManagerBotConfig,
  hashTeamInviteCode,
  normalizeTeamInviteCode,
  processManagedBotUpdate,
  sanitizeBotUsernameSuggestion,
  sealPayload,
  unsealPayload,
  type TelegramUpdateLite,
} from './workspaceBotService.js';

export type ServerlessRuntime = 'node' | 'vercel' | 'netlify';

export interface ServerlessApiOptions {
  firebaseProjectId?: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

// Basic per-instance sliding-window rate limiter for proxy & API endpoints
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
    new URL('./firebase-applet-config.json', import.meta.url),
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

export async function verifyCallerUid(
  req: Request,
  overrideProjectId?: string
): Promise<string | null> {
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

async function parseJsonBody<T>(req: Request): Promise<T | null> {
  try {
    const raw = await req.text();
    if (!raw || raw.length > 256 * 1024) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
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

export async function handleOnboardingTeamAndManagedBotRoutes(
  req: Request,
  routePath: string,
  runtime: ServerlessRuntime,
  options?: ServerlessApiOptions
): Promise<Response | null> {
  // 1. Onboarding workspace metadata preparation
  if (req.method === 'POST' && routePath === '/onboarding/create-workspace') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' }, 401);
    }
    const body = await parseJsonBody<{ workspaceName?: string; botDisplayName?: string }>(req);
    const workspaceName = (body?.workspaceName || '').trim().slice(0, 100);
    if (workspaceName.length < 2) {
      return jsonResponse({ error: 'Nama workspace minimal 2 karakter.' }, 400);
    }
    const workspaceId = `ws_${crypto.randomBytes(8).toString('hex')}`;
    const botDisplayName = (body?.botDisplayName || workspaceName).trim().slice(0, 64);
    const suggestedBotUsername = sanitizeBotUsernameSuggestion(workspaceName, uid);

    return jsonResponse({
      workspaceId,
      workspaceName,
      botDisplayName,
      suggestedBotUsername,
    });
  }

  // 2. Team invite code generation / normalization
  if (req.method === 'POST' && routePath === '/teams/invite') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' }, 401);
    }
    const body = await parseJsonBody<{ workspaceId?: string }>(req);
    const workspaceId = (body?.workspaceId || '').trim();
    if (!workspaceId || !/^[a-zA-Z0-9_-]{4,128}$/.test(workspaceId)) {
      return jsonResponse({ error: 'ID workspace tidak valid.' }, 400);
    }
    const inviteCode = generateTeamInviteCode();
    const codeHash = hashTeamInviteCode(inviteCode);
    return jsonResponse({ inviteCode, codeHash, workspaceId, serverNowMs: Date.now() });
  }

  // 3. Team join code format validation & hashing
  if (req.method === 'POST' && routePath === '/teams/join') {
    const ip = getClientIp(req);
    if (!checkRateLimit(`team-join:${ip}`, 30, 60_000)) {
      return jsonResponse({ error: 'Terlalu banyak percobaan kode tim. Coba lagi sebentar.' }, 429);
    }
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Silakan masuk terlebih dahulu sebelum bergabung ke tim.' }, 401);
    }
    const body = await parseJsonBody<{ inviteCode?: string }>(req);
    const normalizedCode = normalizeTeamInviteCode(body?.inviteCode || '');
    if (!/^MSG-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalizedCode)) {
      return jsonResponse(
        { error: 'Format kode tim tidak valid. Gunakan format seperti MSG-XXXX-XXXX.' },
        400
      );
    }
    const codeHash = hashTeamInviteCode(normalizedCode);
    return jsonResponse({ normalizedCode, codeHash });
  }

  // Team REST endpoint stubs (Starter Tier executes authorized Firestore operations via client SDK + firestore.rules)
  if (
    routePath === '/teams/members' ||
    routePath.startsWith('/teams/members/')
  ) {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid.' }, 401);
    }
    return jsonResponse({
      mode: 'client-firestore',
      uid,
      message: 'Operasi anggota tim dijalankan langsung melalui Firestore Security Rules.',
    });
  }

  // 4. Managed Bot pair-init
  if (req.method === 'POST' && routePath === '/telegram/pair-init') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' }, 401);
    }
    const body = await parseJsonBody<{
      workspaceId?: string;
      workspaceName?: string;
      botDisplayName?: string;
      suggestedUsername?: string;
    }>(req);

    const workspaceId = (body?.workspaceId || '').trim();
    const workspaceName = (body?.workspaceName || 'Mighty Share Studio').trim().slice(0, 100);
    const botName = (body?.botDisplayName || workspaceName).trim().slice(0, 64);
    if (!workspaceId || !/^[a-zA-Z0-9_-]{4,128}$/.test(workspaceId)) {
      return jsonResponse({ error: 'Workspace ID tidak valid.' }, 400);
    }

    const rawUsername = (body?.suggestedUsername || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_]/g, '_');
    const suggestedUsername =
      rawUsername.length >= 5 && rawUsername.toLowerCase().endsWith('_bot')
        ? rawUsername.slice(0, 32)
        : sanitizeBotUsernameSuggestion(workspaceName, uid);

    const manager = getManagerBotConfig();
    const nonce = crypto.randomBytes(12).toString('hex');

    try {
      const pairingTicket = sealPayload(
        {
          scope: 'pairing-ticket',
          uid,
          workspaceId,
          nonce,
          suggestedUsername,
          botName,
          exp: Date.now() + 20 * 60 * 1000,
        },
        runtime
      );

      if (!manager.configured) {
        return jsonResponse({
          managerConfigured: false,
          managerUsername: null,
          nonce,
          pairingTicket,
          suggestedUsername,
          botName,
          deepLink: null,
          message:
            'TELEGRAM_MANAGER_BOT_TOKEN dan TELEGRAM_MANAGER_BOT_USERNAME belum diset di server. Gunakan opsi "Input Token Manual" di bawah.',
        });
      }

      const deepLink = `https://t.me/newbot/${encodeURIComponent(
        manager.username
      )}/${encodeURIComponent(suggestedUsername)}?name=${encodeURIComponent(botName)}`;

      return jsonResponse({
        managerConfigured: true,
        managerUsername: manager.username,
        nonce,
        pairingTicket,
        suggestedUsername,
        botName,
        deepLink,
      });
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Gagal menyiapkan tiket pembuatan bot.',
        },
        500
      );
    }
  }

  // 5. Telegram Managed Bot Webhook (X-Telegram-Bot-Api-Secret-Token verified)
  if (req.method === 'POST' && routePath === '/telegram/manager-webhook') {
    const manager = getManagerBotConfig();
    if (!manager.configured) {
      return jsonResponse({ error: 'Manager bot belum dikonfigurasi.' }, 503);
    }

    if (manager.webhookSecret) {
      const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
      const a = Buffer.from(incomingSecret);
      const b = Buffer.from(manager.webhookSecret);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return jsonResponse({ error: 'Secret token webhook Telegram tidak valid.' }, 403);
      }
    }

    const update = await parseJsonBody<TelegramUpdateLite>(req);
    if (!update) {
      return jsonResponse({ ok: false }, 400);
    }

    await processManagedBotUpdate(update, manager.token);
    return jsonResponse({ ok: true });
  }

  // 6. Managed Bot pair-status polling
  if (req.method === 'GET' && routePath === '/telegram/pair-status') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid.' }, 401);
    }
    const url = new URL(req.url, 'https://localhost');
    const ticketRaw = url.searchParams.get('ticket') || '';
    const ticket = unsealPayload<Extract<import('./workspaceBotService.js').SealedPayload, { scope: 'pairing-ticket' }>>(
      ticketRaw,
      'pairing-ticket',
      runtime
    );
    if (!ticket || ticket.uid !== uid) {
      return jsonResponse({ error: 'Tiket pairing tidak valid atau sudah kedaluwarsa.' }, 400);
    }

    let matched = consumeOrReadManagedPairing(ticket.suggestedUsername);
    const manager = getManagerBotConfig();

    // If webhook memory store does not have it yet, check getUpdates as a serverless-friendly fallback
    if (!matched && manager.configured) {
      const updResp = await callTelegramApi<TelegramUpdateLite[]>(
        manager.token,
        'getUpdates',
        { limit: 25, allowed_updates: ['managed_bot', 'message'] }
      );
      if (updResp.ok && Array.isArray(updResp.result)) {
        for (const upd of updResp.result) {
          const processed = await processManagedBotUpdate(upd, manager.token);
          if (
            processed &&
            processed.botUsername.toLowerCase() === ticket.suggestedUsername.toLowerCase()
          ) {
            matched = processed;
          }
        }
      }
    }

    if (!matched) {
      return jsonResponse({ paired: false });
    }

    const botSeal = sealPayload(
      {
        scope: 'bot-draft',
        uid,
        workspaceId: ticket.workspaceId,
        botToken: matched.botToken,
        botUsername: matched.botUsername,
        botId: matched.botId,
        ownerTelegramUserId: matched.ownerTelegramUserId,
        exp: Date.now() + 60 * 60 * 1000,
      },
      runtime
    );

    return jsonResponse({
      paired: true,
      botUsername: matched.botUsername,
      botId: matched.botId,
      telegramUserId: matched.ownerTelegramUserId ?? null,
      botSeal,
    });
  }

  // 7. Manual bot token connect (token is immediately verified & sealed server-side, never returned)
  if (req.method === 'POST' && routePath === '/telegram/manual-connect') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' }, 401);
    }
    const body = await parseJsonBody<{ workspaceId?: string; botToken?: string }>(req);
    const workspaceId = (body?.workspaceId || '').trim();
    const botToken = (body?.botToken || '').trim();

    if (!workspaceId || !/^[a-zA-Z0-9_-]{4,128}$/.test(workspaceId)) {
      return jsonResponse({ error: 'ID workspace tidak valid.' }, 400);
    }
    if (!/^\d{6,14}:[A-Za-z0-9_-]{20,80}$/.test(botToken)) {
      return jsonResponse(
        { error: 'Format token Bot Telegram tidak valid. Pastikan token dari @BotFather benar.' },
        400
      );
    }

    const me = await callTelegramApi<{ id?: number; username?: string; first_name?: string }>(
      botToken,
      'getMe'
    );
    if (!me.ok || !me.result?.id || !me.result?.username) {
      return jsonResponse(
        { error: me.description || 'Token Bot Telegram ditolak oleh server Telegram.' },
        400
      );
    }

    try {
      const botSeal = sealPayload(
        {
          scope: 'bot-draft',
          uid,
          workspaceId,
          botToken,
          botUsername: me.result.username,
          botId: me.result.id,
          exp: Date.now() + 60 * 60 * 1000,
        },
        runtime
      );
      return jsonResponse({
        ok: true,
        botUsername: me.result.username,
        botId: me.result.id,
        botSeal,
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal mengenkripsi kredensial bot.' },
        500
      );
    }
  }

  // 8. Archive Destination (`chat_id`) auto-detection & sealing
  if (req.method === 'POST' && routePath === '/telegram/detect-chat') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid.' }, 401);
    }
    const body = await parseJsonBody<{
      workspaceId?: string;
      botSeal?: string;
      mode?: 'private' | 'channel';
      channelIdentifier?: string;
    }>(req);

    const workspaceId = (body?.workspaceId || '').trim();
    const mode = body?.mode === 'channel' ? 'channel' : 'private';
    const draft = unsealPayload<Extract<import('./workspaceBotService.js').SealedPayload, { scope: 'bot-draft' }>>(
      body?.botSeal || '',
      'bot-draft',
      runtime
    );
    if (!draft || draft.uid !== uid || draft.workspaceId !== workspaceId) {
      return jsonResponse(
        { error: 'Sesi setup bot kedaluwarsa. Ulangi langkah verifikasi bot.' },
        400
      );
    }

    let resolvedChatId = '';
    let resolvedLabel = '';

    if (mode === 'private') {
      const updates = await callTelegramApi<TelegramUpdateLite[]>(
        draft.botToken,
        'getUpdates',
        { limit: 30, allowed_updates: ['message'] }
      );
      if (updates.ok && Array.isArray(updates.result)) {
        const reversed = [...updates.result].reverse();
        for (const u of reversed) {
          if (u.message?.chat?.type === 'private' && u.message.chat.id) {
            resolvedChatId = String(u.message.chat.id);
            resolvedLabel = u.message.chat.username
              ? `@${u.message.chat.username}`
              : u.message.chat.first_name || `Chat ${resolvedChatId}`;
            break;
          }
        }
      }
      if (!resolvedChatId && draft.ownerTelegramUserId) {
        // Verify bot can actually reach ownerTelegramUserId (user must have tapped Start)
        const probe = await callTelegramApi<boolean>(draft.botToken, 'sendChatAction', {
          chat_id: draft.ownerTelegramUserId,
          action: 'typing',
        });
        if (probe.ok) {
          resolvedChatId = String(draft.ownerTelegramUserId);
          resolvedLabel = `Chat Pribadi (${resolvedChatId})`;
        }
      }
      if (!resolvedChatId) {
        return jsonResponse({
          found: false,
          message:
            'Belum terdeteksi pesan /start di bot baru Anda. Buka bot di Telegram, tekan Start, lalu klik periksa lagi.',
        });
      }
    } else {
      const rawIdentifier = (body?.channelIdentifier || '').trim();
      if (rawIdentifier) {
        const normalizedTarget =
          rawIdentifier.startsWith('@') || /^-?\d+$/.test(rawIdentifier)
            ? rawIdentifier
            : `@${rawIdentifier}`;
        const chatResp = await callTelegramApi<{
          id?: number;
          title?: string;
          username?: string;
          type?: string;
        }>(draft.botToken, 'getChat', { chat_id: normalizedTarget });
        if (!chatResp.ok || !chatResp.result?.id) {
          return jsonResponse(
            {
              found: false,
              message:
                chatResp.description ||
                'Channel tidak ditemukan. Pastikan bot sudah ditambahkan sebagai Admin Channel.',
            },
            400
          );
        }
        const memberResp = await callTelegramApi<{ status?: string }>(
          draft.botToken,
          'getChatMember',
          { chat_id: chatResp.result.id, user_id: draft.botId }
        );
        if (
          !memberResp.ok ||
          !['administrator', 'creator'].includes(memberResp.result?.status || '')
        ) {
          return jsonResponse(
            {
              found: false,
              message: `Bot @${draft.botUsername} belum berstatus Administrator di channel "${
                chatResp.result.title || normalizedTarget
              }".`,
            },
            400
          );
        }
        resolvedChatId = String(chatResp.result.id);
        resolvedLabel =
          chatResp.result.title ||
          (chatResp.result.username ? `@${chatResp.result.username}` : resolvedChatId);
      } else {
        // Auto-detect channel from recent my_chat_member or channel_post updates
        const updates = await callTelegramApi<TelegramUpdateLite[]>(
          draft.botToken,
          'getUpdates',
          { limit: 30, allowed_updates: ['my_chat_member', 'channel_post'] }
        );
        if (updates.ok && Array.isArray(updates.result)) {
          const reversed = [...updates.result].reverse();
          for (const u of reversed) {
            const chat = u.my_chat_member?.chat || u.channel_post?.chat;
            const status = u.my_chat_member?.new_chat_member?.status;
            if (
              chat?.id &&
              (chat.type === 'channel' || chat.type === 'supergroup') &&
              (!status || status === 'administrator' || status === 'creator')
            ) {
              resolvedChatId = String(chat.id);
              resolvedLabel =
                chat.title || (chat.username ? `@${chat.username}` : `Channel ${resolvedChatId}`);
              break;
            }
          }
        }
        if (!resolvedChatId) {
          return jsonResponse({
            found: false,
            message:
              'Channel belum terdeteksi otomatis. Tambahkan bot sebagai Admin di Private Channel lalu kirim 1 pesan uji di channel tersebut, atau masukkan ID Channel (-100...).',
          });
        }
      }
    }

    const uploadSeal = sealPayload(
      {
        scope: 'upload',
        workspaceId,
        botToken: draft.botToken,
        chatId: resolvedChatId,
        botUsername: draft.botUsername,
      },
      runtime
    );
    const readSeal = sealPayload(
      {
        scope: 'read',
        workspaceId,
        botToken: draft.botToken,
      },
      runtime
    );

    return jsonResponse({
      found: true,
      chatId: resolvedChatId,
      chatTitle: resolvedLabel,
      destinationType: mode === 'channel' ? 'channel' : 'private_chat',
      botUsername: draft.botUsername,
      uploadSeal,
      readSeal,
    });
  }

  // 9. Verify bot + storageChatId live connection
  if (req.method === 'POST' && routePath === '/telegram/verify') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    if (!uid) {
      return jsonResponse({ error: 'Sesi masuk tidak valid.' }, 401);
    }
    const body = await parseJsonBody<{
      workspaceId?: string;
      uploadSeal?: string;
    }>(req);

    const workspaceId = (body?.workspaceId || '').trim();
    const sealed = unsealPayload<Extract<import('./workspaceBotService.js').SealedPayload, { scope: 'upload' }>>(
      body?.uploadSeal || '',
      'upload',
      runtime
    );
    if (!sealed || sealed.workspaceId !== workspaceId) {
      return jsonResponse({ error: 'Konfigurasi bot workspace tidak valid.' }, 400);
    }

    const me = await callTelegramApi<{ username?: string }>(sealed.botToken, 'getMe');
    if (!me.ok) {
      return jsonResponse(
        { error: me.description || 'Bot Telegram tidak merespons getMe.' },
        400
      );
    }

    const chatCheck = await callTelegramApi<{ id?: number; title?: string; username?: string; first_name?: string }>(
      sealed.botToken,
      'getChat',
      { chat_id: sealed.chatId }
    );
    if (!chatCheck.ok) {
      return jsonResponse(
        {
          error:
            chatCheck.description ||
            'Bot tidak dapat mengakses chat/channel tujuan arsip. Pastikan bot sudah di-Start atau menjadi Admin channel.',
        },
        400
      );
    }

    const actionCheck = await callTelegramApi<boolean>(sealed.botToken, 'sendChatAction', {
      chat_id: sealed.chatId,
      action: 'upload_photo',
    });
    if (!actionCheck.ok) {
      return jsonResponse(
        {
          error:
            actionCheck.description ||
            'Bot tidak memiliki izin mengirim media ke tujuan arsip ini.',
        },
        400
      );
    }

    const readSeal = sealPayload(
      {
        scope: 'read',
        workspaceId,
        botToken: sealed.botToken,
      },
      runtime
    );

    return jsonResponse({
      ok: true,
      botUsername: me.result?.username || sealed.botUsername,
      chatTitle:
        chatCheck.result?.title ||
        (chatCheck.result?.username ? `@${chatCheck.result.username}` : chatCheck.result?.first_name) ||
        sealed.chatId,
      uploadSeal: body?.uploadSeal,
      readSeal,
    });
  }

  return null;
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
  const hostLabel = runtime === 'vercel' ? 'Vercel' : runtime === 'netlify' ? 'Netlify' : 'Server';

  if (req.method === 'GET' && routePath === '/health') {
    return jsonResponse({ ok: true, runtime });
  }

  if (req.method === 'GET' && routePath === '/auth/status') {
    const uid = await verifyCallerUid(req, options?.firebaseProjectId);
    const telegram = await getTelegramStatus(hostLabel);
    const manager = getManagerBotConfig();
    return jsonResponse({
      role: uid ? 'user' : null,
      user: uid ? { id: uid, email: '', name: '' } : null,
      unlockedFolderId: null,
      runtime,
      telegram,
      managerBot: {
        configured: manager.configured,
        username: manager.username || null,
      },
    });
  }

  const handledCustom = await handleOnboardingTeamAndManagedBotRoutes(
    req,
    routePath,
    runtime,
    options
  );
  if (handledCustom) return handledCustom;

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

    try {
      const formData = await req.formData();
      const uploadSealRaw = formData.get('uploadSeal');
      const requestedWorkspaceId = formData.get('workspaceId');

      let resolvedCreds: { botToken: string; chatId: string } | null = null;
      if (typeof uploadSealRaw === 'string' && uploadSealRaw.trim()) {
        const unsealed = unsealPayload<Extract<import('./workspaceBotService.js').SealedPayload, { scope: 'upload' }>>(
          uploadSealRaw.trim(),
          'upload',
          runtime
        );
        if (
          !unsealed ||
          (typeof requestedWorkspaceId === 'string' &&
            requestedWorkspaceId.trim() &&
            unsealed.workspaceId !== requestedWorkspaceId.trim())
        ) {
          return jsonResponse(
            { error: 'Kredensial Bot Telegram workspace tidak valid atau kedaluwarsa.' },
            403
          );
        }
        resolvedCreds = { botToken: unsealed.botToken, chatId: unsealed.chatId };
      } else {
        resolvedCreds = getTelegramEnv();
      }

      if (!resolvedCreds) {
        return jsonResponse(
          {
            error: `Bot Telegram workspace belum diatur dan TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID belum diset di Environment Variables ${hostLabel}.`,
          },
          400
        );
      }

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
        tgForm.append('chat_id', resolvedCreds.chatId);
        tgForm.append('caption', caption);
        tgForm.append('disable_notification', 'true');
        tgForm.append('document', freshBlob, outputName);
        if (includeThumb && freshThumbBlob) {
          tgForm.append('thumbnail', freshThumbBlob, 'thumb.jpg');
        }

        const resp = await fetch(`https://api.telegram.org/bot${resolvedCreds.botToken}/sendDocument`, {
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

    const sealParam = url.searchParams.get('seal') || '';
    let botToken = '';
    if (sealParam) {
      const unsealed = unsealPayload<
        Extract<import('./workspaceBotService.js').SealedPayload, { scope: 'read' | 'upload' }>
      >(sealParam, ['read', 'upload'], runtime);
      if (!unsealed) {
        return jsonResponse({ error: 'Token akses media workspace tidak valid.' }, 403);
      }
      botToken = unsealed.botToken;
    } else {
      const env = getTelegramEnv();
      if (!env) {
        return jsonResponse(
          { error: `TELEGRAM_BOT_TOKEN belum dikonfigurasi pada server ${hostLabel}.` },
          500
        );
      }
      botToken = env.botToken;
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
        `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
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
        `https://api.telegram.org/file/bot${botToken}/${filePath}`,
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
