import { useCallback, useEffect, useMemo, useState } from 'react';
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
  addPhotoToFolder,
  createFolderRecord,
  deleteFolderRecord,
  deletePhotoFromFolder,
  getOwnerGalleryKey,
  listFolderPhotos,
  listMyFolders,
  updateFolderRecord,
} from './services/firestoreGallery';
import {
  clearDemoSession,
  getStoredDemoSession,
  getStoredTheme,
  hashWorkspaceSecret,
  loadDemoWorkspaceState,
  loadFirebaseOverlay,
  loadWorkspaceSettings,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  persistTheme,
  saveDemoSession,
  saveDemoWorkspaceState,
  saveFirebaseOverlay,
  saveWorkspaceSettings,
  type DemoWorkspaceState,
  type FirebaseOverlayState,
  type ThemeMode,
} from './services/workspaceService';
import { DEFAULT_WORKSPACE_SETTINGS } from './data/mockWorkspace';
import type {
  ActivityLog,
  AuthSession,
  AuthStatus,
  DashboardModule,
  Folder,
  FolderItem,
  FolderStatus,
  MediaItem,
  PhotoItem,
  UserAccount,
  WorkspaceSettings,
} from './types';
import { AnalyticsLinksView } from './components/AnalyticsLinksView';
import { DashboardOverview } from './components/DashboardOverview';
import { FolderCreateEditModal } from './components/FolderCreateEditModal';
import { FoldersManagerView } from './components/FoldersManagerView';
import { LoginPage } from './components/LoginPage';
import { MediaGalleryView } from './components/MediaGalleryView';
import { MediaLightboxModal } from './components/MediaLightboxModal';
import {
  MediaUploadDropModal,
  type StagedDemoMediaFile,
} from './components/MediaUploadDropModal';
import { PublicShareView } from './components/PublicShareView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TrashView } from './components/TrashView';
import { UploadModal } from './components/UploadModal';

type AppRouteState =
  | { kind: 'public'; slug: string }
  | { kind: 'workspace'; module: DashboardModule };

const MODULE_META: Record<DashboardModule, { title: string; subtitle: string; path: string }> = {
  dashboard: {
    title: 'Ringkasan',
    subtitle: 'Pantau kinerja kunjungan, unduhan, dan folder aktif Anda.',
    path: '/dashboard',
  },
  folders: {
    title: 'Manajemen Folder',
    subtitle: 'Kelola tautan berbagi, status akses, dan folder media Anda.',
    path: '/folders',
  },
  media: {
    title: 'Galeri Media',
    subtitle: 'Telusuri, unggah, dan atur seluruh aset visual aktif Anda.',
    path: '/media',
  },
  analytics: {
    title: 'Analitik & Tautan',
    subtitle: 'Bandingkan metrik kunjungan dan unduhan di seluruh folder.',
    path: '/analytics',
  },
  trash: {
    title: 'Sampah',
    subtitle: 'Pulihkan item sementara sebelum masa retensi otomatis berakhir.',
    path: '/trash',
  },
  settings: {
    title: 'Pengaturan',
    subtitle: 'Konfigurasi profil workspace, domain berbagi, dan retensi data.',
    path: '/settings',
  },
};

function parseRouteFromBrowser(): AppRouteState {
  if (typeof window === 'undefined') return { kind: 'workspace', module: 'dashboard' };
  const params = new URLSearchParams(window.location.search);
  const querySlug = params.get('folder');
  if (querySlug) return { kind: 'public', slug: querySlug };

  const path = window.location.pathname;
  const shareMatch = path.match(/^\/f\/([^/]+)/);
  if (shareMatch && shareMatch[1]) {
    return { kind: 'public', slug: decodeURIComponent(shareMatch[1]) };
  }

  switch (path) {
    case '/folders':
      return { kind: 'workspace', module: 'folders' };
    case '/media':
      return { kind: 'workspace', module: 'media' };
    case '/analytics':
      return { kind: 'workspace', module: 'analytics' };
    case '/trash':
      return { kind: 'workspace', module: 'trash' };
    case '/settings':
      return { kind: 'workspace', module: 'settings' };
    default:
      return { kind: 'workspace', module: 'dashboard' };
  }
}

function makeActivity(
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

  // Firebase Cloud State
  const [fbRawFolders, setFbRawFolders] = useState<FolderItem[]>([]);
  const [fbRawPhotos, setFbRawPhotos] = useState<PhotoItem[]>([]);
  const [fbOverlay, setFbOverlay] = useState<FirebaseOverlayState>({
    trashedFolders: {},
    trashedMedia: {},
    folderMetrics: {},
    mediaDownloads: {},
    privateFolderIds: {},
    activities: [],
  });
  const [fbLoading, setFbLoading] = useState(false);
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
  const [demoUploadOpen, setDemoUploadOpen] = useState(false);
  const [fbUploadOpen, setFbUploadOpen] = useState(false);
  const [uploadInitialFolderId, setUploadInitialFolderId] = useState<string | undefined>(undefined);
  const [lightboxMedia, setLightboxMedia] = useState<MediaItem | null>(null);
  const [copiedFolderId, setCopiedFolderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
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

  // Load Telegram backend availability for Firebase uploads
  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AuthStatus | null) => {
        if (data?.telegram) setTelegramStatus(data.telegram);
      })
      .catch(() => {});
  }, []);

  const loadFirebaseWorkspace = useCallback(async (uid: string) => {
    setFbLoading(true);
    try {
      const overlay = loadFirebaseOverlay(uid);
      setFbOverlay(overlay);
      const myFolders = await listMyFolders(uid);
      setFbRawFolders(myFolders);

      const allPhotos: PhotoItem[] = [];
      await Promise.all(
        myFolders.map(async (f) => {
          try {
            const key = f.isPublic ? 'public' : await getOwnerGalleryKey(f.id);
            const photos = await listFolderPhotos(f.id, key);
            allPhotos.push(...photos);
          } catch {
            // ignore inaccessible folder
          }
        })
      );
      setFbRawPhotos(allPhotos);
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

  // Load settings when switching to Demo mode
  useEffect(() => {
    if (session?.user?.id) {
      setSettings(loadWorkspaceSettings(session.user.id));
    }
  }, [session?.user?.id]);

  // Redirect URL to /login or /dashboard based on authentication
  useEffect(() => {
    if (route.kind === 'public') return;
    if (!authInitialized && !session) return;

    if (!session?.isAuthenticated) {
      if (window.location.pathname !== '/login') {
        syncUrlPath('/login');
      }
    } else if (window.location.pathname === '/login' || window.location.pathname === '/') {
      const targetModule = route.module;
      syncUrlPath(MODULE_META[targetModule].path);
    }
  }, [route, session, authInitialized, syncUrlPath]);

  const updateDemoWorkspace = useCallback(
    (updater: (prev: DemoWorkspaceState) => DemoWorkspaceState) => {
      setDemoWorkspace((prev) => {
        const next = updater(prev);
        saveDemoWorkspaceState(next);
        return next;
      });
    },
    []
  );

  const updateFbOverlay = useCallback(
    (updater: (prev: FirebaseOverlayState) => FirebaseOverlayState) => {
      if (!session?.user?.id) return;
      setFbOverlay((prev) => {
        const next = updater(prev);
        saveFirebaseOverlay(session.user!.id, next);
        return next;
      });
    },
    [session?.user]
  );

  // Unified Folders & Media derived for active UI
  const { allFolders, activeFolders, trashedFolders, activeMedia, trashedMedia, activities } =
    useMemo(() => {
      if (session?.mode === 'firebase') {
        const mappedFolders: Folder[] = fbRawFolders.map((raw) => {
          const trashedEntry = fbOverlay.trashedFolders[raw.id];
          const base = mapFolderItemToPrdFolder(
            raw,
            fbOverlay.folderMetrics[raw.id],
            trashedEntry?.deletedAt || null
          );
          if (fbOverlay.privateFolderIds[raw.id] && base.status !== 'public') {
            base.status = 'private';
          }
          return base;
        });

        const activeF = mappedFolders.filter((f) => !f.deletedAt);
        const trashedF = mappedFolders.filter((f) => Boolean(f.deletedAt));
        const activeFolderIdSet = new Set(activeF.map((f) => f.id));

        const mappedMedia: MediaItem[] = fbRawPhotos.map((p) => {
          const trashedM = fbOverlay.trashedMedia[p.id];
          return mapPhotoItemToMediaItem(
            p,
            fbOverlay.mediaDownloads[p.id] || 0,
            trashedM?.deletedAt || null
          );
        });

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
          activities: fbOverlay.activities,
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
      };
    }, [session?.mode, fbRawFolders, fbRawPhotos, fbOverlay, demoWorkspace]);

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
    setMobileSidebarOpen(false);
    setRoute({ kind: 'workspace', module: 'dashboard' });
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
  }) => {
    if (!session?.user) return;
    const now = new Date().toISOString();

    if (session.mode === 'firebase') {
      const isPublic = payload.status === 'public';
      if (editingFolder) {
        const raw = fbRawFolders.find((f) => f.id === editingFolder.id);
        if (!raw) throw new Error('Folder tidak ditemukan.');
        const pinToSave =
          payload.status === 'private'
            ? `priv_${Math.random().toString(16).slice(2, 10)}`
            : payload.password || '';
        await updateFolderRecord({
          folder: raw,
          name: payload.name,
          description: payload.description,
          isPublic,
          pin: raw.isPublic && !isPublic && !pinToSave ? '123456' : pinToSave,
          ownerId: session.user.id,
        });
        updateFbOverlay((prev) => ({
          ...prev,
          privateFolderIds: {
            ...prev.privateFolderIds,
            [raw.id]: payload.status === 'private',
          },
          activities: [
            makeActivity('folder_update', `Folder "${payload.name}" diperbarui`, raw.id),
            ...prev.activities,
          ].slice(0, 40),
        }));
        await loadFirebaseWorkspace(session.user.id);
        showToast(`Folder "${payload.name}" diperbarui.`);
      } else {
        const pinToSave =
          payload.status === 'private'
            ? `priv_${Math.random().toString(16).slice(2, 10)}`
            : payload.password || '123456';
        const created = await createFolderRecord({
          name: payload.name,
          description: payload.description,
          isPublic,
          pin: isPublic ? '' : pinToSave,
          ownerId: session.user.id,
          ownerName: session.user.name,
        });
        updateFbOverlay((prev) => ({
          ...prev,
          privateFolderIds: {
            ...prev.privateFolderIds,
            [created.id]: payload.status === 'private',
          },
          activities: [
            makeActivity('folder_create', `Folder baru "${created.name}" dibuat`, created.id),
            ...prev.activities,
          ].slice(0, 40),
        }));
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
                updatedAt: now,
              }
            : f
        ),
        activities: [
          makeActivity('folder_update', `Folder "${payload.name}" diperbarui`, editingFolder.id),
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
      const expiryIso =
        settings.defaultExpiryDays > 0
          ? new Date(Date.now() + settings.defaultExpiryDays * 86400000).toISOString()
          : null;

      const created: Folder = {
        id: newId,
        name: payload.name,
        slug: payload.slug,
        description: payload.description,
        status: payload.status,
        passwordHash: passHash,
        visits: 0,
        downloads: 0,
        expiresAt: expiryIso,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: [created, ...prev.folders],
        activities: [
          makeActivity('folder_create', `Folder baru "${created.name}" dibuat`, created.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
      showToast(`Folder "${created.name}" berhasil dibuat.`);
    }
  };

  const handleMoveFolderToTrash = (folder: Folder) => {
    const now = new Date().toISOString();
    if (session?.mode === 'firebase') {
      updateFbOverlay((prev) => ({
        ...prev,
        trashedFolders: {
          ...prev.trashedFolders,
          [folder.id]: { ...folder, deletedAt: now },
        },
        activities: [
          makeActivity('trash_move', `Folder "${folder.name}" dipindahkan ke Sampah`, folder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folder.id ? { ...f, deletedAt: now, updatedAt: now } : f
        ),
        activities: [
          makeActivity('trash_move', `Folder "${folder.name}" dipindahkan ke Sampah`, folder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`Folder "${folder.name}" dipindahkan ke Sampah.`);
  };

  const handleMoveMediaToTrash = (media: MediaItem) => {
    const now = new Date().toISOString();
    if (session?.mode === 'firebase') {
      updateFbOverlay((prev) => ({
        ...prev,
        trashedMedia: {
          ...prev.trashedMedia,
          [media.id]: { ...media, deletedAt: now },
        },
        activities: [
          makeActivity('trash_move', `File "${media.title}" dipindahkan ke Sampah`, media.folderId),
          ...prev.activities,
        ].slice(0, 40),
      }));
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) => (m.id === media.id ? { ...m, deletedAt: now } : m)),
        activities: [
          makeActivity('trash_move', `File "${media.title}" dipindahkan ke Sampah`, media.folderId),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    if (lightboxMedia?.id === media.id) setLightboxMedia(null);
    showToast(`"${media.title}" dipindahkan ke Sampah.`);
  };

  const handleRestoreFolder = (folder: Folder) => {
    if (session?.mode === 'firebase') {
      updateFbOverlay((prev) => {
        const nextTrashed = { ...prev.trashedFolders };
        delete nextTrashed[folder.id];
        return {
          ...prev,
          trashedFolders: nextTrashed,
          activities: [
            makeActivity('trash_restore', `Folder "${folder.name}" dipulihkan dari Sampah`, folder.id),
            ...prev.activities,
          ].slice(0, 40),
        };
      });
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folder.id ? { ...f, deletedAt: null } : f
        ),
        activities: [
          makeActivity('trash_restore', `Folder "${folder.name}" dipulihkan dari Sampah`, folder.id),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`Folder "${folder.name}" berhasil dipulihkan.`);
  };

  const handleRestoreMedia = (media: MediaItem) => {
    if (session?.mode === 'firebase') {
      updateFbOverlay((prev) => {
        const nextM = { ...prev.trashedMedia };
        delete nextM[media.id];
        const nextF = { ...prev.trashedFolders };
        delete nextF[media.folderId];
        return {
          ...prev,
          trashedMedia: nextM,
          trashedFolders: nextF,
          activities: [
            makeActivity('trash_restore', `File "${media.title}" dipulihkan dari Sampah`, media.folderId),
            ...prev.activities,
          ].slice(0, 40),
        };
      });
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
          makeActivity('trash_restore', `File "${media.title}" dipulihkan dari Sampah`, media.folderId),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast(`"${media.title}" berhasil dipulihkan ke folder asalnya.`);
  };

  const handleRestoreAllTrash = () => {
    if (session?.mode === 'firebase') {
      updateFbOverlay((prev) => ({
        ...prev,
        trashedFolders: {},
        trashedMedia: {},
        activities: [
          makeActivity('trash_restore', `Seluruh isi Sampah (${trashCount} item) dipulihkan`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.map((f) => ({ ...f, deletedAt: null })),
        media: prev.media.map((m) => ({ ...m, deletedAt: null })),
        activities: [
          makeActivity('trash_restore', `Seluruh isi Sampah (${trashCount} item) dipulihkan`),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast('Seluruh item di Sampah berhasil dipulihkan.');
  };

  const handlePurgeFolder = async (folder: Folder) => {
    if (session?.mode === 'firebase' && session.user) {
      await deleteFolderRecord(folder.id);
      updateFbOverlay((prev) => {
        const nextF = { ...prev.trashedFolders };
        delete nextF[folder.id];
        return {
          ...prev,
          trashedFolders: nextF,
          activities: [
            makeActivity('trash_purge', `Folder "${folder.name}" dihapus permanen`),
            ...prev.activities,
          ].slice(0, 40),
        };
      });
      await loadFirebaseWorkspace(session.user.id);
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.filter((f) => f.id !== folder.id),
        media: prev.media.filter((m) => m.folderId !== folder.id),
        activities: [
          makeActivity('trash_purge', `Folder "${folder.name}" dihapus permanen`),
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
      updateFbOverlay((prev) => {
        const nextM = { ...prev.trashedMedia };
        delete nextM[media.id];
        return {
          ...prev,
          trashedMedia: nextM,
          activities: [
            makeActivity('trash_purge', `File "${media.title}" dihapus permanen`),
            ...prev.activities,
          ].slice(0, 40),
        };
      });
      await loadFirebaseWorkspace(session.user.id);
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.filter((m) => m.id !== media.id),
        activities: [
          makeActivity('trash_purge', `File "${media.title}" dihapus permanen`),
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
      updateFbOverlay((prev) => ({
        ...prev,
        trashedFolders: {},
        trashedMedia: {},
        activities: [
          makeActivity('trash_purge', 'Seluruh isi Sampah dikosongkan permanen'),
          ...prev.activities,
        ].slice(0, 40),
      }));
      await loadFirebaseWorkspace(session.user.id);
    } else {
      const trashedFolderIds = new Set(trashedFolders.map((f) => f.id));
      updateDemoWorkspace((prev) => ({
        ...prev,
        folders: prev.folders.filter((f) => !f.deletedAt),
        media: prev.media.filter((m) => !m.deletedAt && !trashedFolderIds.has(m.folderId)),
        activities: [
          makeActivity('trash_purge', 'Seluruh isi Sampah dikosongkan permanen'),
          ...prev.activities,
        ].slice(0, 40),
      }));
    }
    showToast('Sampah berhasil dikosongkan.');
  };

  const recordDownloadCounter = useCallback(
    (folderId: string, mediaId: string, mediaTitle?: string) => {
      if (session?.mode === 'firebase') {
        updateFbOverlay((prev) => {
          const curF = prev.folderMetrics[folderId] || { visits: 12, downloads: 0 };
          return {
            ...prev,
            folderMetrics: {
              ...prev.folderMetrics,
              [folderId]: { ...curF, downloads: curF.downloads + 1 },
            },
            mediaDownloads: {
              ...prev.mediaDownloads,
              [mediaId]: (prev.mediaDownloads[mediaId] || 0) + 1,
            },
            activities: [
              makeActivity(
                'download',
                `${mediaTitle || 'File media'} diunduh (resolusi asli)`,
                folderId
              ),
              ...prev.activities,
            ].slice(0, 40),
          };
        });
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
            makeActivity(
              'download',
              `${mediaTitle || 'File media'} diunduh (resolusi asli)`,
              folderId
            ),
            ...prev.activities,
          ].slice(0, 40),
        }));
      }
    },
    [session?.mode, updateFbOverlay, updateDemoWorkspace]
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
      const blob = await resp.blob();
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
      showToast(`"${media.title}" berhasil diunduh.`);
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
      if (oldFolder && newFolder && photo && photo.telegramFileId) {
        const oldKey = oldFolder.isPublic ? 'public' : await getOwnerGalleryKey(oldFolder.id);
        const newKey = newFolder.isPublic ? 'public' : await getOwnerGalleryKey(newFolder.id);
        await addPhotoToFolder({
          folder: newFolder,
          galleryKey: newKey,
          ownerId: session.user.id,
          title: photo.title,
          originalFilename: photo.originalFilename,
          originalFormat: photo.originalFormat,
          wasRaw: photo.wasRaw,
          fileSize: photo.fileSize,
          width: photo.width || 1600,
          height: photo.height || 1200,
          telegramFileId: photo.telegramFileId,
          thumbTelegramFileId: photo.thumbTelegramFileId,
          metadataPreserved: photo.metadataPreserved,
          exif: photo.exif,
        });
        await deletePhotoFromFolder({ folder: oldFolder, galleryKey: oldKey, photo });
        await loadFirebaseWorkspace(session.user.id);
        setLightboxMedia(null);
      }
    } else {
      updateDemoWorkspace((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.id === media.id ? { ...m, folderId: targetFolderId } : m
        ),
        activities: [
          makeActivity(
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
      originalFormat: item.file.name.split('.').pop()?.toUpperCase() || 'JPG',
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
        makeActivity(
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
    }
    showToast('Pengaturan workspace berhasil disimpan.');
  };

  const trackPublicVisit = useCallback(
    (folderId: string) => {
      if (session?.mode === 'firebase') {
        updateFbOverlay((prev) => {
          const cur = prev.folderMetrics[folderId] || { visits: 0, downloads: 0 };
          return {
            ...prev,
            folderMetrics: {
              ...prev.folderMetrics,
              [folderId]: { ...cur, visits: cur.visits + 1 },
            },
          };
        });
      } else {
        updateDemoWorkspace((prev) => ({
          ...prev,
          folders: prev.folders.map((f) =>
            f.id === folderId ? { ...f, visits: f.visits + 1 } : f
          ),
        }));
      }
    },
    [session?.mode, updateFbOverlay, updateDemoWorkspace]
  );

  // 1. Public Share Route (/f/:slug or /?folder=:slug) — Accessible without admin login
  if (route.kind === 'public') {
    return (
      <PublicShareView
        slug={route.slug}
        theme={theme}
        settings={settings}
        onToggleTheme={toggleTheme}
        onGoToDashboard={() => {
          setRoute({ kind: 'workspace', module: 'dashboard' });
          syncUrlPath(session?.isAuthenticated ? '/dashboard' : '/login');
        }}
        onTrackVisit={trackPublicVisit}
        onTrackDownload={(folderId, mediaId) => recordDownloadCounter(folderId, mediaId)}
      />
    );
  }

  // 2. Direct Login Gate — Never render Dashboard before authentication succeeds
  if (!authInitialized && !session) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
      </div>
    );
  }

  if (!session?.isAuthenticated || !session.user) {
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
                <span>+ Folder Baru</span>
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
                  activeFolders={activeFolders}
                  activeMedia={activeMedia}
                  activities={activities}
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
                />
              )}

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
                  settings={settings}
                  copiedFolderId={copiedFolderId}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenPublicPreview={(folder) => {
                    setRoute({ kind: 'public', slug: folder.slug });
                    syncUrlPath(`/f/${encodeURIComponent(folder.slug)}`);
                  }}
                />
              )}

              {activeModule === 'settings' && (
                <SettingsView settings={settings} onSaveSettings={handleSaveSettings} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Create / Edit Folder Modal */}
      <FolderCreateEditModal
        isOpen={folderModalOpen}
        editingFolder={editingFolder}
        onClose={() => {
          setFolderModalOpen(false);
          setEditingFolder(null);
        }}
        onSubmit={handleSaveFolder}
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
          folders={fbRawFolders.filter((f) => !fbOverlay.trashedFolders[f.id])}
          initialFolderId={uploadInitialFolderId}
          telegramStatus={telegramStatus}
          onClose={() => setFbUploadOpen(false)}
          onFolderCreated={(created) => {
            setFbRawFolders((prev) => [created, ...prev]);
          }}
          onUploadComplete={(folderId) => {
            void loadFirebaseWorkspace(session.user!.id);
            updateFbOverlay((prev) => ({
              ...prev,
              activities: [
                makeActivity('upload', 'Foto baru diunggah ke penyimpanan Telegram', folderId),
                ...prev.activities,
              ].slice(0, 40),
            }));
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
