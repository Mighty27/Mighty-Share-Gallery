import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onIdTokenChanged, signOut } from 'firebase/auth';
import {
  FolderPlus,
  Loader2,
  Menu,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import { auth, syncUserProfileToFirestore } from './firebase';
import {
  appendCloudActivity,
  createFolderRecord,
  deleteFolderRecord,
  deletePhotoFromFolder,
  deleteProofingSelection,
  getOwnerGalleryKey,
  listCloudActivities,
  listFolderAnalyticsEvents,
  listFolderPhotos,
  listFolderProofingSelections,
  listMyFolders,
  loadCloudWorkspaceSettings,
  movePhotoBetweenFolders,
  restoreFolderRecord,
  restorePhotoRecord,
  saveCloudWorkspaceSettings,
  setFolderCoverPhoto,
  softDeleteFolderRecord,
  softDeletePhotoRecord,
  updateFolderRecord,
  updatePhotoMetadata,
} from './services/firestoreGallery';
import {
  clearDemoSession,
  computeRemainingRetentionDays,
  getStoredDemoSession,
  getStoredTheme,
  hashWorkspaceSecret,
  loadDemoWorkspaceState,
  loadWorkspaceSettings,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  persistTheme,
  saveDemoSession,
  saveDemoWorkspaceState,
  saveWorkspaceSettings,
  type DemoWorkspaceState,
  type ThemeMode,
} from './services/workspaceService';
import { DEFAULT_WORKSPACE_SETTINGS } from './data/mockWorkspace';
import {
  ensureDownloadedJpegExif,
  setDetectedServerRuntime,
} from './utils/clientConverter';
import type {
  ActivityLog,
  AnalyticsEventRecord,
  AuthSession,
  AuthStatus,
  DashboardModule,
  Folder,
  FolderItem,
  FolderStatus,
  MediaItem,
  PhotoItem,
  ProofingSelection,
  UserAccount,
  WorkspaceSettings,
} from './types';
import { AnalyticsLinksView } from './components/AnalyticsLinksView';
import { DashboardOverview } from './components/DashboardOverview';
import { FolderCreateEditModal } from './components/FolderCreateEditModal';
import { FoldersManagerView } from './components/FoldersManagerView';
import { LandingPage } from './components/LandingPage';
import { LoginPage } from './components/LoginPage';
import { MediaGalleryView } from './components/MediaGalleryView';
import { MediaLightboxModal } from './components/MediaLightboxModal';
import {
  MediaUploadDropModal,
  type StagedDemoMediaFile,
} from './components/MediaUploadDropModal';
import { PublicShareView } from './components/PublicShareView';
import { QrCodeModal } from './components/QrCodeModal';
import { RawConverterView } from './components/RawConverterView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TrashView } from './components/TrashView';
import { UploadModal } from './components/UploadModal';

type AppRouteState =
  | { kind: 'landing' }
  | { kind: 'login' }
  | { kind: 'public'; slug: string }
  | { kind: 'workspace'; module: DashboardModule };

const DEMO_PROOFING_KEY = 'mightyshare_demo_proofing_v1';

const MODULE_META: Record<DashboardModule, { title: string; subtitle: string; path: string }> = {
  dashboard: {
    title: 'Ringkasan',
    subtitle: 'Pantau kinerja kunjungan, unduhan, dan folder aktif Anda.',
    path: '/dashboard',
  },
  folders: {
    title: 'Manajemen Folder',
    subtitle: 'Kelola tautan berbagi, status akses, kedaluwarsa, dan QR Code folder.',
    path: '/folders',
  },
  media: {
    title: 'Galeri Media',
    subtitle: 'Telusuri, sortir, edit tag, dan atur seluruh aset visual aktif Anda.',
    path: '/media',
  },
  converter: {
    title: 'Konverter RAW',
    subtitle: 'Ubah berkas RAW kamera ke JPG kualitas penuh dengan EXIF asli utuh.',
    path: '/converter',
  },
  analytics: {
    title: 'Analitik & Tautan',
    subtitle: 'Bandingkan metrik kunjungan, unduhan, dan pilihan favorit klien.',
    path: '/analytics',
  },
  trash: {
    title: 'Sampah',
    subtitle: 'Pulihkan item sementara sebelum masa retensi otomatis berakhir.',
    path: '/trash',
  },
  settings: {
    title: 'Pengaturan',
    subtitle: 'Konfigurasi profil workspace, retensi data, dan diagnostik koneksi.',
    path: '/settings',
  },
};

function parseRouteFromBrowser(): AppRouteState {
  if (typeof window === 'undefined') return { kind: 'landing' };
  const params = new URLSearchParams(window.location.search);
  const querySlug = params.get('folder');
  if (querySlug) return { kind: 'public', slug: querySlug };

  const path = window.location.pathname;
  const shareMatch = path.match(/^\/f\/([^/]+)/);
  if (shareMatch && shareMatch[1]) {
    return { kind: 'public', slug: decodeURIComponent(shareMatch[1]) };
  }

  switch (path) {
    case '/login':
      return { kind: 'login' };
    case '/dashboard':
      return { kind: 'workspace', module: 'dashboard' };
    case '/folders':
      return { kind: 'workspace', module: 'folders' };
    case '/media':
      return { kind: 'workspace', module: 'media' };
    case '/converter':
      return { kind: 'workspace', module: 'converter' };
    case '/analytics':
      return { kind: 'workspace', module: 'analytics' };
    case '/trash':
      return { kind: 'workspace', module: 'trash' };
    case '/settings':
      return { kind: 'workspace', module: 'settings' };
    case '/':
    case '/beranda':
    default:
      return { kind: 'landing' };
  }
}

function makeLocalActivity(
  type: ActivityLog['type'],
  message: string,
  folderId?: string
): ActivityLog {
  return {
    id: `act_${Date.now()}_${Math.random().toString(16).slice(2, 7)}`,
    type,
    message,
    folderId,
    createdAt: new Date().toISOString(),
  };
}

function loadDemoProofing(): ProofingSelection[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DEMO_PROOFING_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProofingSelection[]) : [];
  } catch {
    return [];
  }
}

function saveDemoProofing(items: ProofingSelection[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_PROOFING_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const [route, setRoute] = useState<AppRouteState>(() => parseRouteFromBrowser());
  const [session, setSession] = useState<AuthSession | null>(() => getStoredDemoSession());
  const [authInitialized, setAuthInitialized] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Demo Workspace State
  const [demoWorkspace, setDemoWorkspace] = useState<DemoWorkspaceState>(() =>
    loadDemoWorkspaceState()
  );
  const [demoProofing, setDemoProofing] = useState<ProofingSelection[]>(() =>
    loadDemoProofing()
  );

  // Firebase Cloud State
  const [fbRawFolders, setFbRawFolders] = useState<FolderItem[]>([]);
  const [fbRawPhotos, setFbRawPhotos] = useState<PhotoItem[]>([]);
  const [fbAnalyticsEvents, setFbAnalyticsEvents] = useState<AnalyticsEventRecord[]>([]);
  const [fbProofing, setFbProofing] = useState<ProofingSelection[]>([]);
  const [fbActivities, setFbActivities] = useState<ActivityLog[]>([]);
  const [fbLoading, setFbLoading] = useState(false);
  const [serverRuntime, setServerRuntime] = useState<'node' | 'netlify' | 'vercel' | undefined>(undefined);
  const [telegramStatus, setTelegramStatus] = useState<AuthStatus['telegram']>({
    configured: false,
    botUsername: null,
    error: null,
  });

  // Settings
  const [settings, setSettings] = useState<WorkspaceSettings>(() =>
    DEFAULT_WORKSPACE_SETTINGS
  );

  // Shared UI & Modal State
  const [mediaFolderFilter, setMediaFolderFilter] = useState<string>('all');
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [qrFolder, setQrFolder] = useState<Folder | null>(null);
  const [demoUploadOpen, setDemoUploadOpen] = useState(false);
  const [fbUploadOpen, setFbUploadOpen] = useState(false);
  const [uploadInitialFolderId, setUploadInitialFolderId] = useState<string | undefined>(undefined);
  const [lightboxMedia, setLightboxMedia] = useState<MediaItem | null>(null);
  const [copiedFolderId, setCopiedFolderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    persistTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const syncUrlPath = useCallback((nextPath: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== nextPath || window.location.search) {
      window.history.pushState(null, '', nextPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromBrowser());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load backend runtime & Telegram availability
  useEffect(() => {
    fetch('/api/auth/status')
      .then(async (r) => {
        const contentType = r.headers.get('content-type') || '';
        if (!r.ok || !contentType.includes('application/json')) {
          throw new Error(
            !r.ok
              ? `Endpoint /api/auth/status gagal (HTTP ${r.status}).`
              : 'Endpoint /api/auth/status tidak mengembalikan JSON (periksa routing API).'
          );
        }
        return (await r.json()) as AuthStatus;
      })
      .then((data) => {
        if (data?.runtime) {
          setServerRuntime(data.runtime);
          setDetectedServerRuntime(data.runtime);
        }
        if (data?.telegram) setTelegramStatus(data.telegram);
      })
      .catch((err) => {
        setTelegramStatus({
          configured: false,
          botUsername: null,
          error:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi endpoint /api/auth/status.',
        });
      });
  }, []);

  const recordCloudActivity = useCallback(
    (uid: string, type: ActivityLog['type'], message: string, folderId?: string) => {
      const localItem = makeLocalActivity(type, message, folderId);
      setFbActivities((prev) => [localItem, ...prev].slice(0, 40));
      void appendCloudActivity(uid, { type, message, folderId });
    },
    []
  );

  const loadFirebaseWorkspace = useCallback(async (uid: string) => {
    setFbLoading(true);
    try {
      const [myFolders, cloudSettings, cloudActivities] = await Promise.all([
        listMyFolders(uid),
        loadCloudWorkspaceSettings(uid),
        listCloudActivities(uid),
      ]);

      const mergedSettings: WorkspaceSettings = {
        ...loadWorkspaceSettings(uid),
        ...(cloudSettings || {}),
      };
      setSettings(mergedSettings);
      saveWorkspaceSettings(uid, mergedSettings);
      setFbActivities(cloudActivities);

      // Auto-purge cloud trash items past retention days (best-effort)
      const retentionDays = mergedSettings.trashRetentionDays || 30;
      const expiredFolderIds = new Set<string>();
      for (const f of myFolders) {
        if (f.deletedAt && computeRemainingRetentionDays(f.deletedAt, retentionDays) === 0) {
          expiredFolderIds.add(f.id);
          await deleteFolderRecord(f.id).catch(() => {});
        }
      }
      const survivingFolders = myFolders.filter((f) => !expiredFolderIds.has(f.id));
      setFbRawFolders(survivingFolders);

      const allPhotos: PhotoItem[] = [];
      const allEvents: AnalyticsEventRecord[] = [];
      const allProofing: ProofingSelection[] = [];

      await Promise.all(
        survivingFolders.map(async (f) => {
          try {
            const key = f.isPublic ? 'public' : await getOwnerGalleryKey(f.id);
            const [photos, events, proofs] = await Promise.all([
              listFolderPhotos(f.id, key),
              listFolderAnalyticsEvents(f.id),
              listFolderProofingSelections(f.id),
            ]);

            for (const p of photos) {
              if (p.deletedAt && computeRemainingRetentionDays(p.deletedAt, retentionDays) === 0) {
                await deletePhotoFromFolder({ folder: f, galleryKey: key, photo: p }).catch(() => {});
              } else {
                allPhotos.push(p);
              }
            }
            allEvents.push(...events);
            allProofing.push(...proofs);
          } catch {
            // ignore inaccessible folder
          }
        })
      );

      setFbRawPhotos(allPhotos);
      setFbAnalyticsEvents(allEvents);
      setFbProofing(
        allProofing.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      );
    } finally {
      setFbLoading(false);
    }
  }, []);

  // Sync Firebase Auth listener
  useEffect(() => {
    const unsub = onIdTokenChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          const email = (fbUser.email || '').toLowerCase();
          const name = fbUser.displayName?.trim() || email.split('@')[0] || 'Kreator';
          syncUserProfileToFirestore(fbUser).catch(() => {});
          setSession({
            isAuthenticated: true,
            mode: 'firebase',
            user: { id: fbUser.uid, name, email, role: 'admin' },
            token,
          });
          setSettings(loadWorkspaceSettings(fbUser.uid));
          await loadFirebaseWorkspace(fbUser.uid);
        } catch {
          // ignore
        }
      } else {
        const storedDemo = getStoredDemoSession();
        if (storedDemo) {
          setSession(storedDemo);
          setSettings(loadWorkspaceSettings(storedDemo.user?.id || 'demo'));
        } else {
          setSession(null);
        }
      }
      setAuthInitialized(true);
    });
    return () => unsub();
  }, [loadFirebaseWorkspace]);

  // Redirect URL to /login or /dashboard based on authentication
  useEffect(() => {
    if (route.kind === 'public' || route.kind === 'landing') return;
    if (!authInitialized && !session) return;

    if (route.kind === 'login' && session?.isAuthenticated) {
      setRoute({ kind: 'workspace', module: 'dashboard' });
      syncUrlPath('/dashboard');
      return;
    }

    if (route.kind === 'workspace' && !session?.isAuthenticated) {
      setRoute({ kind: 'login' });
      syncUrlPath('/login');
    }
  }, [route, session, authInitialized, syncUrlPath]);

  const updateDemoWorkspace = useCallback(
    (updater: (prev: DemoWorkspaceState) => DemoWorkspaceState) => {
      setDemoWorkspace((prev) => {
        const next = updater(prev);
        const res = saveDemoWorkspaceState(next);
        if (!res.ok && res.error) {
          showToast(res.error);
        }
        return next;
      });
    },
    [showToast]
  );

  // Aggregate real Firebase visit/download metrics from analyticsEvents
  const fbMetricsMap = useMemo(() => {
    const folderMetrics = new Map<string, { visits: number; downloads: number }>();
    const mediaDownloads = new Map<string, number>();

    for (const ev of fbAnalyticsEvents) {
      const cur = folderMetrics.get(ev.folderId) || { visits: 0, downloads: 0 };
      if (ev.type === 'visit') cur.visits += ev.count;
      else cur.downloads += ev.count;
      folderMetrics.set(ev.folderId, cur);

      if (ev.type === 'download' && ev.photoId) {
        mediaDownloads.set(ev.photoId, (mediaDownloads.get(ev.photoId) || 0) + ev.count);
      }
    }
    return { folderMetrics, mediaDownloads };
  }, [fbAnalyticsEvents]);

  // Unified Folders & Media derived for active UI
  const {
    allFolders,
    activeFolders,
    trashedFolders,
    activeMedia,
    trashedMedia,
    activities,
    proofingSelections,
  } = useMemo(() => {
    if (session?.mode === 'firebase') {
      const mappedFolders: Folder[] = fbRawFolders.map((raw) =>
        mapFolderItemToPrdFolder(
          raw,
          fbMetricsMap.folderMetrics.get(raw.id),
          raw.deletedAt ?? null
        )
      );

      const activeF = mappedFolders.filter((f) => !f.deletedAt);
      const trashedF = mappedFolders.filter((f) => Boolean(f.deletedAt));
      const activeFolderIdSet = new Set(activeF.map((f) => f.id));

      const mappedMedia: MediaItem[] = fbRawPhotos.map((p) =>
        mapPhotoItemToMediaItem(
          p,
          fbMetricsMap.mediaDownloads.get(p.id) || 0,
          p.deletedAt ?? null
        )
      );

      const activeM = mappedMedia.filter(
        (m) => !m.deletedAt && activeFolderIdSet.has(m.folderId)
      );
      const trashedM = mappedMedia.filter((m) => Boolean(m.deletedAt));

      return {
        allFolders: mappedFolders,
        activeFolders: activeF,
        trashedFolders: trashedF,
        activeMedia: activeM,
        trashedMedia: trashedM,
        activities: fbActivities,
        proofingSelections: fbProofing,
      };
    }

    const activeF = demoWorkspace.folders.filter((f) => !f.deletedAt);
    const trashedF = demoWorkspace.folders.filter((f) => Boolean(f.deletedAt));
    const activeFolderIdSet = new Set(activeF.map((f) => f.id));
    const activeM = demoWorkspace.media.filter(
      (m) => !m.deletedAt && activeFolderIdSet.has(m.folderId)
    );
    const trashedM = demoWorkspace.media.filter((m) => Boolean(m.deletedAt));

    return {
      allFolders: demoWorkspace.folders,
      activeFolders: activeF,
      trashedFolders: trashedF,
      activeMedia: activeM,
      trashedMedia: trashedM,
      activities: demoWorkspace.activities,
      proofingSelections: demoProofing,
    };
  }, [
    session?.mode,
    fbRawFolders,
    fbRawPhotos,
    fbMetricsMap,
    fbActivities,
    fbProofing,
    demoWorkspace,
    demoProofing,
  ]);

  const usedStorageMb = useMemo(() => {
    const allM = [...activeMedia, ...trashedMedia];
    return allM.reduce((acc, m) => acc + (m.sizeMb || 0), 0);
  }, [activeMedia, trashedMedia]);

  const trashCount = trashedFolders.length + trashedMedia.length;

  // Navigation Handlers
  const selectModule = useCallback(
    (mod: DashboardModule) => {
      setRoute({ kind: 'workspace', module: mod });
      syncUrlPath(MODULE_META[mod].path);
    },
    [syncUrlPath]
  );

  const handleDemoLogin = useCallback(
    (remember: boolean) => {
      const nextSession = saveDemoSession(remember);
      setSession(nextSession);
      setDemoWorkspace(loadDemoWorkspaceState());
      setDemoProofing(loadDemoProofing());
      setSettings(loadWorkspaceSettings(nextSession.user?.id || 'demo'));
      setRoute({ kind: 'workspace', module: 'dashboard' });
      syncUrlPath('/dashboard');
      showToast('Selamat datang di Mighty Share Workspace.');
      return nextSession;
    },
    [syncUrlPath, showToast]
  );

  const handleFirebaseSuccess = useCallback(
    (fbSession: AuthSession) => {
      setSession(fbSession);
      if (fbSession.user?.id) {
        setSettings(loadWorkspaceSettings(fbSession.user.id));
        void loadFirebaseWorkspace(fbSession.user.id);
      }
      setRoute({ kind: 'workspace', module: 'dashboard' });
      syncUrlPath('/dashboard');
      showToast(`Masuk sebagai ${fbSession.user?.name || 'Kreator'}.`);
    },
    [loadFirebaseWorkspace, syncUrlPath, showToast]
  );

  const handleLogout = useCallback(async () => {
    clearDemoSession();
    try {
      await signOut(auth);
    } catch {
      // ignore if demo mode
    }
    setSession(null);
    setFbRawFolders([]);
    setFbRawPhotos([]);
    setFbAnalyticsEvents([]);
    setFbProofing([]);
    setFbActivities([]);
    setMobileSidebarOpen(false);
    setRoute({ kind: 'login' });
    syncUrlPath('/login');
  }, [syncUrlPath]);

  const handleCopyShareLink = useCallback(
    (folder: Folder) => {
      const origin = window.location.origin;
      const url = `${origin}/f/${encodeURIComponent(folder.slug)}`;
      navigator.clipboard.writeText(url).then(() => {
        setCopiedFolderId(folder.id);
        showToast(`Tautan /f/${folder.slug} berhasil disalin.`);
        window.setTimeout(() => {
          setCopiedFolderId((prev) => (prev === folder.id ? null : prev));
        }, 2200);
      });
    },
    [showToast]
  );

  const handleSaveFolder = async (payload: {
    name: string;
    slug: string;
    description: string;
    status: FolderStatus;
    password?: string;
    expiresAt?: string | null;
  }) => {
    if (!session?.user) return;
    const now = new Date().toISOString();
    const defaultExpiryIso =
      payload.expiresAt !== undefined
        ? payload.expiresAt
        : settings.defaultExpiryDays > 0
        ? new Date(Date.now() + settings.defaultExpiryDays * 86400000).toISOString()
        : null;

    if (session.mode === 'firebase') {
      const isPublic = payload.status === 'public';
      if (editingFolder) {
        const raw = fbRawFolders.find((f) => f.id === editingFolder.id);
        if (!raw) throw new Error('Folder tidak ditemukan.');
        await updateFolderRecord({
          folder: raw,
          name: payload.name,
          description: payload.description,
          isPublic,
          visibility: payload.status,
          pin: payload.password || '',
          ownerId: session.user.id,
          expiresAt: payload.expiresAt,
        });
        recordCloudActivity(
          session.user.id,
          'folder_update',
          `Folder "${payload.name}" diperbarui`,
          raw.id
        );
        await loadFirebaseWorkspace(session.user.id);
        showToast(`Folder "${payload.name}" diperbarui.`);
      } else {
        const created = await createFolderRecord({
          name: payload.name,
          description: payload.description,
          isPublic,
          visibility: payload.status,
          pin: payload.password || '',
          ownerId: session.user.id,
          ownerName: session.user.name,
          expiresAt: defaultExpiryIso,
        });
        recordCloudActivity(
          session.user.id,
          'folder_create',
          `Folder baru "${created.name}" dibuat`,
          created.id
        );
        await loadFirebaseWorkspace(session.user.id);
        showToast(`Folder "${created.name}" berhasil dibuat.`);
      }
      return;
    }

    // Demo mode
    if (editingFolder) {
      const nextPassHash =
        payload.status === 'protected'
          ? payload.password
            ? await hashWorkspaceSecret(editingFolder.id, payload.password)
            : editingFolder.passwordHash
          : undefined;

      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === editingFolder.id
            ? {
                ...f,
                name: payload.name,
                slug: payload.slug,
                description: payload.description,
                status: payload.status,
                passwordHash: nextPassHash,
                expiresAt: payload.expiresAt,
                updatedAt: now,
              }
            : f
        ),
        activities: [
          makeLocalActivity('folder_update', `Folder "${payload.name}" diperbarui`, editingFolder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
      showToast(`Folder "${payload.name}" berhasil diperbarui.`);
    } else {
      const newId = `fld_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
      const passHash =
        payload.status === 'protected' && payload.password
          ? await hashWorkspaceSecret(newId, payload.password)
          : undefined;

      const created: Folder = {
        id: newId,
        name: payload.name,
        slug: payload.slug,
        description: payload.description,
        status: payload.status,
        passwordHash: passHash,
        visits: 0,
        downloads: 0,
        expiresAt: defaultExpiryIso,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: [created, ...prev.folders],
        activities: [
          makeLocalActivity('folder_create', `Folder baru "${created.name}" dibuat`, created.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
      showToast(`Folder "${created.name}" berhasil dibuat.`);
    }
  };

  const handleMoveFolderToTrash = async (folder: Folder) => {
    const now = new Date().toISOString();
    if (session?.mode === 'firebase' && session.user) {
      const deletedAt = await softDeleteFolderRecord(folder.id);
      setFbRawFolders((prev) =>
        prev.map((f) => (f.id === folder.id ? { ...f, deletedAt } : f))
      );
      recordCloudActivity(
        session.user.id,
        'trash_move',
        `Folder "${folder.name}" dipindahkan ke Sampah`,
        folder.id
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folder.id ? { ...f, deletedAt: now, updatedAt: now } : f
        ),
        activities: [
          makeLocalActivity('trash_move', `Folder "${folder.name}" dipindahkan ke Sampah`, folder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`Folder "${folder.name}" dipindahkan ke Sampah.`);
  };

  const handleMoveMediaToTrash = async (media: MediaItem) => {
    const now = new Date().toISOString();
    if (session?.mode === 'firebase' && session.user) {
      const folder = fbRawFolders.find((f) => f.id === media.folderId);
      if (folder) {
        const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
        const deletedAt = await softDeletePhotoRecord({
          folderId: folder.id,
          galleryKey: key,
          photoId: media.id,
        });
        setFbRawPhotos((prev) =>
          prev.map((p) => (p.id === media.id ? { ...p, deletedAt } : p))
        );
      }
      recordCloudActivity(
        session.user.id,
        'trash_move',
        `File "${media.title}" dipindahkan ke Sampah`,
        media.folderId
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) => (m.id === media.id ? { ...m, deletedAt: now } : m)),
        activities: [
          makeLocalActivity('trash_move', `File "${media.title}" dipindahkan ke Sampah`, media.folderId),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    if (lightboxMedia?.id === media.id) setLightboxMedia(null);
    showToast(`"${media.title}" dipindahkan ke Sampah.`);
  };

  const handleBulkMoveToTrash = async (items: MediaItem[]) => {
    if (items.length === 0) return;
    if (session?.mode === 'firebase' && session.user) {
      const keyCache = new Map<string, string>();
      for (const item of items) {
        const folder = fbRawFolders.find((f) => f.id === item.folderId);
        if (!folder) continue;
        let key = keyCache.get(folder.id);
        if (!key) {
          key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
          keyCache.set(folder.id, key);
        }
        const deletedAt = await softDeletePhotoRecord({
          folderId: folder.id,
          galleryKey: key,
          photoId: item.id,
        });
        setFbRawPhotos((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, deletedAt } : p))
        );
      }
      recordCloudActivity(
        session.user.id,
        'trash_move',
        `${items.length} media dipindahkan ke Sampah`
      );
    } else {
      const now = new Date().toISOString();
      const idSet = new Set(items.map((m) => m.id));
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) => (idSet.has(m.id) ? { ...m, deletedAt: now } : m)),
        activities: [
          makeLocalActivity('trash_move', `${items.length} media dipindahkan ke Sampah`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`${items.length} media dipindahkan ke Sampah.`);
  };

  const handleRestoreFolder = async (folder: Folder) => {
    if (session?.mode === 'firebase' && session.user) {
      await restoreFolderRecord(folder.id);
      setFbRawFolders((prev) =>
        prev.map((f) => (f.id === folder.id ? { ...f, deletedAt: null } : f))
      );
      recordCloudActivity(
        session.user.id,
        'trash_restore',
        `Folder "${folder.name}" dipulihkan dari Sampah`,
        folder.id
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folder.id ? { ...f, deletedAt: null } : f
        ),
        activities: [
          makeLocalActivity('trash_restore', `Folder "${folder.name}" dipulihkan dari Sampah`, folder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`Folder "${folder.name}" berhasil dipulihkan.`);
  };

  const handleRestoreMedia = async (media: MediaItem) => {
    if (session?.mode === 'firebase' && session.user) {
      const folder = fbRawFolders.find((f) => f.id === media.folderId);
      if (folder) {
        if (folder.deletedAt) {
          await restoreFolderRecord(folder.id);
          setFbRawFolders((prev) =>
            prev.map((f) => (f.id === folder.id ? { ...f, deletedAt: null } : f))
          );
        }
        const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
        await restorePhotoRecord({
          folderId: folder.id,
          galleryKey: key,
          photoId: media.id,
        });
        setFbRawPhotos((prev) =>
          prev.map((p) => (p.id === media.id ? { ...p, deletedAt: null } : p))
        );
      }
      recordCloudActivity(
        session.user.id,
        'trash_restore',
        `File "${media.title}" dipulihkan dari Sampah`,
        media.folderId
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === media.folderId ? { ...f, deletedAt: null } : f
        ),
        media: prev.media.map((m) =>
          m.id === media.id ? { ...m, deletedAt: null } : m
        ),
        activities: [
          makeLocalActivity('trash_restore', `File "${media.title}" dipulihkan dari Sampah`, media.folderId),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`"${media.title}" berhasil dipulihkan ke folder asalnya.`);
  };

  const handleRestoreAllTrash = async () => {
    if (session?.mode === 'firebase' && session.user) {
      for (const f of trashedFolders) {
        await restoreFolderRecord(f.id);
      }
      for (const m of trashedMedia) {
        const folder = fbRawFolders.find((f) => f.id === m.folderId);
        if (!folder) continue;
        const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
        await restorePhotoRecord({ folderId: folder.id, galleryKey: key, photoId: m.id });
      }
      setFbRawFolders((prev) => prev.map((f) => ({ ...f, deletedAt: null })));
      setFbRawPhotos((prev) => prev.map((p) => ({ ...p, deletedAt: null })));
      recordCloudActivity(
        session.user.id,
        'trash_restore',
        `Seluruh isi Sampah (${trashCount} item) dipulihkan`
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) => ({ ...f, deletedAt: null })),
        media: prev.media.map((m) => ({ ...m, deletedAt: null })),
        activities: [
          makeLocalActivity('trash_restore', `Seluruh isi Sampah (${trashCount} item) dipulihkan`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast('Seluruh item di Sampah berhasil dipulihkan.');
  };

  const handlePurgeFolder = async (folder: Folder) => {
    if (session?.mode === 'firebase' && session.user) {
      await deleteFolderRecord(folder.id);
      recordCloudActivity(
        session.user.id,
        'trash_purge',
        `Folder "${folder.name}" dihapus permanen`
      );
      await loadFirebaseWorkspace(session.user.id);
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.filter((f) => f.id !== folder.id),
        media: prev.media.filter((m) => m.folderId !== folder.id),
        activities: [
          makeLocalActivity('trash_purge', `Folder "${folder.name}" dihapus permanen`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`Folder "${folder.name}" dihapus permanen.`);
  };

  const handlePurgeMedia = async (media: MediaItem) => {
    if (session?.mode === 'firebase' && session.user) {
      const folder = fbRawFolders.find((f) => f.id === media.folderId);
      const photo = fbRawPhotos.find((p) => p.id === media.id);
      if (folder && photo) {
        const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
        await deletePhotoFromFolder({ folder, galleryKey: key, photo });
      }
      recordCloudActivity(
        session.user.id,
        'trash_purge',
        `File "${media.title}" dihapus permanen`
      );
      await loadFirebaseWorkspace(session.user.id);
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.filter((m) => m.id !== media.id),
        activities: [
          makeLocalActivity('trash_purge', `File "${media.title}" dihapus permanen`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`"${media.title}" dihapus permanen.`);
  };

  const handleEmptyTrash = async () => {
    if (session?.mode === 'firebase' && session.user) {
      for (const f of trashedFolders) {
        await deleteFolderRecord(f.id);
      }
      const deletedFolderIds = new Set(trashedFolders.map((f) => f.id));
      for (const m of trashedMedia) {
        if (deletedFolderIds.has(m.folderId)) continue;
        const folder = fbRawFolders.find((f) => f.id === m.folderId);
        const photo = fbRawPhotos.find((p) => p.id === m.id);
        if (folder && photo) {
          const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
          await deletePhotoFromFolder({ folder, galleryKey: key, photo });
        }
      }
      recordCloudActivity(
        session.user.id,
        'trash_purge',
        'Seluruh isi Sampah dikosongkan permanen'
      );
      await loadFirebaseWorkspace(session.user.id);
    } else {
      const trashedFolderIds = new Set(trashedFolders.map((f) => f.id));
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.filter((f) => !f.deletedAt),
        media: prev.media.filter((m) => !m.deletedAt && !trashedFolderIds.has(m.folderId)),
        activities: [
          makeLocalActivity('trash_purge', 'Seluruh isi Sampah dikosongkan permanen'),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast('Sampah berhasil dikosongkan.');
  };

  const recordDownloadCounter = useCallback(
    (folderId: string, mediaId: string, mediaTitle?: string) => {
      if (session?.mode === 'firebase' && session.user) {
        setFbAnalyticsEvents((prev) => [
          {
            id: `evt_local_${Date.now()}`,
            folderId,
            type: 'download',
            photoId: mediaId,
            count: 1,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
        recordCloudActivity(
          session.user.id,
          'download',
          `${mediaTitle || 'File media'} diunduh (resolusi asli)`,
          folderId
        );
      } else {
        updateDemoWorkspace((prev) => ({
          ...prev,
          folders: prev.folders.map((f) =>
            f.id === folderId ? { ...f, downloads: f.downloads + 1 } : f
          ),
          media: prev.media.map((m) =>
            m.id === mediaId ? { ...m, downloads: m.downloads + 1 } : m
          ),
          activities: [
            makeLocalActivity(
              'download',
              `${mediaTitle || 'File media'} diunduh (resolusi asli)`,
              folderId
            ),
            ...prev.activities,
          ].slice(0, 40),
        }));
      }
    },
    [session?.mode, session?.user, recordCloudActivity, updateDemoWorkspace]
  );

  const handleDownloadMedia = async (media: MediaItem) => {
    const base = (media.originalFilename || media.title || 'foto').replace(/\.[^.]+$/, '');
    const fileName = `${base.replace(/[^a-zA-Z0-9._-]/g, '_') || 'foto'}.jpg`;
    const fetchUrl = media.telegramFileId
      ? `/api/telegram/file/${encodeURIComponent(media.telegramFileId)}?download=1&name=${encodeURIComponent(fileName)}`
      : media.url;

    try {
      const resp = await fetch(fetchUrl);
      if (!resp.ok) throw new Error('Gagal mengunduh file');
      const rawBlob = await resp.blob();
      const blob = await ensureDownloadedJpegExif(rawBlob, media);
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 1200);
      recordDownloadCounter(media.folderId, media.id, media.title);
      if (lightboxMedia?.id === media.id) {
        setLightboxMedia((prev) => (prev ? { ...prev, downloads: prev.downloads + 1 } : null));
      }
      showToast(`"${media.title}" berhasil diunduh dengan metadata EXIF.`);
    } catch {
      showToast('Gagal mengunduh berkas media.');
    }
  };

  const handleMoveMediaToFolder = async (media: MediaItem, targetFolderId: string) => {
    if (media.folderId === targetFolderId) return;
    const targetFolder = activeFolders.find((f) => f.id === targetFolderId);
    if (!targetFolder) return;

    if (session?.mode === 'firebase' && session.user) {
      const oldFolder = fbRawFolders.find((f) => f.id === media.folderId);
      const newFolder = fbRawFolders.find((f) => f.id === targetFolderId);
      const photo = fbRawPhotos.find((p) => p.id === media.id);
      if (oldFolder && newFolder && photo) {
        const oldKey = oldFolder.isPublic ? 'public' : await getOwnerGalleryKey(oldFolder.id);
        const newKey = newFolder.isPublic ? 'public' : await getOwnerGalleryKey(newFolder.id);
        await movePhotoBetweenFolders({
          oldFolder,
          oldGalleryKey: oldKey,
          newFolder,
          newGalleryKey: newKey,
          photo,
          ownerId: session.user.id,
        });
        recordCloudActivity(
          session.user.id,
          'folder_update',
          `"${media.title}" dipindahkan ke folder ${targetFolder.name}`,
          targetFolderId
        );
        await loadFirebaseWorkspace(session.user.id);
        setLightboxMedia((prev) => (prev ? { ...prev, folderId: targetFolderId } : null));
      }
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.id === media.id ? { ...m, folderId: targetFolderId } : m
        ),
        activities: [
          makeLocalActivity(
            'folder_update',
            `"${media.title}" dipindahkan ke folder ${targetFolder.name}`,
            targetFolderId
          ),
          ...prev.activities,
        ].slice(0, 40),
      }));
      setLightboxMedia((prev) => (prev ? { ...prev, folderId: targetFolderId } : null));
    }
    showToast(`Media dipindahkan ke "${targetFolder.name}".`);
  };

  const handleBulkMoveToFolder = async (items: MediaItem[], targetFolderId: string) => {
    const targetFolder = activeFolders.find((f) => f.id === targetFolderId);
    if (!targetFolder || items.length === 0) return;

    const movable = items.filter((m) => m.folderId !== targetFolderId);
    if (movable.length === 0) return;

    if (session?.mode === 'firebase' && session.user) {
      const newFolder = fbRawFolders.find((f) => f.id === targetFolderId);
      if (!newFolder) return;
      const newKey = newFolder.isPublic ? 'public' : await getOwnerGalleryKey(newFolder.id);
      const oldKeyCache = new Map<string, string>();
      for (const item of movable) {
        const oldFolder = fbRawFolders.find((f) => f.id === item.folderId);
        const photo = fbRawPhotos.find((p) => p.id === item.id);
        if (!oldFolder || !photo) continue;
        let oldKey = oldKeyCache.get(oldFolder.id);
        if (!oldKey) {
          oldKey = oldFolder.isPublic ? 'public' : await getOwnerGalleryKey(oldFolder.id);
          oldKeyCache.set(oldFolder.id, oldKey);
        }
        await movePhotoBetweenFolders({
          oldFolder,
          oldGalleryKey: oldKey,
          newFolder,
          newGalleryKey: newKey,
          photo,
          ownerId: session.user.id,
        });
      }
      recordCloudActivity(
        session.user.id,
        'folder_update',
        `${movable.length} media dipindahkan ke "${targetFolder.name}"`,
        targetFolderId
      );
      await loadFirebaseWorkspace(session.user.id);
    } else {
      const idSet = new Set(movable.map((m) => m.id));
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          idSet.has(m.id) ? { ...m, folderId: targetFolderId } : m
        ),
        activities: [
          makeLocalActivity(
            'folder_update',
            `${movable.length} media dipindahkan ke "${targetFolder.name}"`,
            targetFolderId
          ),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`${movable.length} media dipindahkan ke "${targetFolder.name}".`);
  };

  const handleUpdateMediaDetails = async (
    media: MediaItem,
    patch: { title: string; tags: string[] }
  ) => {
    if (session?.mode === 'firebase' && session.user) {
      const folder = fbRawFolders.find((f) => f.id === media.folderId);
      if (folder) {
        const key = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
        await updatePhotoMetadata({
          folderId: folder.id,
          galleryKey: key,
          photoId: media.id,
          title: patch.title,
          tags: patch.tags,
        });
        setFbRawPhotos((prev) =>
          prev.map((p) =>
            p.id === media.id ? { ...p, title: patch.title, tags: patch.tags } : p
          )
        );
      }
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.id === media.id ? { ...m, title: patch.title, tags: patch.tags } : m
        ),
      }));
    }
    setLightboxMedia((prev) =>
      prev && prev.id === media.id ? { ...prev, title: patch.title, tags: patch.tags } : prev
    );
    showToast('Judul & tag foto diperbarui.');
  };

  const handleSetAsFolderCover = async (media: MediaItem) => {
    if (session?.mode === 'firebase' && session.user) {
      const photo = fbRawPhotos.find((p) => p.id === media.id);
      if (!photo) return;
      await setFolderCoverPhoto(media.folderId, photo);
      const nextCoverId = photo.thumbTelegramFileId || photo.telegramFileId || '';
      setFbRawFolders((prev) =>
        prev.map((f) =>
          f.id === media.folderId
            ? { ...f, coverTelegramFileId: nextCoverId, coverPhotoId: nextCoverId || null }
            : f
        )
      );
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === media.folderId
            ? { ...f, coverUrl: media.thumbnailUrl || media.url }
            : f
        ),
      }));
    }
    showToast(`"${media.title}" dijadikan sampul folder.`);
  };

  const handleDeleteProofing = async (selection: ProofingSelection) => {
    if (session?.mode === 'firebase') {
      await deleteProofingSelection(selection.folderId, selection.id);
      setFbProofing((prev) => prev.filter((s) => s.id !== selection.id));
    } else {
      setDemoProofing((prev) => {
        const next = prev.filter((s) => s.id !== selection.id);
        saveDemoProofing(next);
        return next;
      });
    }
    showToast('Kiriman pilihan favorit dihapus.');
  };

  const handleDemoUploadFiles = async (
    targetFolderId: string,
    items: StagedDemoMediaFile[]
  ) => {
    const folder = activeFolders.find((f) => f.id === targetFolderId);
    const now = new Date().toISOString();
    const createdMedia: MediaItem[] = items.map((item, idx) => ({
      id: `med_${Date.now()}_${idx}_${Math.random().toString(16).slice(2, 6)}`,
      folderId: targetFolderId,
      title: item.title,
      url: item.previewUrl,
      thumbnailUrl: item.previewUrl,
      mimeType: item.mimeType,
      dimensions: item.dimensions,
      sizeMb: item.sizeMb,
      downloads: 0,
      uploadedAt: now,
      deletedAt: null,
      originalFilename: item.file.name,
      originalFormat: item.originalFormat,
      wasRaw: item.wasRaw,
      exif: item.exif,
    }));

    updateDemoWorkspace((prev) => ({
      ...prev,
      folders: prev.folders.map((f) =>
        f.id === targetFolderId && !f.coverUrl
          ? { ...f, coverUrl: createdMedia[0]?.thumbnailUrl, updatedAt: now }
          : f
      ),
      media: [...createdMedia, ...prev.media],
      activities: [
        makeLocalActivity(
          'upload',
          `${createdMedia.length} media baru diunggah ke ${folder?.name || 'folder'}`,
          targetFolderId
        ),
        ...prev.activities,
      ].slice(0, 40),
    }));
    showToast(`${createdMedia.length} media berhasil diunggah.`);
  };

  const handleOpenUpload = (preferredFolderId?: string) => {
    setUploadInitialFolderId(preferredFolderId || activeFolders[0]?.id);
    if (session?.mode === 'firebase') {
      setFbUploadOpen(true);
    } else {
      setDemoUploadOpen(true);
    }
  };

  const handleSaveSettings = (next: WorkspaceSettings) => {
    setSettings(next);
    if (session?.user?.id) {
      saveWorkspaceSettings(session.user.id, next);
      if (session.mode === 'firebase') {
        void saveCloudWorkspaceSettings(session.user.id, next);
      }
    }
    showToast('Pengaturan workspace berhasil disimpan.');
  };

  const trackPublicVisit = useCallback(
    (folderId: string) => {
      if (session?.mode === 'firebase') {
        setFbAnalyticsEvents((prev) => [
          {
            id: `evt_visit_${Date.now()}`,
            folderId,
            type: 'visit',
            count: 1,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      } else {
        updateDemoWorkspace((prev) => ({
          ...prev,
          folders: prev.folders.map((f) =>
            f.id === folderId ? { ...f, visits: f.visits + 1 } : f
          ),
        }));
      }
    },
    [session?.mode, updateDemoWorkspace]
  );

  // 1. Public Share Route (/f/:slug or /?folder=:slug) — Accessible without admin login
  if (route.kind === 'public') {
    return (
      <PublicShareView
        slug={route.slug}
        theme={theme}
        settings={settings}
        onToggleTheme={toggleTheme}
        onTrackVisit={trackPublicVisit}
        onTrackDownload={(folderId, mediaId) => recordDownloadCounter(folderId, mediaId)}
        onDemoProofingSubmit={(selection) => {
          setDemoProofing((prev) => {
            const next = [selection, ...prev];
            saveDemoProofing(next);
            return next;
          });
        }}
      />
    );
  }

  // 2. Landing Page (/) — Pengenalan web beserta fitur dan fungsi
  if (route.kind === 'landing') {
    return (
      <LandingPage
        theme={theme}
        isAuthenticated={Boolean(session?.isAuthenticated)}
        onToggleTheme={toggleTheme}
        onEnterLogin={() => {
          setRoute({ kind: 'login' });
          syncUrlPath('/login');
        }}
        onOpenDashboard={() => {
          setRoute({ kind: 'workspace', module: 'dashboard' });
          syncUrlPath('/dashboard');
        }}
        onPreviewSampleGallery={(slug) => {
          setRoute({ kind: 'public', slug });
          syncUrlPath(`/f/${encodeURIComponent(slug)}`);
        }}
      />
    );
  }

  // 3. Direct Login Gate — Never render Dashboard before authentication succeeds
  if (!authInitialized && !session) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
      </div>
    );
  }

  if (route.kind === 'login' || !session?.isAuthenticated || !session.user) {
    return (
      <LoginPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onDemoLogin={handleDemoLogin}
        onFirebaseSuccess={handleFirebaseSuccess}
      />
    );
  }

  const activeModule = route.module;
  const pageMeta = MODULE_META[activeModule];
  const fbUserAccount: UserAccount = {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
  };

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5]">
      <Sidebar
        activeModule={activeModule}
        onSelectModule={selectModule}
        session={session}
        settings={settings}
        activeFolderCount={activeFolders.length}
        activeMediaCount={activeMedia.length}
        trashCount={trashCount}
        usedStorageMb={usedStorageMb}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onLogout={handleLogout}
      />

      {/* Right Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#121215]/90 backdrop-blur-sm border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="lg:hidden p-2 -ml-2 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#A1A1AA] dark:hover:text-[#F4F4F5] cursor-pointer"
                aria-label="Buka menu navigasi"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] truncate">
                  {pageMeta.title}
                </h1>
                <p className="hidden md:block text-xs text-[#6B7280] dark:text-[#71717A] truncate">
                  {pageMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                className="p-2 rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer"
                aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingFolder(null);
                  setFolderModalOpen(true);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] transition-colors whitespace-nowrap cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Folder Baru</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenUpload()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah</span>
              </button>
            </div>
          </div>
        </header>

        {/* Active Module Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {fbLoading && session.mode === 'firebase' && activeFolders.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center gap-3 text-xs text-[#6B7280]">
              <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
              <span>Menghubungkan data Cloud Firestore...</span>
            </div>
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <DashboardOverview
                  theme={theme}
                  mode={session.mode}
                  activeFolders={activeFolders}
                  activeMedia={activeMedia}
                  activities={activities}
                  analyticsEvents={fbAnalyticsEvents}
                  copiedFolderId={copiedFolderId}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenFolderInMedia={(folderId) => {
                    setMediaFolderFilter(folderId);
                    selectModule('media');
                  }}
                  onCreateFolder={() => {
                    setEditingFolder(null);
                    setFolderModalOpen(true);
                  }}
                />
              )}

              {activeModule === 'folders' && (
                <FoldersManagerView
                  folders={activeFolders}
                  activeMedia={activeMedia}
                  copiedFolderId={copiedFolderId}
                  onCreateFolder={() => {
                    setEditingFolder(null);
                    setFolderModalOpen(true);
                  }}
                  onEditFolder={(folder) => {
                    setEditingFolder(folder);
                    setFolderModalOpen(true);
                  }}
                  onOpenFolder={(folderId) => {
                    setMediaFolderFilter(folderId);
                    selectModule('media');
                  }}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenQrCode={(folder) => setQrFolder(folder)}
                  onMoveFolderToTrash={handleMoveFolderToTrash}
                />
              )}

              {activeModule === 'media' && (
                <MediaGalleryView
                  activeFolders={activeFolders}
                  activeMedia={activeMedia}
                  selectedFolderFilter={mediaFolderFilter}
                  onChangeFolderFilter={setMediaFolderFilter}
                  onOpenUpload={(folderId) => handleOpenUpload(folderId)}
                  onOpenLightbox={(media) => setLightboxMedia(media)}
                  onDownloadMedia={handleDownloadMedia}
                  onMoveMediaToTrash={handleMoveMediaToTrash}
                  onBulkMoveToTrash={handleBulkMoveToTrash}
                  onBulkMoveToFolder={handleBulkMoveToFolder}
                />
              )}

              {activeModule === 'converter' && <RawConverterView />}

              {activeModule === 'trash' && (
                <TrashView
                  trashedFolders={trashedFolders}
                  trashedMedia={trashedMedia}
                  allFolders={allFolders}
                  retentionDays={settings.trashRetentionDays}
                  onRestoreFolder={handleRestoreFolder}
                  onRestoreMedia={handleRestoreMedia}
                  onRestoreAll={handleRestoreAllTrash}
                  onPurgeFolder={handlePurgeFolder}
                  onPurgeMedia={handlePurgeMedia}
                  onEmptyTrash={handleEmptyTrash}
                />
              )}

              {activeModule === 'analytics' && (
                <AnalyticsLinksView
                  theme={theme}
                  activeFolders={activeFolders}
                  proofingSelections={proofingSelections}
                  settings={settings}
                  copiedFolderId={copiedFolderId}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenQrCode={(folder) => setQrFolder(folder)}
                  onOpenPublicPreview={(folder) => {
                    setRoute({ kind: 'public', slug: folder.slug });
                    syncUrlPath(`/f/${encodeURIComponent(folder.slug)}`);
                  }}
                  onDeleteProofingSelection={handleDeleteProofing}
                />
              )}

              {activeModule === 'settings' && (
                <SettingsView
                  settings={settings}
                  telegramStatus={telegramStatus}
                  serverRuntime={serverRuntime}
                  onSaveSettings={handleSaveSettings}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Create / Edit Folder Modal */}
      <FolderCreateEditModal
        isOpen={folderModalOpen}
        mode={session.mode}
        editingFolder={editingFolder}
        onClose={() => {
          setFolderModalOpen(false);
          setEditingFolder(null);
        }}
        onSubmit={handleSaveFolder}
      />

      {/* QR Code Share Modal */}
      <QrCodeModal
        folder={qrFolder}
        copied={Boolean(qrFolder && copiedFolderId === qrFolder.id)}
        onClose={() => setQrFolder(null)}
        onCopyLink={handleCopyShareLink}
      />

      {/* Demo Workspace Drag & Drop Upload Modal */}
      <MediaUploadDropModal
        isOpen={demoUploadOpen}
        folders={activeFolders}
        initialFolderId={uploadInitialFolderId}
        onClose={() => setDemoUploadOpen(false)}
        onCreateFolderRequested={() => {
          setDemoUploadOpen(false);
          setEditingFolder(null);
          setFolderModalOpen(true);
        }}
        onUploadFiles={handleDemoUploadFiles}
      />

      {/* Firebase + Telegram RAW Converter Upload Modal */}
      {session.mode === 'firebase' && (
        <UploadModal
          isOpen={fbUploadOpen}
          user={fbUserAccount}
          adminToken={session.token || ''}
          folders={fbRawFolders.filter((f) => !f.deletedAt)}
          initialFolderId={uploadInitialFolderId}
          telegramStatus={telegramStatus}
          onClose={() => setFbUploadOpen(false)}
          onFolderCreated={(created) => {
            setFbRawFolders((prev) => [created, ...prev]);
          }}
          onUploadComplete={(folderId) => {
            void loadFirebaseWorkspace(session.user!.id);
            recordCloudActivity(
              session.user!.id,
              'upload',
              'Foto baru diunggah ke penyimpanan Telegram',
              folderId
            );
            showToast('Unggahan ke Bot Telegram selesai.');
          }}
        />
      )}

      {/* Lightbox Media Preview */}
      <MediaLightboxModal
        media={lightboxMedia}
        mediaList={activeMedia}
        activeFolders={activeFolders}
        onClose={() => setLightboxMedia(null)}
        onSelectMedia={(item) => setLightboxMedia(item)}
        onDownloadMedia={handleDownloadMedia}
        onMoveMediaToFolder={handleMoveMediaToFolder}
        onMoveMediaToTrash={handleMoveMediaToTrash}
        onUpdateMediaDetails={handleUpdateMediaDetails}
        onSetAsFolderCover={handleSetAsFolderCover}
      />

      {/* In-page Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] text-xs font-medium shadow-xl border border-white/10 dark:border-black/10"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
