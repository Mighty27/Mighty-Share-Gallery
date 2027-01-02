import type {
  AnalyticsEventRecord,
  AnalyticsRange,
  AnalyticsSeriesPoint,
  Folder,
  FolderItem,
  FolderStatus,
  MediaItem,
  PhotoItem,
  WorkspaceSettings,
} from '../types';

const THEME_STORAGE_KEY = 'mightyshare_theme_v1';
const SETTINGS_KEY_PREFIX = 'mightyshare_settings_v1_';
export const LAST_ACTIVITY_STORAGE_KEY = 'mightyshare_last_activity_v1';
export const IDLE_LOGOUT_TIMEOUT_MS = 30 * 60 * 1000; // 30 menit

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  workspaceName: 'Mighty Share Workspace',
  shareDomain: 'mightyshare.id',
  allowOriginalDownload: true,
  autoWatermark: false,
  defaultExpiryDays: 0,
  trashRetentionDays: 30,
  storageLimitMb: 5120,
  allowClientProofing: true,
};

export type ThemeMode = 'light' | 'dark';

export function getLastSessionActivity(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function touchSessionActivity(nowMs = Date.now()): number {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(nowMs));
    } catch {
      // ignore storage quota errors
    }
  }
  return nowMs;
}

export function clearSessionActivity(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    // ignore storage access errors
  }
}

export function isIdleSessionExpired(
  timeoutMs = IDLE_LOGOUT_TIMEOUT_MS,
  nowMs = Date.now()
): boolean {
  const last = getLastSessionActivity();
  if (last === null) return false;
  return nowMs - last >= timeoutMs;
}

export function purgeLegacyDemoStorage(): void {
  if (typeof window === 'undefined') return;
  const legacyKeys = [
    'mightyshare_demo_session_v1',
    'mightyshare_demo_workspace_v1',
    'mightyshare_demo_proofing_v1',
    'mightyshare_settings_v1_usr_demo_studio',
    'mightyshare_settings_v1_demo',
  ];
  try {
    for (const key of legacyKeys) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('mightyshare_fb_overlay_v1_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access errors
  }
}

export function slugifyWorkspaceName(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned.length >= 2 ? cleaned : `folder-${Math.random().toString(16).slice(2, 6)}`;
}

export function getStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage quota errors
  }
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function loadWorkspaceSettings(userId: string): WorkspaceSettings {
  if (typeof window === 'undefined') return DEFAULT_WORKSPACE_SETTINGS;
  try {
    const raw = window.localStorage.getItem(`${SETTINGS_KEY_PREFIX}${userId}`);
    if (!raw) return DEFAULT_WORKSPACE_SETTINGS;
    return { ...DEFAULT_WORKSPACE_SETTINGS, ...(JSON.parse(raw) as Partial<WorkspaceSettings>) };
  } catch {
    return DEFAULT_WORKSPACE_SETTINGS;
  }
}

export function saveWorkspaceSettings(userId: string, settings: WorkspaceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${SETTINGS_KEY_PREFIX}${userId}`, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function buildTelegramFileUrl(
  fileId: string,
  readSeal?: string | null,
  options?: { thumb?: boolean; download?: boolean; name?: string }
): string {
  const base = `/api/telegram/file/${encodeURIComponent(fileId)}`;
  const params = new URLSearchParams();
  if (options?.thumb) params.set('thumb', '1');
  if (options?.download) params.set('download', '1');
  if (options?.name) params.set('name', options.name);
  if (readSeal && readSeal.trim().length > 0) {
    params.set('seal', readSeal.trim());
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function mapFolderItemToPrdFolder(
  item: FolderItem,
  metrics?: { visits: number; downloads: number },
  deletedAtOverride?: string | null
): Folder {
  const status: FolderStatus = item.visibility ?? (item.isPublic ? 'public' : 'protected');
  const resolvedDeletedAt =
    deletedAtOverride !== undefined ? deletedAtOverride : item.deletedAt ?? null;
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    description: item.description,
    status,
    // Use real recorded metrics (0 when none yet) instead of fabricated numbers
    visits: metrics?.visits ?? 0,
    downloads: metrics?.downloads ?? 0,
    expiresAt: item.expiresAt ?? null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt || item.createdAt,
    deletedAt: resolvedDeletedAt,
    ownerId: item.ownerId,
    ownerName: item.ownerName,
    workspaceId: item.workspaceId ?? null,
    sourceWorkspaceId: item.sourceWorkspaceId ?? null,
    coverTelegramFileId: item.coverTelegramFileId || item.coverPhotoId || undefined,
    coverUrl: item.coverAssetUrl,
    firestorePhotoCount: item.photoCount,
    firestoreBytes: item.totalBytes || 0,
  };
}

export function mapPhotoItemToMediaItem(
  photo: PhotoItem,
  downloadsCount = 0,
  deletedAtOverride?: string | null,
  workspaceReadSeal?: string | null
): MediaItem {
  const effectiveSeal = photo.readSeal ?? workspaceReadSeal ?? null;
  const previewUrl = photo.assetUrl
    ? photo.assetUrl
    : photo.thumbTelegramFileId
    ? buildTelegramFileUrl(photo.thumbTelegramFileId, effectiveSeal)
    : photo.telegramFileId
    ? buildTelegramFileUrl(photo.telegramFileId, effectiveSeal)
    : `/api/photos/${encodeURIComponent(photo.id)}/view`;

  const fullUrl = photo.assetUrl
    ? photo.assetUrl
    : photo.telegramFileId
    ? buildTelegramFileUrl(photo.telegramFileId, effectiveSeal)
    : `/api/photos/${encodeURIComponent(photo.id)}/view`;

  return {
    id: photo.id,
    folderId: photo.folderId,
    title: photo.title,
    url: fullUrl,
    thumbnailUrl: previewUrl,
    mimeType: 'image/jpeg',
    dimensions:
      photo.width && photo.height ? `${photo.width}×${photo.height}` : 'Resolusi Penuh',
    sizeMb: Number(((photo.fileSize || 0) / (1024 * 1024)).toFixed(2)),
    downloads: downloadsCount,
    uploadedAt: photo.createdAt,
    deletedAt: deletedAtOverride !== undefined ? deletedAtOverride : photo.deletedAt ?? null,
    originalFilename: photo.originalFilename,
    originalFormat: photo.originalFormat,
    wasRaw: photo.wasRaw,
    telegramFileId: photo.telegramFileId,
    thumbTelegramFileId: photo.thumbTelegramFileId,
    readSeal: effectiveSeal || undefined,
    exif: photo.exif,
    tags: photo.tags,
    storageProvider: photo.storageProvider,
  };
}

export function buildRealAnalyticsSeries(
  range: AnalyticsRange,
  events: AnalyticsEventRecord[]
): AnalyticsSeriesPoint[] {
  const now = new Date();
  const buckets = new Map<string, { label: string; visits: number; downloads: number }>();

  const toDayKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const toMonthKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

  if (range === '7d') {
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      buckets.set(toDayKey(d), { label: dayNames[d.getDay()], visits: 0, downloads: 0 });
    }
    for (const ev of events) {
      const k = toDayKey(new Date(ev.createdAt));
      const b = buckets.get(k);
      if (b) {
        if (ev.type === 'visit') b.visits += ev.count;
        else b.downloads += ev.count;
      }
    }
  } else if (range === '30d') {
    for (let i = 5; i >= 0; i--) {
      const end = new Date(now.getTime() - i * 5 * 86400000);
      const label = end.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
      buckets.set(`b_${i}`, { label, visits: 0, downloads: 0 });
    }
    for (const ev of events) {
      const ageDays = Math.floor((now.getTime() - new Date(ev.createdAt).getTime()) / 86400000);
      if (ageDays >= 0 && ageDays < 30) {
        const idx = Math.floor(ageDays / 5);
        const b = buckets.get(`b_${idx}`);
        if (b) {
          if (ev.type === 'visit') b.visits += ev.count;
          else b.downloads += ev.count;
        }
      }
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = d.toLocaleDateString('id-ID', { month: 'short' });
      buckets.set(toMonthKey(d), { label, visits: 0, downloads: 0 });
    }
    for (const ev of events) {
      const k = toMonthKey(new Date(ev.createdAt));
      const b = buckets.get(k);
      if (b) {
        if (ev.type === 'visit') b.visits += ev.count;
        else b.downloads += ev.count;
      }
    }
  }

  return Array.from(buckets.values());
}

export function computePeriodDelta(
  events: AnalyticsEventRecord[],
  type: 'visit' | 'download',
  days = 7
): { current: number; previous: number; percentText: string | null } {
  const nowMs = Date.now();
  const windowMs = days * 86400000;
  let current = 0;
  let previous = 0;

  for (const ev of events) {
    if (ev.type !== type) continue;
    const t = new Date(ev.createdAt).getTime();
    const age = nowMs - t;
    if (age >= 0 && age < windowMs) current += ev.count;
    else if (age >= windowMs && age < windowMs * 2) previous += ev.count;
  }

  if (previous === 0) {
    return { current, previous, percentText: current > 0 ? `+${current} dalam ${days} hari` : null };
  }
  const pct = (((current - previous) / previous) * 100).toFixed(1);
  return { current, previous, percentText: `${Number(pct) >= 0 ? '+' : ''}${pct}% dibanding periode lalu` };
}

export function computeRemainingRetentionDays(
  deletedAt: string | null | undefined,
  retentionDays: number
): number {
  if (!deletedAt) return retentionDays;
  const elapsedMs = Math.max(0, Date.now() - new Date(deletedAt).getTime());
  const elapsedDays = Math.floor(elapsedMs / (24 * 60 * 60 * 1000));
  return Math.max(0, retentionDays - elapsedDays);
}

export function formatRelativeIndonesian(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'Baru saja';
  if (min < 60) return `${min} mnt lalu`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} hari lalu`;
  return new Date(iso).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function isFolderExpired(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts < Date.now();
}
