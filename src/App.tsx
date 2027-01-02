import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  Copy,
  Edit3,
  FolderPlus,
  Loader2,
  Menu,
  Moon,
  MoreVertical,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { auth, syncUserProfileToFirestore } from './firebase';
import {
  appendCloudActivity,
  createFolderRecord,
  deleteFolderRecord,
  deletePhotoFromFolder,
  deleteProofingSelection,
  EMPTY_BOT_RUNTIME,
  getOwnerGalleryKey,
  listCloudActivities,
  listFolderAnalyticsEvents,
  listFolderPhotos,
  listFolderProofingSelections,
  listMyFolders,
  loadCloudWorkspaceSettings,
  loadWorkspaceContext,
  loadWorkspaceReadSeal,
  movePhotoBetweenFolders,
  restoreFolderRecord,
  restorePhotoRecord,
  saveCloudWorkspaceSettings,
  saveWorkspaceSettingsById,
  setFolderCoverPhoto,
  softDeleteFolderRecord,
  softDeletePhotoRecord,
  updateFolderRecord,
  updatePhotoMetadata,
} from './services/firestoreGallery';
import {
  buildTelegramFileUrl,
  clearSessionActivity,
  computeRemainingRetentionDays,
  DEFAULT_WORKSPACE_SETTINGS,
  getLastSessionActivity,
  getStoredTheme,
  IDLE_LOGOUT_TIMEOUT_MS,
  isIdleSessionExpired,
  LAST_ACTIVITY_STORAGE_KEY,
  loadWorkspaceSettings,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  persistTheme,
  purgeLegacyDemoStorage,
  saveWorkspaceSettings,
  touchSessionActivity,
  type ThemeMode,
} from './services/workspaceService';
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
  WorkspaceBotRuntime,
  WorkspaceMember,
  WorkspaceRecord,
  WorkspaceRole,
  WorkspaceSettings,
} from './types';
import { AnalyticsLinksView } from './components/AnalyticsLinksView';
import { DashboardOverview } from './components/DashboardOverview';
import { FolderCreateEditModal } from './components/FolderCreateEditModal';
import { FoldersManagerView } from './components/FoldersManagerView';
import { LandingLoadingScreen } from './components/LandingLoadingScreen';
import { LandingPage } from './components/LandingPage';
import { LoginPage } from './components/LoginPage';
import { MediaGalleryView } from './components/MediaGalleryView';
import { MediaLightboxModal } from './components/MediaLightboxModal';
import { OnboardingView } from './components/OnboardingView';
import { PublicShareView } from './components/PublicShareView';
import { QrCodeModal } from './components/QrCodeModal';
import { RawConverterView } from './components/RawConverterView';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TeamManagementView } from './components/TeamManagementView';
import { StatusBadge } from './components/StatusBadge';
import { TrashView } from './components/TrashView';
import { UploadModal } from './components/UploadModal';
import {
  WorkspaceLoadingScreen,
  type WorkspaceLoadStage,
} from './components/WorkspaceLoadingScreen';

const PENDING_JOIN_STORAGE_KEY = 'mightyshare_pending_join_code';

function capturePendingJoinCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('join');
    if (raw && raw.trim().length > 0) {
      const normalized = raw.trim().toUpperCase();
      window.sessionStorage.setItem(PENDING_JOIN_STORAGE_KEY, normalized);
      return normalized;
    }
    const stored = window.sessionStorage.getItem(PENDING_JOIN_STORAGE_KEY);
    return stored && stored.trim().length > 0 ? stored.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

function clearPendingJoinStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_JOIN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

type AppRouteState =
  | { kind: 'landing' }
  | { kind: 'login' }
  | { kind: 'onboarding' }
  | { kind: 'public'; slug: string }
  | { kind: 'workspace'; module: DashboardModule; folderId?: string | null };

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
  team: {
    title: 'Manajemen Tim',
    subtitle: 'Kelola kode undangan, persetujuan anggota, dan peran kolaborator studio.',
    path: '/team',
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
  const joinCode = params.get('join');
  if (joinCode && joinCode.trim().length > 0) {
    return { kind: 'login' };
  }

  const path = window.location.pathname;
  const shareMatch = path.match(/^\/f\/([^/]+)/);
  if (shareMatch && shareMatch[1]) {
    return { kind: 'public', slug: decodeURIComponent(shareMatch[1]) };
  }

  const folderDetailMatch = path.match(/^\/folders\/([^/]+)$/);
  if (folderDetailMatch && folderDetailMatch[1]) {
    return {
      kind: 'workspace',
      module: 'folders',
      folderId: decodeURIComponent(folderDetailMatch[1]),
    };
  }

  switch (path) {
    case '/login':
      return { kind: 'login' };
    case '/onboarding':
      return { kind: 'onboarding' };
    case '/dashboard':
      return { kind: 'workspace', module: 'dashboard' };
    case '/folders':
    case '/media':
      return { kind: 'workspace', module: 'folders', folderId: null };
    case '/converter':
      return { kind: 'workspace', module: 'converter' };
    case '/analytics':
      return { kind: 'workspace', module: 'analytics' };
    case '/trash':
      return { kind: 'workspace', module: 'trash' };
    case '/team':
      return { kind: 'workspace', module: 'team' };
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

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const [session, setSession] = useState<AuthSession | null>(null);
  const [route, setRoute] = useState<AppRouteState>(() => parseRouteFromBrowser());
  const [authInitialized, setAuthInitialized] = useState(false);
  const [workspaceLoadingStage, setWorkspaceLoadingStage] = useState<WorkspaceLoadStage | null>(null);
  const [workspaceLoadError, setWorkspaceLoadError] = useState<string | null>(null);
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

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
  const [managerBotStatus, setManagerBotStatus] = useState<{
    configured: boolean;
    username: string | null;
  }>({ configured: false, username: null });
  const [workspaceRecord, setWorkspaceRecord] = useState<WorkspaceRecord | null>(null);
  const [workspaceMember, setWorkspaceMember] = useState<WorkspaceMember | null>(null);
  const [botRuntime, setBotRuntime] = useState<WorkspaceBotRuntime>(EMPTY_BOT_RUNTIME);
  const [sourceReadSeals, setSourceReadSeals] = useState<Record<string, string | null>>({});
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [removedFromTeamNotice, setRemovedFromTeamNotice] = useState<string | null>(null);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(() =>
    capturePendingJoinCodeFromUrl()
  );

  // Settings
  const [settings, setSettings] = useState<WorkspaceSettings>(() =>
    DEFAULT_WORKSPACE_SETTINGS
  );

  // Shared UI & Modal State
  const [openedFolderId, setOpenedFolderId] = useState<string | null>(() => {
    const initial = parseRouteFromBrowser();
    return initial.kind === 'workspace' && initial.module === 'folders'
      ? initial.folderId ?? null
      : null;
  });
  const [floatingMenuOpen, setFloatingMenuOpen] = useState(false);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [qrFolder, setQrFolder] = useState<Folder | null>(null);
  const [fbUploadOpen, setFbUploadOpen] = useState(false);
  const [uploadInitialFolderId, setUploadInitialFolderId] = useState<string | undefined>(undefined);
  const [lightboxMedia, setLightboxMedia] = useState<MediaItem | null>(null);
  const [copiedFolderId, setCopiedFolderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [idleLogoutNotice, setIdleLogoutNotice] = useState<string | null>(null);

  const loadedUidRef = useRef<string | null>(null);
  const inFlightUidRef = useRef<string | null>(null);
  const pendingWelcomeNameRef = useRef<string | null>(null);
  const pendingJoinCodeRef = useRef<string | null>(pendingJoinCode);
  pendingJoinCodeRef.current = pendingJoinCode;
  const idleLogoutInProgressRef = useRef(false);
  const routeKindRef = useRef<AppRouteState['kind']>(route.kind);
  routeKindRef.current = route.kind;
  const lastActivityRef = useRef<number>(Date.now());
  const lastPersistedActivityRef = useRef<number>(0);
  const transitionTimersRef = useRef<number[]>([]);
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

  const clearTransitionTimers = useCallback(() => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    transitionTimersRef.current = [];
  }, []);

  const scheduleReadyToDashboard = useCallback(
    (delayReadyMs = 0, onComplete?: () => void) => {
      clearTransitionTimers();
      if (delayReadyMs > 0) {
        const t1 = window.setTimeout(() => {
          setWorkspaceLoadingStage('ready');
        }, delayReadyMs);
        const t2 = window.setTimeout(() => {
          setWorkspaceLoadingStage(null);
          onComplete?.();
        }, delayReadyMs + 260);
        transitionTimersRef.current.push(t1, t2);
      } else {
        setWorkspaceLoadingStage('ready');
        const t = window.setTimeout(() => {
          setWorkspaceLoadingStage(null);
          onComplete?.();
        }, 260);
        transitionTimersRef.current.push(t);
      }
    },
    [clearTransitionTimers]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      clearTransitionTimers();
    };
  }, [clearTransitionTimers]);

  // Safety guarantee: never stay stuck in 'ready' transition state
  useEffect(() => {
    if (workspaceLoadingStage !== 'ready') return;
    const id = window.setTimeout(() => {
      setWorkspaceLoadingStage((prev) => (prev === 'ready' ? null : prev));
    }, 360);
    return () => window.clearTimeout(id);
  }, [workspaceLoadingStage]);

  useEffect(() => {
    purgeLegacyDemoStorage();
  }, []);

  useEffect(() => {
    persistTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const syncUrlPath = useCallback((nextPath: string, replace = false, state: unknown = null) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== nextPath || window.location.search) {
      if (replace) {
        window.history.replaceState(state, '', nextPath);
      } else {
        window.history.pushState(state, '', nextPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setFloatingMenuOpen(false);
      const next = parseRouteFromBrowser();
      if (session?.isAuthenticated && (next.kind === 'landing' || next.kind === 'login')) {
        setOpenedFolderId(null);
        setRoute({ kind: 'workspace', module: 'dashboard' });
        syncUrlPath('/dashboard', true);
        return;
      }
      if (next.kind === 'workspace') {
        setOpenedFolderId(next.module === 'folders' ? next.folderId ?? null : null);
      } else {
        setOpenedFolderId(null);
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [session?.isAuthenticated, syncUrlPath]);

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
        if (data?.managerBot) setManagerBotStatus(data.managerBot);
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

  const loadFirebaseWorkspace = useCallback(
    async (uid: string): Promise<{ needsOnboarding: boolean }> => {
      const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = window.setTimeout(() => {
            reject(new Error(`Waktu tunggu ${label} habis. Periksa koneksi internet Anda.`));
          }, ms);
          promise.then(
            (val) => {
              window.clearTimeout(timer);
              resolve(val);
            },
            (err) => {
              window.clearTimeout(timer);
              reject(err);
            }
          );
        });

      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        return { needsOnboarding: false };
      }
      setFbLoading(true);
      try {
        const wsCtx = await withTimeout(
          loadWorkspaceContext(uid),
          12_000,
          'memuat profil & workspace'
        );
        if (!auth.currentUser || auth.currentUser.uid !== uid) {
          return { needsOnboarding: false };
        }
        setWorkspaceRecord(wsCtx.workspace);
        setWorkspaceMember(wsCtx.member);
        setBotRuntime(wsCtx.botRuntime);
        setNeedsOnboarding(wsCtx.needsOnboarding);
        setRemovedFromTeamNotice(
          wsCtx.wasRemovedFromTeam
            ? 'Anda tidak lagi menjadi anggota workspace tersebut. Pilih gabung tim lain atau buat workspace pribadi.'
            : null
        );
        setSession((prev) =>
          prev && prev.user
            ? {
                ...prev,
                user: {
                  ...prev.user,
                  workspaceRole: wsCtx.member?.role || 'owner',
                  workspaceId: wsCtx.workspace?.id || null,
                },
              }
            : prev
        );

        if (wsCtx.needsOnboarding) {
          setFbRawFolders([]);
          setFbRawPhotos([]);
          setFbAnalyticsEvents([]);
          setFbProofing([]);
          setFbActivities([]);
          setSourceReadSeals({});
          return { needsOnboarding: true };
        }

        const [myFolders, cloudSettings, cloudActivities] = await Promise.all([
          withTimeout(listMyFolders(uid, wsCtx.workspace?.id), 12_000, 'memuat daftar folder'),
          withTimeout(loadCloudWorkspaceSettings(uid), 8_000, 'memuat pengaturan').catch(() => null),
          withTimeout(listCloudActivities(uid), 8_000, 'memuat aktivitas').catch(() => []),
        ]);

        const mergedSettings: WorkspaceSettings = {
          ...loadWorkspaceSettings(uid),
          ...(cloudSettings || {}),
          ...(wsCtx.settings || {}),
        };
        setSettings(mergedSettings);
        saveWorkspaceSettings(uid, mergedSettings);
        setFbActivities(cloudActivities);

        const canPurgeFolders = wsCtx.member?.role === 'owner';

        // Auto-purge cloud trash items past retention days (non-blocking background task)
        const retentionDays = mergedSettings.trashRetentionDays || 30;
        const expiredFolderIds = new Set<string>();
        for (const f of myFolders) {
          if (
            f.deletedAt &&
            computeRemainingRetentionDays(f.deletedAt, retentionDays) === 0 &&
            (canPurgeFolders || f.ownerId === uid)
          ) {
            expiredFolderIds.add(f.id);
            void deleteFolderRecord(f.id).catch(() => {});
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
              const folderData = await withTimeout(
                (async () => {
                  const key = f.isPublic ? 'public' : await getOwnerGalleryKey(f.id);
                  const [photos, events, proofs] = await Promise.all([
                    listFolderPhotos(f.id, key),
                    listFolderAnalyticsEvents(f.id),
                    listFolderProofingSelections(f.id),
                  ]);
                  return { key, photos, events, proofs };
                })(),
                10_000,
                `memuat isi folder ${f.name}`
              );

              for (const p of folderData.photos) {
                if (
                  p.deletedAt &&
                  computeRemainingRetentionDays(p.deletedAt, retentionDays) === 0 &&
                  (canPurgeFolders || p.ownerId === uid)
                ) {
                  void deletePhotoFromFolder({
                    folder: f,
                    galleryKey: folderData.key,
                    photo: p,
                  }).catch(() => {});
                } else {
                  allPhotos.push(p);
                }
              }
              allEvents.push(...folderData.events);
              allProofing.push(...folderData.proofs);
            } catch {
              // ignore inaccessible or timed-out folder so login never stalls
            }
          })
        );

        const uniqueSourceWsIds = Array.from(
          new Set(
            survivingFolders
              .map((f) => f.sourceWorkspaceId?.trim() || '')
              .filter((srcId) => srcId.length > 0 && srcId !== wsCtx.workspace?.id)
          )
        );
        const resolvedSourceSeals: Record<string, string | null> = {};
        if (uniqueSourceWsIds.length > 0) {
          await Promise.all(
            uniqueSourceWsIds.map(async (srcId) => {
              const seal = await withTimeout(
                loadWorkspaceReadSeal(srcId),
                6_000,
                'memuat kunci baca folder pindahan'
              ).catch(() => null);
              resolvedSourceSeals[srcId] = seal;
            })
          );
        }
        setSourceReadSeals(resolvedSourceSeals);

        setFbRawPhotos(allPhotos);
        setFbAnalyticsEvents(allEvents);
        setFbProofing(
          allProofing.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        );
        return { needsOnboarding: false };
      } finally {
        setFbLoading(false);
      }
    },
    []
  );

  const performSessionSignOut = useCallback(
    async (reasonNotice: string | null) => {
      if (idleLogoutInProgressRef.current) return;
      idleLogoutInProgressRef.current = true;
      try {
        clearTransitionTimers();
        loadedUidRef.current = null;
        setLoadedUid(null);
        inFlightUidRef.current = null;
        pendingWelcomeNameRef.current = null;
        setWorkspaceLoadingStage(null);
        setWorkspaceLoadError(null);
        clearSessionActivity();
        purgeLegacyDemoStorage();
        setSession(null);
        setWorkspaceRecord(null);
        setWorkspaceMember(null);
        setBotRuntime(EMPTY_BOT_RUNTIME);
        setSourceReadSeals({});
        setNeedsOnboarding(false);
        setRemovedFromTeamNotice(null);
        setOpenedFolderId(null);
        setFbRawFolders([]);
        setFbRawPhotos([]);
        setFbAnalyticsEvents([]);
        setFbProofing([]);
        setFbActivities([]);
        setMobileSidebarOpen(false);
        setFolderModalOpen(false);
        setFbUploadOpen(false);
        setLightboxMedia(null);
        setQrFolder(null);
        setIdleLogoutNotice(reasonNotice);
        if (routeKindRef.current !== 'public') {
          setRoute({ kind: 'login' });
          syncUrlPath('/login', true);
        }
        try {
          await signOut(auth);
        } catch {
          // ignore signOut failure
        }
      } finally {
        idleLogoutInProgressRef.current = false;
      }
    },
    [clearTransitionTimers, syncUrlPath]
  );

  const ensureWorkspaceLoaded = useCallback(
    (uid: string) => {
      if (
        !auth.currentUser ||
        auth.currentUser.uid !== uid ||
        loadedUidRef.current === uid ||
        inFlightUidRef.current === uid
      ) {
        return;
      }
      inFlightUidRef.current = uid;
      setWorkspaceLoadError(null);
      setWorkspaceLoadingStage('loading_workspace');
      void loadFirebaseWorkspace(uid)
        .then((res) => {
          if (inFlightUidRef.current !== uid || auth.currentUser?.uid !== uid) {
            if (inFlightUidRef.current === uid) inFlightUidRef.current = null;
            return;
          }
          loadedUidRef.current = uid;
          setLoadedUid(uid);
          inFlightUidRef.current = null;
          setWorkspaceLoadError(null);
          const welcomeName = pendingWelcomeNameRef.current;
          pendingWelcomeNameRef.current = null;
          if (res.needsOnboarding) {
            setOpenedFolderId(null);
            setRoute({ kind: 'onboarding' });
            syncUrlPath('/onboarding', true);
            setWorkspaceLoadingStage(null);
            return;
          }
          const activeJoinCode = pendingJoinCodeRef.current;
          if (activeJoinCode) {
            setOpenedFolderId(null);
            setRoute({ kind: 'workspace', module: 'team' });
            syncUrlPath('/team', true);
            scheduleReadyToDashboard(0, () => {
              showToast(`Kode undangan ${activeJoinCode} siap digabungkan di Manajemen Tim.`);
            });
            return;
          }
          clearPendingJoinStorage();
          setPendingJoinCode(null);
          if (
            routeKindRef.current === 'landing' ||
            routeKindRef.current === 'login' ||
            routeKindRef.current === 'onboarding'
          ) {
            setOpenedFolderId(null);
            setRoute({ kind: 'workspace', module: 'dashboard' });
            syncUrlPath('/dashboard', true);
          }
          scheduleReadyToDashboard(0, () => {
            if (welcomeName) {
              showToast(`Masuk sebagai ${welcomeName}.`);
            }
          });
        })
        .catch((err) => {
          if (inFlightUidRef.current === uid) {
            inFlightUidRef.current = null;
            pendingWelcomeNameRef.current = null;
            setWorkspaceLoadError(
              err instanceof Error && err.message
                ? err.message
                : 'Gagal menghubungkan ke Cloud Firestore. Silakan coba lagi.'
            );
            setWorkspaceLoadingStage('loading_workspace');
          }
        });
    },
    [loadFirebaseWorkspace, scheduleReadyToDashboard, showToast, syncUrlPath]
  );

  // Sync Firebase Auth listener (runs once on auth sign-in / sign-out / hydration)
  useEffect(() => {
    let cancelled = false;
    const authTimeoutId = window.setTimeout(() => {
      if (!cancelled) {
        setAuthInitialized(true);
      }
    }, 6000);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      window.clearTimeout(authTimeoutId);
      if (cancelled) return;

      if (fbUser) {
        if (isIdleSessionExpired(IDLE_LOGOUT_TIMEOUT_MS)) {
          await performSessionSignOut(
            'Sesi Anda keluar otomatis karena tidak ada aktivitas selama 30 menit. Silakan masuk kembali.'
          );
          if (!cancelled) {
            setAuthInitialized(true);
          }
          return;
        }

        const now = Date.now();
        if (getLastSessionActivity() === null) {
          touchSessionActivity(now);
        }
        lastActivityRef.current = getLastSessionActivity() ?? now;
        lastPersistedActivityRef.current = lastActivityRef.current;

        const email = (fbUser.email || '').toLowerCase();
        const name = fbUser.displayName?.trim() || email.split('@')[0] || 'Kreator';
        void syncUserProfileToFirestore(fbUser).catch(() => {});
        setIdleLogoutNotice(null);
        setSession({
          isAuthenticated: true,
          mode: 'firebase',
          user: { id: fbUser.uid, name, email, role: 'admin' },
        });
        setSettings(loadWorkspaceSettings(fbUser.uid));
        setAuthInitialized(true);
        ensureWorkspaceLoaded(fbUser.uid);

        void fbUser
          .getIdToken()
          .then((token) => {
            if (cancelled) return;
            setSession((prev) =>
              prev && prev.user?.id === fbUser.uid ? { ...prev, token } : prev
            );
          })
          .catch(() => {});
      } else {
        loadedUidRef.current = null;
        setLoadedUid(null);
        inFlightUidRef.current = null;
        pendingWelcomeNameRef.current = null;
        clearSessionActivity();
        purgeLegacyDemoStorage();
        setSession(null);
        setWorkspaceRecord(null);
        setWorkspaceMember(null);
        setBotRuntime(EMPTY_BOT_RUNTIME);
        setSourceReadSeals({});
        setNeedsOnboarding(false);
        setRemovedFromTeamNotice(null);
        setWorkspaceLoadError(null);
        setWorkspaceLoadingStage(null);
        setAuthInitialized(true);
      }
    });
    return () => {
      cancelled = true;
      window.clearTimeout(authTimeoutId);
      unsub();
    };
  }, [ensureWorkspaceLoaded, performSessionSignOut]);

  // Auto-logout after 30 minutes of user inactivity (supports background tabs, sleep, and multi-tab sync)
  useEffect(() => {
    if (!session?.isAuthenticated) return;

    const initialLast = getLastSessionActivity();
    const nowInit = Date.now();
    if (initialLast !== null && nowInit - initialLast >= IDLE_LOGOUT_TIMEOUT_MS) {
      void performSessionSignOut(
        'Sesi Anda keluar otomatis karena tidak ada aktivitas selama 30 menit. Silakan masuk kembali.'
      );
      return;
    }

    lastActivityRef.current = initialLast ?? touchSessionActivity(nowInit);
    lastPersistedActivityRef.current = lastActivityRef.current;

    const triggerIdleLogout = () => {
      showToast('Sesi berakhir otomatis karena tidak aktif selama 30 menit.');
      void performSessionSignOut(
        'Sesi Anda keluar otomatis karena tidak ada aktivitas selama 30 menit. Silakan masuk kembali.'
      );
    };

    const checkIdleExpiration = () => {
      const now = Date.now();
      const storedLast = getLastSessionActivity();
      const latestActivity =
        storedLast !== null
          ? Math.max(lastActivityRef.current, storedLast)
          : lastActivityRef.current;
      lastActivityRef.current = latestActivity;

      if (now - latestActivity >= IDLE_LOGOUT_TIMEOUT_MS) {
        triggerIdleLogout();
        return true;
      }
      return false;
    };

    const recordUserActivity = () => {
      const now = Date.now();
      const storedLast = getLastSessionActivity();
      const latestActivity =
        storedLast !== null
          ? Math.max(lastActivityRef.current, storedLast)
          : lastActivityRef.current;

      if (now - latestActivity >= IDLE_LOGOUT_TIMEOUT_MS) {
        triggerIdleLogout();
        return;
      }

      lastActivityRef.current = now;
      if (now - lastPersistedActivityRef.current >= 10_000) {
        lastPersistedActivityRef.current = now;
        touchSessionActivity(now);
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkIdleExpiration();
      }
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key !== LAST_ACTIVITY_STORAGE_KEY) return;
      if (!e.newValue) {
        void performSessionSignOut(null);
        return;
      }
      const nextTs = Number(e.newValue);
      if (Number.isFinite(nextTs) && nextTs > lastActivityRef.current) {
        lastActivityRef.current = nextTs;
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
      'wheel',
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, recordUserActivity, { passive: true });
    }
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageChange);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId = window.setInterval(checkIdleExpiration, 15_000);

    return () => {
      window.clearInterval(intervalId);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, recordUserActivity);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageChange);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [session?.isAuthenticated, performSessionSignOut, showToast]);

  // Redirect URL to /onboarding or /dashboard when logged in, or /login when logged out
  useEffect(() => {
    if (route.kind === 'public') return;
    if (!authInitialized && !session) return;

    if (
      session?.isAuthenticated &&
      session.user &&
      loadedUid !== session.user.id &&
      loadedUidRef.current !== session.user.id &&
      inFlightUidRef.current !== session.user.id &&
      !workspaceLoadError
    ) {
      ensureWorkspaceLoaded(session.user.id);
      return;
    }

    if (
      session?.isAuthenticated &&
      session.user &&
      (loadedUid === session.user.id || loadedUidRef.current === session.user.id)
    ) {
      if (needsOnboarding) {
        if (route.kind !== 'onboarding') {
          setOpenedFolderId(null);
          setRoute({ kind: 'onboarding' });
          syncUrlPath('/onboarding', true);
        }
        return;
      }

      if (route.kind === 'landing' || route.kind === 'login' || route.kind === 'onboarding') {
        setOpenedFolderId(null);
        const nextModule: DashboardModule = pendingJoinCodeRef.current ? 'team' : 'dashboard';
        setRoute({ kind: 'workspace', module: nextModule });
        syncUrlPath(nextModule === 'team' ? '/team' : '/dashboard', true);
        return;
      }
    }

    if (session?.isAuthenticated && route.kind === 'workspace') {
      const targetPath =
        route.module === 'folders' && route.folderId
          ? `/folders/${encodeURIComponent(route.folderId)}`
          : MODULE_META[route.module].path;
      if (
        window.location.pathname === '/' ||
        window.location.pathname === '/beranda' ||
        window.location.pathname === '/login' ||
        window.location.pathname === '/onboarding'
      ) {
        syncUrlPath(targetPath, true);
      }
      return;
    }

    if ((route.kind === 'workspace' || route.kind === 'onboarding') && !session?.isAuthenticated) {
      setRoute({ kind: 'login' });
      syncUrlPath('/login', true);
    }
  }, [
    route,
    session,
    authInitialized,
    loadedUid,
    workspaceLoadingStage,
    needsOnboarding,
    workspaceLoadError,
    ensureWorkspaceLoaded,
    syncUrlPath,
  ]);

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

  // Unified Folders & Media derived from Cloud Firestore
  const {
    allFolders,
    activeFolders,
    trashedFolders,
    activeMedia,
    trashedMedia,
    activities,
    proofingSelections,
  } = useMemo(() => {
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

    const rawFolderMap = new Map(fbRawFolders.map((f) => [f.id, f]));
    const activeWsId = workspaceRecord?.id || null;

    const mappedMedia: MediaItem[] = fbRawPhotos.map((p) => {
      const parentRaw = rawFolderMap.get(p.folderId);
      const srcWsId = parentRaw?.sourceWorkspaceId?.trim() || '';
      const resolvedSeal =
        srcWsId && srcWsId !== activeWsId
          ? sourceReadSeals[srcWsId] ?? null
          : botRuntime.readSeal;
      return mapPhotoItemToMediaItem(
        p,
        fbMetricsMap.mediaDownloads.get(p.id) || 0,
        p.deletedAt ?? null,
        resolvedSeal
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
      activities: fbActivities,
      proofingSelections: fbProofing,
    };
  }, [
    fbRawFolders,
    fbRawPhotos,
    fbMetricsMap,
    fbActivities,
    fbProofing,
    botRuntime.readSeal,
    sourceReadSeals,
    workspaceRecord?.id,
  ]);

  const usedStorageMb = useMemo(() => {
    const allM = [...activeMedia, ...trashedMedia];
    return allM.reduce((acc, m) => acc + (m.sizeMb || 0), 0);
  }, [activeMedia, trashedMedia]);

  const trashCount = trashedFolders.length + trashedMedia.length;

  // Navigation Handlers
  const selectModule = useCallback(
    (mod: DashboardModule) => {
      setFloatingMenuOpen(false);
      setOpenedFolderId(null);
      setRoute({ kind: 'workspace', module: mod, folderId: null });
      syncUrlPath(MODULE_META[mod].path);
    },
    [syncUrlPath]
  );

  const openFolderDetail = useCallback(
    (folderId: string) => {
      setFloatingMenuOpen(false);
      if (typeof window !== 'undefined' && window.location.pathname !== MODULE_META.folders.path) {
        window.history.pushState(null, '', MODULE_META.folders.path);
      }
      setOpenedFolderId(folderId);
      setRoute({ kind: 'workspace', module: 'folders', folderId });
      syncUrlPath(`/folders/${encodeURIComponent(folderId)}`, false, {
        folderDetail: true,
        folderId,
      });
    },
    [syncUrlPath]
  );

  const closeFolderDetail = useCallback(() => {
    setFloatingMenuOpen(false);
    if (
      typeof window !== 'undefined' &&
      window.history.state &&
      typeof window.history.state === 'object' &&
      (window.history.state as { folderDetail?: boolean }).folderDetail
    ) {
      window.history.back();
      return;
    }
    setOpenedFolderId(null);
    setRoute({ kind: 'workspace', module: 'folders', folderId: null });
    syncUrlPath(MODULE_META.folders.path, true);
  }, [syncUrlPath]);


  const handleFirebaseSuccess = useCallback(
    (fbSession: AuthSession) => {
      const now = touchSessionActivity();
      lastActivityRef.current = now;
      lastPersistedActivityRef.current = now;
      setIdleLogoutNotice(null);
      setSession(fbSession);
      setAuthInitialized(true);

      const welcomeName = fbSession.user?.name || 'Kreator';
      const uid = fbSession.user?.id;
      if (uid) {
        setSettings(loadWorkspaceSettings(uid));
        if (loadedUidRef.current === uid) {
          if (needsOnboarding) {
            setRoute({ kind: 'onboarding' });
            syncUrlPath('/onboarding', true);
          } else {
            setRoute({ kind: 'workspace', module: 'dashboard' });
            syncUrlPath('/dashboard', true);
          }
          setWorkspaceLoadingStage(null);
          showToast(`Masuk sebagai ${welcomeName}.`);
        } else {
          pendingWelcomeNameRef.current = welcomeName;
          ensureWorkspaceLoaded(uid);
        }
      } else {
        setRoute({ kind: 'workspace', module: 'dashboard' });
        syncUrlPath('/dashboard', true);
        clearTransitionTimers();
        scheduleReadyToDashboard(150, () => {
          showToast(`Masuk sebagai ${welcomeName}.`);
        });
      }
    },
    [
      clearTransitionTimers,
      ensureWorkspaceLoaded,
      needsOnboarding,
      scheduleReadyToDashboard,
      syncUrlPath,
      showToast,
    ]
  );

  const handleLogout = useCallback(async () => {
    await performSessionSignOut(null);
  }, [performSessionSignOut]);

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
    const defaultExpiryIso =
      payload.expiresAt !== undefined
        ? payload.expiresAt
        : settings.defaultExpiryDays > 0
        ? new Date(Date.now() + settings.defaultExpiryDays * 86400000).toISOString()
        : null;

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
        workspaceId: workspaceRecord?.id || null,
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
  };

  const handleMoveFolderToTrash = async (folder: Folder) => {
    if (!session?.user) return;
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
    showToast(`Folder "${folder.name}" dipindahkan ke Sampah.`);
  };

  const handleMoveMediaToTrash = async (media: MediaItem) => {
    if (!session?.user) return;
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
    if (lightboxMedia?.id === media.id) setLightboxMedia(null);
    showToast(`"${media.title}" dipindahkan ke Sampah.`);
  };

  const handleBulkMoveToTrash = async (items: MediaItem[]) => {
    if (items.length === 0 || !session?.user) return;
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
    showToast(`${items.length} media dipindahkan ke Sampah.`);
  };

  const handleRestoreFolder = async (folder: Folder) => {
    if (!session?.user) return;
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
    showToast(`Folder "${folder.name}" berhasil dipulihkan.`);
  };

  const handleRestoreMedia = async (media: MediaItem) => {
    if (!session?.user) return;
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
    showToast(`"${media.title}" berhasil dipulihkan ke folder asalnya.`);
  };

  const handleRestoreAllTrash = async () => {
    if (!session?.user) return;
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
    showToast('Seluruh item di Sampah berhasil dipulihkan.');
  };

  const handlePurgeFolder = async (folder: Folder) => {
    if (!session?.user) return;
    await deleteFolderRecord(folder.id);
    recordCloudActivity(
      session.user.id,
      'trash_purge',
      `Folder "${folder.name}" dihapus permanen`
    );
    await loadFirebaseWorkspace(session.user.id);
    showToast(`Folder "${folder.name}" dihapus permanen.`);
  };

  const handlePurgeMedia = async (media: MediaItem) => {
    if (!session?.user) return;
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
    showToast(`"${media.title}" dihapus permanen.`);
  };

  const handleEmptyTrash = async () => {
    if (!session?.user) return;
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
    showToast('Sampah berhasil dikosongkan.');
  };

  const recordDownloadCounter = useCallback(
    (folderId: string, mediaId: string, mediaTitle?: string) => {
      if (!session?.user) return;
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
    },
    [session?.user, recordCloudActivity]
  );

  const handleDownloadMedia = async (media: MediaItem) => {
    const base = (media.originalFilename || media.title || 'foto').replace(/\.[^.]+$/, '');
    const fileName = `${base.replace(/[^a-zA-Z0-9._-]/g, '_') || 'foto'}.jpg`;
    const fetchUrl = media.telegramFileId
      ? buildTelegramFileUrl(media.telegramFileId, media.readSeal ?? botRuntime.readSeal, {
          download: true,
          name: fileName,
        })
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
    if (media.folderId === targetFolderId || !session?.user) return;
    const targetFolder = activeFolders.find((f) => f.id === targetFolderId);
    if (!targetFolder) return;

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
    showToast(`Media dipindahkan ke "${targetFolder.name}".`);
  };

  const handleBulkMoveToFolder = async (items: MediaItem[], targetFolderId: string) => {
    const targetFolder = activeFolders.find((f) => f.id === targetFolderId);
    if (!targetFolder || items.length === 0 || !session?.user) return;

    const movable = items.filter((m) => m.folderId !== targetFolderId);
    if (movable.length === 0) return;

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
    showToast(`${movable.length} media dipindahkan ke "${targetFolder.name}".`);
  };

  const handleUpdateMediaDetails = async (
    media: MediaItem,
    patch: { title: string; tags: string[] }
  ) => {
    if (!session?.user) return;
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
    setLightboxMedia((prev) =>
      prev && prev.id === media.id ? { ...prev, title: patch.title, tags: patch.tags } : prev
    );
    showToast('Judul & tag foto diperbarui.');
  };

  const handleSetAsFolderCover = async (media: MediaItem) => {
    if (!session?.user) return;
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
    showToast(`"${media.title}" dijadikan sampul folder.`);
  };

  const handleDeleteProofing = async (selection: ProofingSelection) => {
    if (!session?.user) return;
    await deleteProofingSelection(selection.folderId, selection.id);
    setFbProofing((prev) => prev.filter((s) => s.id !== selection.id));
    showToast('Kiriman pilihan favorit dihapus.');
  };

  const handleOpenUpload = (preferredFolderId?: string) => {
    setUploadInitialFolderId(preferredFolderId || activeFolders[0]?.id);
    setFbUploadOpen(true);
  };

  const effectiveWorkspaceRole: WorkspaceRole =
    workspaceMember?.role ??
    (workspaceRecord && session?.user?.id === workspaceRecord.ownerId ? 'owner' : 'viewer');
  const canEditMedia = effectiveWorkspaceRole !== 'viewer';
  const effectiveTelegramStatus: AuthStatus['telegram'] = botRuntime.configured
    ? {
        configured: true,
        botUsername: botRuntime.botUsername,
        error: null,
      }
    : telegramStatus;

  const handleSaveSettings = (next: WorkspaceSettings) => {
    setSettings(next);
    if (session?.user?.id) {
      saveWorkspaceSettings(session.user.id, next);
      void saveCloudWorkspaceSettings(session.user.id, next);
    }
    if (effectiveWorkspaceRole === 'owner' && workspaceRecord?.id) {
      void saveWorkspaceSettingsById(workspaceRecord.id, next);
    }
    showToast('Pengaturan workspace berhasil disimpan.');
  };

  const trackPublicVisit = useCallback(
    (folderId: string) => {
      if (!session?.user) return;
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
    },
    [session?.user]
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
      />
    );
  }

  // 2. Initial Load Gate — Separate landing-page loader vs returning-session workspace check
  if (!authInitialized && !session) {
    const hasActiveSessionHint =
      getLastSessionActivity() !== null && !isIdleSessionExpired(IDLE_LOGOUT_TIMEOUT_MS);
    if (hasActiveSessionHint || route.kind === 'workspace') {
      return <WorkspaceLoadingScreen stage="checking_session" />;
    }
    return <LandingLoadingScreen />;
  }

  // 3. Authenticated Transition / Workspace Loading Screen
  if (
    session?.isAuthenticated &&
    (workspaceLoadError !== null ||
      route.kind === 'landing' ||
      route.kind === 'login' ||
      workspaceLoadingStage !== null)
  ) {
    return (
      <WorkspaceLoadingScreen
        stage={
          workspaceLoadingStage ||
          (loadedUid === session.user?.id && !needsOnboarding ? 'ready' : 'loading_workspace')
        }
        user={session.user}
        error={workspaceLoadError}
        onRetry={() => {
          setWorkspaceLoadError(null);
          loadedUidRef.current = null;
          setLoadedUid(null);
          inFlightUidRef.current = null;
          if (session.user?.id) {
            ensureWorkspaceLoaded(session.user.id);
          }
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  // 3b. Onboarding Gate — New user or member removed/pending team approval
  if (session?.isAuthenticated && session.user && (needsOnboarding || route.kind === 'onboarding')) {
    return (
      <OnboardingView
        user={{
          uid: session.user.id,
          name: session.user.name,
          email: session.user.email,
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        initialJoinCode={pendingJoinCode}
        pendingJoin={
          workspaceMember?.status === 'pending' && workspaceRecord
            ? {
                workspaceId: workspaceRecord.id,
                workspaceName: workspaceRecord.name,
                role: workspaceMember.role,
              }
            : null
        }
        removedNotice={removedFromTeamNotice}
        managerBotStatus={managerBotStatus}
        onCompletedWorkspace={async () => {
          clearPendingJoinStorage();
          setPendingJoinCode(null);
          const uid = session.user!.id;
          loadedUidRef.current = null;
          setLoadedUid(null);
          inFlightUidRef.current = uid;
          try {
            const res = await loadFirebaseWorkspace(uid);
            loadedUidRef.current = uid;
            setLoadedUid(uid);
            if (!res.needsOnboarding) {
              setRoute({ kind: 'workspace', module: 'dashboard' });
              syncUrlPath('/dashboard', true);
              showToast('Workspace siap digunakan.');
            }
          } finally {
            inFlightUidRef.current = null;
          }
        }}
      />
    );
  }

  // 4. Landing Page (/) — Hanya untuk pengunjung yang belum masuk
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
      />
    );
  }

  // 5. Direct Login Gate — Never render Dashboard before authentication succeeds
  if (route.kind === 'login' || !session?.isAuthenticated || !session.user) {
    return (
      <LoginPage
        theme={theme}
        sessionNotice={idleLogoutNotice}
        inviteNotice={
          pendingJoinCode
            ? `Undangan Tim (${pendingJoinCode}): masuk atau daftar akun terlebih dahulu untuk bergabung ke tim.`
            : null
        }
        onDismissNotice={() => setIdleLogoutNotice(null)}
        onBackToLanding={() => {
          setIdleLogoutNotice(null);
          setRoute({ kind: 'landing' });
          syncUrlPath('/');
        }}
        onToggleTheme={toggleTheme}
        onFirebaseSuccess={handleFirebaseSuccess}
      />
    );
  }

  const activeModule = route.kind === 'workspace' ? route.module : 'dashboard';
  const openedFolder =
    activeModule === 'folders' && openedFolderId
      ? activeFolders.find((f) => f.id === openedFolderId) || null
      : null;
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

              {canEditMedia && activeModule !== 'folders' && (
                <>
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
                </>
              )}
            </div>
          </div>
        </header>

        {/* Active Module Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {fbLoading && activeFolders.length === 0 ? (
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
                  analyticsEvents={fbAnalyticsEvents}
                  workspaceReadSeal={botRuntime.readSeal}
                  sourceReadSeals={sourceReadSeals}
                  readOnly={!canEditMedia}
                  copiedFolderId={copiedFolderId}
                  onCopyShareLink={handleCopyShareLink}
                  onOpenFolderInMedia={openFolderDetail}
                  onCreateFolder={() => {
                    setEditingFolder(null);
                    setFolderModalOpen(true);
                  }}
                />
              )}

              {activeModule === 'folders' &&
                (openedFolder ? (
                  <div className="space-y-4 sm:space-y-5 pb-20">
                    <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] truncate">
                      {openedFolder.name}
                    </h2>

                    <MediaGalleryView
                      activeFolders={activeFolders}
                      activeMedia={activeMedia}
                      selectedFolderFilter={openedFolder.id}
                      hideFolderFilter
                      readOnly={!canEditMedia}
                      onChangeFolderFilter={(folderId) =>
                        folderId === 'all' ? closeFolderDetail() : openFolderDetail(folderId)
                      }
                      onOpenUpload={(folderId) => handleOpenUpload(folderId)}
                      onOpenLightbox={(media) => setLightboxMedia(media)}
                      onDownloadMedia={handleDownloadMedia}
                      onMoveMediaToTrash={handleMoveMediaToTrash}
                      onBulkMoveToTrash={handleBulkMoveToTrash}
                      onBulkMoveToFolder={handleBulkMoveToFolder}
                    />
                  </div>
                ) : (
                  <FoldersManagerView
                    folders={activeFolders}
                    activeMedia={activeMedia}
                    copiedFolderId={copiedFolderId}
                    workspaceReadSeal={botRuntime.readSeal}
                    sourceReadSeals={sourceReadSeals}
                    readOnly={!canEditMedia}
                    onCreateFolder={() => {
                      setEditingFolder(null);
                      setFolderModalOpen(true);
                    }}
                    onUploadMedia={() => handleOpenUpload()}
                    onEditFolder={(folder) => {
                      setEditingFolder(folder);
                      setFolderModalOpen(true);
                    }}
                    onOpenFolder={openFolderDetail}
                    onCopyShareLink={handleCopyShareLink}
                    onOpenQrCode={(folder) => setQrFolder(folder)}
                    onMoveFolderToTrash={handleMoveFolderToTrash}
                  />
                ))}

              {activeModule === 'converter' && <RawConverterView />}

              {activeModule === 'trash' && (
                <TrashView
                  trashedFolders={trashedFolders}
                  trashedMedia={trashedMedia}
                  allFolders={allFolders}
                  retentionDays={settings.trashRetentionDays}
                  readOnly={!canEditMedia}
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

              {activeModule === 'team' && (
                <TeamManagementView
                  userId={session.user.id}
                  userName={session.user.name}
                  userEmail={session.user.email}
                  userRole={effectiveWorkspaceRole}
                  workspace={workspaceRecord}
                  initialJoinCode={pendingJoinCode}
                  onConsumeInitialJoinCode={() => {
                    clearPendingJoinStorage();
                    setPendingJoinCode(null);
                  }}
                  onFoldersSynced={async () => {
                    await loadFirebaseWorkspace(session.user!.id);
                  }}
                  onWorkspaceJoined={async (joinRes) => {
                    const uid = session.user!.id;
                    loadedUidRef.current = null;
                    setLoadedUid(null);
                    inFlightUidRef.current = uid;
                    try {
                      const res = await loadFirebaseWorkspace(uid);
                      loadedUidRef.current = uid;
                      setLoadedUid(uid);
                      if (res.needsOnboarding || joinRes.status === 'pending') {
                        setRoute({ kind: 'onboarding' });
                        syncUrlPath('/onboarding', true);
                        showToast(
                          `Permintaan bergabung ke ${joinRes.workspaceName} dikirim. Menunggu persetujuan Ketua Tim.`
                        );
                      } else {
                        setOpenedFolderId(null);
                        setRoute({ kind: 'workspace', module: 'folders' });
                        syncUrlPath('/folders', true);
                        showToast(
                          joinRes.movedFolderCount > 0
                            ? `Berhasil bergabung ke ${joinRes.workspaceName} & ${joinRes.movedFolderCount} folder dipindahkan.`
                            : `Berhasil bergabung ke tim ${joinRes.workspaceName}.`
                        );
                      }
                    } finally {
                      inFlightUidRef.current = null;
                    }
                  }}
                  onWorkspaceLeft={async () => {
                    const uid = session.user!.id;
                    loadedUidRef.current = null;
                    setLoadedUid(null);
                    inFlightUidRef.current = uid;
                    try {
                      const res = await loadFirebaseWorkspace(uid);
                      loadedUidRef.current = uid;
                      setLoadedUid(uid);
                      if (res.needsOnboarding) {
                        setRoute({ kind: 'onboarding' });
                        syncUrlPath('/onboarding', true);
                      }
                    } finally {
                      inFlightUidRef.current = null;
                    }
                  }}
                  onNotify={showToast}
                />
              )}

              {activeModule === 'settings' && (
                <SettingsView
                  settings={settings}
                  telegramStatus={effectiveTelegramStatus}
                  serverRuntime={serverRuntime}
                  userRole={effectiveWorkspaceRole}
                  botRuntime={botRuntime}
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

      {/* Firebase + Telegram RAW Converter Upload Modal */}
      <UploadModal
        isOpen={fbUploadOpen}
        user={fbUserAccount}
        adminToken={session.token || ''}
        folders={fbRawFolders.filter((f) => !f.deletedAt)}
        initialFolderId={uploadInitialFolderId}
        workspaceId={workspaceRecord?.id || null}
        botUploadSeal={botRuntime.uploadSeal}
        telegramStatus={effectiveTelegramStatus}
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

      {/* Lightbox Media Preview */}
      <MediaLightboxModal
        media={lightboxMedia}
        mediaList={activeMedia}
        activeFolders={activeFolders}
        readOnly={!canEditMedia}
        onClose={() => setLightboxMedia(null)}
        onSelectMedia={(item) => setLightboxMedia(item)}
        onDownloadMedia={handleDownloadMedia}
        onMoveMediaToFolder={handleMoveMediaToFolder}
        onMoveMediaToTrash={handleMoveMediaToTrash}
        onUpdateMediaDetails={handleUpdateMediaDetails}
        onSetAsFolderCover={handleSetAsFolderCover}
      />

      {/* Floating Action Menu inside Opened Folder */}
      {openedFolder && !lightboxMedia && (
        <>
          {floatingMenuOpen && (
            <div
              onClick={() => setFloatingMenuOpen(false)}
              className="fixed inset-0 z-30 bg-black/20 dark:bg-black/40 backdrop-blur-[1px]"
              aria-hidden="true"
            />
          )}

          <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end">
            {floatingMenuOpen && (
              <div
                role="menu"
                aria-label="Menu aksi folder"
                className="mb-3 w-64 rounded-2xl bg-white/95 dark:bg-[#16161B]/95 backdrop-blur-md border border-[#E6E8EC] dark:border-[#27272F] shadow-2xl overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-[#E6E8EC] dark:border-[#232329]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5] truncate">
                      {openedFolder.name}
                    </span>
                    <StatusBadge status={openedFolder.status} compact />
                  </div>
                  <p className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                    /f/{openedFolder.slug}
                  </p>
                </div>

                <div className="p-1.5 space-y-0.5">
                  {canEditMedia && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setFloatingMenuOpen(false);
                        handleOpenUpload(openedFolder.id);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#111827] dark:text-[#F4F4F5] hover:bg-[#F3F4F6] dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-[#4F46E5] dark:text-[#818CF8]" />
                      <span>Unggah Foto</span>
                    </button>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleCopyShareLink(openedFolder);
                      setFloatingMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#111827] dark:text-[#F4F4F5] hover:bg-[#F3F4F6] dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {copiedFolderId === openedFolder.id ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4 text-[#6B7280] dark:text-[#A1A1AA]" />
                    )}
                    <span>{copiedFolderId === openedFolder.id ? 'Tautan Disalin' : 'Salin Tautan'}</span>
                  </button>

                  {canEditMedia && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setFloatingMenuOpen(false);
                        setEditingFolder(openedFolder);
                        setFolderModalOpen(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#111827] dark:text-[#F4F4F5] hover:bg-[#F3F4F6] dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4 text-[#6B7280] dark:text-[#A1A1AA]" />
                      <span>Edit Folder</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-[#E6E8EC] dark:border-[#232329]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={closeFolderDetail}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-[#111827] dark:text-[#F4F4F5] hover:bg-[#F3F4F6] dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4 text-[#6B7280] dark:text-[#A1A1AA]" />
                    <span>Semua Folder</span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setFloatingMenuOpen((v) => !v)}
              aria-expanded={floatingMenuOpen}
              aria-label={floatingMenuOpen ? 'Tutup menu folder' : 'Buka menu folder'}
              className="w-12 h-12 rounded-full bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] shadow-lg shadow-black/25 dark:shadow-black/50 border border-white/10 dark:border-black/10 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              {floatingMenuOpen ? <X className="w-5 h-5" /> : <MoreVertical className="w-5 h-5" />}
            </button>
          </div>
        </>
      )}

      {/* In-page Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 z-50 px-4 py-2.5 rounded-xl bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] text-xs font-medium shadow-xl border border-white/10 dark:border-black/10 ${
            openedFolder ? 'bottom-20' : 'bottom-5'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
