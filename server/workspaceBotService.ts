import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

export function getManagerBotConfig(): {
  token: string;
  username: string;
  webhookSecret: string;
  configured: boolean;
} {
  const token = cleanEnvValue(process.env.TELEGRAM_MANAGER_BOT_TOKEN);
  const username = cleanEnvValue(process.env.TELEGRAM_MANAGER_BOT_USERNAME).replace(/^@+/, '');
  const webhookSecret = cleanEnvValue(process.env.TELEGRAM_WEBHOOK_SECRET);
  return {
    token,
    username,
    webhookSecret,
    configured: Boolean(token && username),
  };
}

let cachedDevKey: Buffer | null = null;

function resolveEncryptionKey(hostRuntime: 'node' | 'vercel' | 'netlify'): Buffer {
  const envKey = cleanEnvValue(
    process.env.TOKEN_ENCRYPTION_KEY || process.env.SESSION_SECRET
  );
  if (envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }

  if (hostRuntime === 'vercel' || hostRuntime === 'netlify' || process.env.NODE_ENV === 'production') {
    throw new Error(
      `TOKEN_ENCRYPTION_KEY belum dikonfigurasi di Environment Variables server (${hostRuntime}).`
    );
  }

  // Local development fallback: persist a random 32-byte key in gitignored storage/.dev_token_key
  if (cachedDevKey) return cachedDevKey;
  const keyFile = path.resolve(process.cwd(), 'storage', '.dev_token_key');
  try {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    if (fs.existsSync(keyFile)) {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedDevKey = Buffer.from(hex, 'hex');
        return cachedDevKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
    cachedDevKey = generated;
    return generated;
  } catch {
    cachedDevKey = crypto.randomBytes(32);
    return cachedDevKey;
  }
}

export type SealedPayload =
  | {
      scope: 'pairing-ticket';
      uid: string;
      workspaceId: string;
      nonce: string;
      suggestedUsername: string;
      botName: string;
      exp: number;
    }
  | {
      scope: 'bot-draft';
      uid: string;
      workspaceId: string;
      botToken: string;
      botUsername: string;
      botId: number;
      ownerTelegramUserId?: number;
      exp: number;
    }
  | {
      scope: 'upload';
      workspaceId: string;
      botToken: string;
      chatId: string;
      botUsername: string;
    }
  | {
      scope: 'read';
      workspaceId: string;
      botToken: string;
    };

export function sealPayload(
  payload: SealedPayload,
  hostRuntime: 'node' | 'vercel' | 'netlify'
): string {
  const key = resolveEncryptionKey(hostRuntime);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function unsealPayload<T extends SealedPayload>(
  token: string,
  expectedScope: T['scope'] | T['scope'][],
  hostRuntime: 'node' | 'vercel' | 'netlify'
): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;

  try {
    const key = resolveEncryptionKey(hostRuntime);
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as SealedPayload;
    const scopes = Array.isArray(expectedScope) ? expectedScope : [expectedScope];
    if (!parsed || !scopes.includes(parsed.scope as T['scope'])) {
      return null;
    }
    if ('exp' in parsed && typeof parsed.exp === 'number' && parsed.exp < Date.now()) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

export interface ManagedPairingEntry {
  botId: number;
  botUsername: string;
  botToken: string;
  ownerTelegramUserId?: number;
  createdAt: number;
}

const PAIRING_TTL_MS = 20 * 60 * 1000;
const pairedManagedBotsByUsername = new Map<string, ManagedPairingEntry>();

function pruneManagedPairings(): void {
  const cutoff = Date.now() - PAIRING_TTL_MS;
  for (const [k, v] of pairedManagedBotsByUsername) {
    if (v.createdAt < cutoff) {
      pairedManagedBotsByUsername.delete(k);
    }
  }
}

export function recordManagedPairing(entry: Omit<ManagedPairingEntry, 'createdAt'>): void {
  pruneManagedPairings();
  const key = entry.botUsername.replace(/^@+/, '').toLowerCase();
  if (!key) return;
  pairedManagedBotsByUsername.set(key, {
    ...entry,
    botUsername: entry.botUsername.replace(/^@+/, ''),
    createdAt: Date.now(),
  });
}

export function consumeOrReadManagedPairing(username: string): ManagedPairingEntry | null {
  pruneManagedPairings();
  const key = username.replace(/^@+/, '').toLowerCase();
  return pairedManagedBotsByUsername.get(key) || null;
}

export function sanitizeBotUsernameSuggestion(workspaceName: string, uid?: string): string {
  const stopWords = new Set([
    'arsip',
    'mighty',
    'share',
    'workspace',
    'studio',
    'studios',
    'galeri',
    'gallery',
    'bot',
  ]);
  const words = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !stopWords.has(w));
  const rawStem = (meaningful[0] || words[0] || 'studio').replace(/[^a-z0-9]/g, '');
  let stem = rawStem.slice(0, 10);
  if (!stem || !/^[a-z]/.test(stem)) {
    stem = stem ? `s${stem}`.slice(0, 10) : 'studio';
  }
  const uidPart = uid
    ? crypto.createHash('sha1').update(uid).digest('hex').slice(0, 2)
    : crypto.randomBytes(1).toString('hex');
  const randPart = crypto.randomBytes(1).toString('hex');
  return `ms_${stem}_${uidPart}${randPart}_bot`;
}

export function generateTeamInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) => {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  };
  return `MSG-${pick(4)}-${pick(4)}`;
}

export function normalizeTeamInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function hashTeamInviteCode(normalizedCode: string): string {
  return crypto
    .createHash('sha256')
    .update(`mightyshare-team:${normalizedCode}`)
    .digest('hex');
}

export async function callTelegramApi<T>(
  botToken: string,
  method: string,
  params?: Record<string, unknown>
): Promise<{ ok: boolean; result?: T; description?: string; errorCode?: number }> {
  const resp = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: params ? 'POST' : 'GET',
    headers: params ? { 'Content-Type': 'application/json' } : undefined,
    body: params ? JSON.stringify(params) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const text = await resp.text();
  try {
    const parsed = JSON.parse(text) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    return {
      ok: Boolean(resp.ok && parsed.ok),
      result: parsed.result,
      description: parsed.description,
      errorCode: parsed.error_code ?? resp.status,
    };
  } catch {
    return {
      ok: false,
      description: `Respons tidak valid dari Telegram API (HTTP ${resp.status}).`,
      errorCode: resp.status,
    };
  }
}

export interface TelegramUpdateLite {
  update_id?: number;
  message?: {
    message_id?: number;
    text?: string;
    from?: { id?: number; username?: string; first_name?: string };
    chat?: { id?: number; type?: string; title?: string; username?: string; first_name?: string };
    managed_bot_created?: {
      bot?: { id?: number; username?: string; first_name?: string };
    };
  };
  channel_post?: {
    chat?: { id?: number; type?: string; title?: string; username?: string };
  };
  my_chat_member?: {
    chat?: { id?: number; type?: string; title?: string; username?: string };
    new_chat_member?: {
      user?: { id?: number; username?: string };
      status?: string;
    };
  };
  managed_bot?: {
    user?: { id?: number; username?: string; first_name?: string };
    bot?: { id?: number; username?: string; first_name?: string };
  };
}

export async function processManagedBotUpdate(
  update: TelegramUpdateLite,
  managerToken: string
): Promise<ManagedPairingEntry | null> {
  const managed = update.managed_bot;
  const legacyCreated = update.message?.managed_bot_created;
  const botInfo = managed?.bot || legacyCreated?.bot;
  const ownerTelegramUserId = managed?.user?.id || update.message?.from?.id;

  if (!botInfo?.id) return null;

  const tokenResp = await callTelegramApi<string>(managerToken, 'getManagedBotToken', {
    user_id: botInfo.id,
  });
  if (!tokenResp.ok || !tokenResp.result) {
    return null;
  }

  let botUsername = (botInfo.username || '').replace(/^@+/, '');
  if (!botUsername) {
    const me = await callTelegramApi<{ id?: number; username?: string }>(tokenResp.result, 'getMe');
    botUsername = (me.result?.username || '').replace(/^@+/, '');
  }
  if (!botUsername) return null;

  const entry: Omit<ManagedPairingEntry, 'createdAt'> = {
    botId: botInfo.id,
    botUsername,
    botToken: tokenResp.result,
    ownerTelegramUserId,
  };
  recordManagedPairing(entry);
  return { ...entry, createdAt: Date.now() };
}
