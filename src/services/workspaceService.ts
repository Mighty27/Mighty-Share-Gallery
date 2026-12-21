import {
  DEFAULT_WORKSPACE_SETTINGS,
  DEMO_WORKSPACE_CREDENTIALS,
  INITIAL_DEMO_ACTIVITIES,
  INITIAL_DEMO_FOLDERS,
  INITIAL_DEMO_MEDIA,
} from '../data/mockWorkspace';
import type {
  ActivityLog,
  AuthSession,
  Folder,
  FolderItem,
  FolderStatus,
  MediaItem,
  PhotoItem,
  WorkspaceSettings,
} from '../types';

const THEME_STORAGE_KEY = 'mightyshare_theme_v1';
const DEMO_SESSION_KEY = 'mightyshare_demo_session_v1';
const DEMO_DATA_KEY = 'mightyshare_demo_workspace_v1';
const SETTINGS_KEY_PREFIX = 'mightyshare_settings_v1_';
const FB_OVERLAY_PREFIX = 'mightyshare_fb_overlay_v1_';

export type ThemeMode = 'light' | 'dark';

export interface DemoWorkspaceState {
  folders: Folder[];
  media: MediaItem[];
  activities: ActivityLog[];
}

export interface FirebaseOverlayState {
  trashedFolders: Record<string, Folder>;
  trashedMedia: Record<string, MediaItem>;
  folderMetrics: Record<string, { visits: number; downloads: number }>;
  mediaDownloads: Record<string, number>;
  privateFolderIds: Record<string, boolean>;
  activities: ActivityLog[];
}

export async function hashWorkspaceSecret(folderId: string, secret: string): Promise<string> {
  const payload = new TextEncoder().encode(`mightyshare-secret:${folderId}:${secret.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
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

export function getStoredDemoSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(DEMO_SESSION_KEY) ||
      window.sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.isAuthenticated && parsed.user ? parsed : null;
  } catch {
    return null;
  }
}

export function saveDemoSession(remember: boolean): AuthSession {
  const session: AuthSession = {
    isAuthenticated: true,
    mode: 'demo',
    user: {
      id: 'usr_demo_studio',
      name: DEMO_WORKSPACE_CREDENTIALS.name,
      email: DEMO_WORKSPACE_CREDENTIALS.email,
      role: 'admin',
    },
    token: 'demo-workspace-token',
  };
  try {
    const serialized = JSON.stringify(session);
    if (remember) {
      window.localStorage.setItem(DEMO_SESSION_KEY, serialized);
      window.sessionStorage.removeItem(DEMO_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(DEMO_SESSION_KEY, serialized);
      window.localStorage.removeItem(DEMO_SESSION_KEY);
    }
  } catch {
    // ignore
  }
  return session;
}

export function clearDemoSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEMO_SESSION_KEY);
    window.sessionStorage.removeItem(DEMO_SESSION_KEY);
  } catch {
    // ignore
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

export function loadDemoWorkspaceState(): DemoWorkspaceState {
  if (typeof window === 'undefined') {
    return {
      folders: INITIAL_DEMO_FOLDERS,
      media: INITIAL_DEMO_MEDIA,
      activities: INITIAL_DEMO_ACTIVITIES,
    };
  }
  try {
    const raw = window.localStorage.getItem(DEMO_DATA_KEY);
    if (!raw) {
      const seed: DemoWorkspaceState = {
        folders: INITIAL_DEMO_FOLDERS,
        media: INITIAL_DEMO_MEDIA,
        activities: INITIAL_DEMO_ACTIVITIES,
      };
      window.localStorage.setItem(DEMO_DATA_KEY, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<DemoWorkspaceState>;
    return {
      folders: Array.isArray(parsed.folders) ? parsed.folders : INITIAL_DEMO_FOLDERS,
      media: Array.isArray(parsed.media) ? parsed.media : INITIAL_DEMO_MEDIA,
      activities: Array.isArray(parsed.activities) ? parsed.activities : INITIAL_DEMO_ACTIVITIES,
    };
  } catch {
    return {
      folders: INITIAL_DEMO_FOLDERS,
      media: INITIAL_DEMO_MEDIA,
      activities: INITIAL_DEMO_ACTIVITIES,
    };
  }
}

export function saveDemoWorkspaceState(state: DemoWorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_DATA_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadFirebaseOverlay(userId: string): FirebaseOverlayState {
  const empty: FirebaseOverlayState = {
    trashedFolders: {},
    trashedMedia: {},
    folderMetrics: {},
    mediaDownloads: {},
    privateFolderIds: {},
    activities: [],
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(`${FB_OVERLAY_PREFIX}${userId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<FirebaseOverlayState>;
    return {
      trashedFolders: parsed.trashedFolders || {},
      trashedMedia: parsed.trashedMedia || {},
      folderMetrics: parsed.folderMetrics || {},
      mediaDownloads: parsed.mediaDownloads || {},
      privateFolderIds: parsed.privateFolderIds || {},
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    };
  } catch {
    return empty;
  }
}

export function saveFirebaseOverlay(userId: string, state: FirebaseOverlayState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${FB_OVERLAY_PREFIX}${userId}`, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function mapFolderItemToPrdFolder(
  item: FolderItem,
  metrics?: { visits: number; downloads: number },
  deletedAt: string | null = null
): Folder {
  const status: FolderStatus = item.isPublic ? 'public' : 'protected';
  return {
    id: item.id,
    name: item.name,
    slug: item.slug,
    description: item.description,
    status,
    visits: metrics?.visits ?? Math.max(12, item.photoCount * 9),
    downloads: metrics?.downloads ?? Math.max(0, item.photoCount * 3),
    expiresAt: null,
    createdAt: item.createdAt,
    updatedAt: item.createdAt,
    deletedAt,
    ownerId: item.ownerId,
    ownerName: item.ownerName,
    coverTelegramFileId: item.coverTelegramFileId || item.coverPhotoId || undefined,
    coverUrl: item.coverAssetUrl,
    firestorePhotoCount: item.photoCount,
    firestoreBytes: item.totalBytes || 0,
  };
}

export function mapPhotoItemToMediaItem(
  photo: PhotoItem,
  downloadsCount = 0,
  deletedAt: string | null = null
): MediaItem {
  const previewUrl = photo.assetUrl
    ? photo.assetUrl
    : photo.thumbTelegramFileId
    ? `/api/telegram/file/${encodeURIComponent(photo.thumbTelegramFileId)}`
    : photo.telegramFileId
    ? `/api/telegram/file/${encodeURIComponent(photo.telegramFileId)}`
    : `/api/photos/${encodeURIComponent(photo.id)}/view`;

  const fullUrl = photo.assetUrl
    ? photo.assetUrl
    : photo.telegramFileId
    ? `/api/telegram/file/${encodeURIComponent(photo.telegramFileId)}`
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
    deletedAt,
    originalFilename: photo.originalFilename,
    originalFormat: photo.originalFormat,
    wasRaw: photo.wasRaw,
    telegramFileId: photo.telegramFileId,
    thumbTelegramFileId: photo.thumbTelegramFileId,
    exif: photo.exif,
    storageProvider: photo.storageProvider,
  };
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
