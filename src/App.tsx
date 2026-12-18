import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  Copy,
  Download,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Grid2x2,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Settings2,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  formatBytes,
  formatExifLine,
  type AuthStatus,
  type FolderItem,
  type PhotoItem,
  type UserAccount,
} from './types';
import { onIdTokenChanged, signOut } from 'firebase/auth';
import { auth, syncUserProfileToFirestore } from './firebase';
import {
  deleteFolderRecord,
  deletePhotoFromFolder,
  getFolderBySlug,
  getOwnerGalleryKey,
  listDiscoverableFolders,
  listFolderPhotos,
  listMyFolders,
  listPublicPhotos,
} from './services/firestoreGallery';
import { ProtectedImage } from './components/ProtectedImage';
import { LightboxModal } from './components/LightboxModal';
import { PinGateModal } from './components/PinGateModal';
import { UploadModal } from './components/UploadModal';
import { RawConverterView } from './components/RawConverterView';
import { AdminAccessModal } from './components/AdminAccessModal';
import { FolderFormModal } from './components/FolderFormModal';
import { MyFoldersManager } from './components/MyFoldersManager';
import { buildStoreZipBlob, type ZipEntryInput } from './utils/zipDownload';

type NavTab = 'gallery' | 'folders' | 'manage' | 'converter';
type FolderViewMode = 'full' | 'grid4' | 'list';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('gallery');
  const [folderViewMode, setFolderViewMode] = useState<FolderViewMode>(() => {
    if (typeof window === 'undefined') return 'grid4';
    const saved = window.localStorage.getItem('lensaarsip_folder_view');
    return saved === 'list' || saved === 'grid4' || saved === 'full' ? saved : 'grid4';
  });

  const handleSelectFolderViewMode = (mode: FolderViewMode) => {
    setFolderViewMode(mode);
    try {
      window.localStorage.setItem('lensaarsip_folder_view', mode);
    } catch {
      // ignore storage errors
    }
  };

  // Firebase Auth readiness & current ID token held in React state
  const [authReady, setAuthReady] = useState(false);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [folderTokens, setFolderTokens] = useState<Record<string, string>>({});

  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    role: null,
    user: null,
    unlockedFolderId: null,
    telegram: { configured: false, botUsername: null, error: null },
  });

  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [myFolders, setMyFolders] = useState<FolderItem[]>([]);
  const [loadingMyFolders, setLoadingMyFolders] = useState(false);

  const [publicPhotos, setPublicPhotos] = useState<PhotoItem[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(true);

  const [activeFolder, setActiveFolder] = useState<FolderItem | null>(null);
  const [folderPhotos, setFolderPhotos] = useState<PhotoItem[]>([]);
  const [loadingFolderPhotos, setLoadingFolderPhotos] = useState(false);

  // Multi-selection downloader state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [bulkDownloadMode, setBulkDownloadMode] = useState<'direct' | 'zip' | null>(null);
  const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickPhotoIdRef = useRef<string | null>(null);

  // Modals
  const [pinTargetFolder, setPinTargetFolder] = useState<FolderItem | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoItem | null>(null);
  const [lightboxScope, setLightboxScope] = useState<'public' | 'folder'>('public');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadInitialFolderId, setUploadInitialFolderId] = useState<string | undefined>(undefined);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [openUploadAfterAuth, setOpenUploadAfterAuth] = useState(false);
  const [folderFormOpen, setFolderFormOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<FolderItem | null>(null);

  const [copiedFolderId, setCopiedFolderId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const fetchAuthStatus = useCallback(
    async (tokenOverride?: string | null) => {
      try {
        const headers: HeadersInit = {};
        const tok = tokenOverride ?? userToken;
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const resp = await fetch('/api/auth/status', { headers });
        if (resp.ok) {
          const data = (await resp.json()) as AuthStatus;
          setAuthStatus(data);
          if (data.user) setCurrentUser(data.user);
        }
      } catch {
        // ignore transient network errors
      }
    },
    [userToken]
  );

  const fetchFolders = useCallback(
    async (uidOverride?: string | null) => {
      try {
        const uid = uidOverride === undefined ? currentUser?.id : uidOverride;
        const list = await listDiscoverableFolders(uid);
        setFolders(list);
        return list;
      } catch {
        return [];
      }
    },
    [currentUser?.id]
  );

  const fetchMyFolders = useCallback(
    async (uidOverride?: string | null) => {
      const uid = uidOverride === undefined ? currentUser?.id : uidOverride;
      if (!uid) {
        setMyFolders([]);
        return;
      }
      setLoadingMyFolders(true);
      try {
        const list = await listMyFolders(uid);
        setMyFolders(list);
      } catch {
        // ErrorBoundary / toast fallback
      } finally {
        setLoadingMyFolders(false);
      }
    },
    [currentUser?.id]
  );

  const fetchPublicPhotos = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const list = await listPublicPhotos();
      setPublicPhotos(list);
    } catch {
      // ignore
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  const openFolderWithToken = useCallback(
    async (folder: FolderItem, explicitGalleryKey?: string) => {
      let galleryKey: string | null = folder.isPublic ? 'public' : explicitGalleryKey || folderTokens[folder.id] || null;

      if (!folder.isPublic && !galleryKey && folder.isOwner) {
        try {
          galleryKey = await getOwnerGalleryKey(folder.id);
          setFolderTokens((prev) => ({ ...prev, [folder.id]: galleryKey! }));
        } catch {
          galleryKey = null;
        }
      }

      if (!folder.isPublic && !galleryKey) {
        setPinTargetFolder(folder);
        return;
      }

      setActiveFolder(folder);
      setActiveTab('folders');
      setSelectionMode(false);
      setSelectedPhotoIds(new Set());
      setLoadingFolderPhotos(true);
      try {
        const photosList = await listFolderPhotos(folder.id, galleryKey!);
        setFolderPhotos(photosList);
      } catch {
        setActiveFolder(null);
        setPinTargetFolder(folder);
      } finally {
        setLoadingFolderPhotos(false);
      }
    },
    [folderTokens]
  );

  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          const email = (fbUser.email || '').toLowerCase();
          const name =
            fbUser.displayName?.trim() || (email ? email.split('@')[0] : '') || 'Pengguna';
          setUserToken(token);
          setCurrentUser({ id: fbUser.uid, email, name });
          setAuthReady(true);
          syncUserProfileToFirestore(fbUser).catch(() => {});
          fetchAuthStatus(token);
          fetchFolders(fbUser.uid);
          fetchMyFolders(fbUser.uid);
        } catch {
          setUserToken(null);
          setCurrentUser(null);
          setAuthReady(true);
        }
      } else {
        setUserToken(null);
        setCurrentUser(null);
        setMyFolders([]);
        setAuthReady(true);
        fetchAuthStatus(null);
        fetchFolders(null);
      }
    });

    fetchPublicPhotos();
    fetchFolders(null).then(async (loadedFolders) => {
      const params = new URLSearchParams(window.location.search);
      const slug = params.get('folder');
      if (slug) {
        const match = loadedFolders.find((f) => f.slug === slug) || (await getFolderBySlug(slug, auth.currentUser?.uid));
        if (match) {
          setActiveTab('folders');
          if (match.isPublic) openFolderWithToken(match);
          else setPinTargetFolder(match);
        }
      }
    });

    return () => unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const getEffectiveTokenForPhoto = useCallback(
    (photo: PhotoItem): { token: string | null; requiresAuth: boolean } => {
      const folder =
        folders.find((f) => f.id === photo.folderId) ||
        myFolders.find((f) => f.id === photo.folderId);
      const isPublic = folder ? folder.isPublic : true;
      if (isPublic) return { token: null, requiresAuth: false };

      const ownerTok = folder?.isOwner ? userToken : null;
      return {
        token: ownerTok || folderTokens[photo.folderId] || null,
        requiresAuth: true,
      };
    },
    [folders, myFolders, userToken, folderTokens]
  );

  const isOwnedPhoto = useCallback(
    (photo: PhotoItem): boolean => {
      if (!userToken || !currentUser) return false;
      return myFolders.some((f) => f.id === photo.folderId);
    },
    [userToken, currentUser, myFolders]
  );

  const resolvePhotoDownloadRequest = useCallback(
    (photo: PhotoItem): { url: string; headers: HeadersInit; fileName: string } => {
      const base = photo.originalFilename.replace(/\.[^.]+$/, '') || photo.title || 'foto';
      const safeBase = base.replace(/[^a-zA-Z0-9._-]/g, '_') || 'foto';
      const fileName = `${safeBase}.jpg`;
      const headers: HeadersInit = {};

      let url: string;
      if (photo.assetUrl) {
        url = photo.assetUrl;
      } else if (photo.telegramFileId) {
        url = `/api/telegram/file/${encodeURIComponent(photo.telegramFileId)}?download=1&name=${encodeURIComponent(fileName)}`;
      } else {
        const { token, requiresAuth } = getEffectiveTokenForPhoto(photo);
        if (requiresAuth && token) headers.Authorization = `Bearer ${token}`;
        url = `/api/photos/${encodeURIComponent(photo.id)}/download`;
      }

      return { url, headers, fileName };
    },
    [getEffectiveTokenForPhoto]
  );

  const handleDownloadPhoto = async (photo: PhotoItem) => {
    const { url: fetchUrl, headers, fileName } = resolvePhotoDownloadRequest(photo);

    const resp = await fetch(fetchUrl, { headers });
    if (!resp.ok) {
      showToast('Gagal mengunduh foto. Pastikan konfigurasi Telegram aktif.');
      return;
    }

    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const togglePhotoSelection = (photoId: string) => {
    setSelectedPhotoIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
  };

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartPosRef.current = null;
  }, []);

  const startLongPress = useCallback(
    (photoId: string, e: ReactPointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelLongPress();
      longPressStartPosRef.current = { x: e.clientX, y: e.clientY };
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressStartPosRef.current = null;
        suppressNextClickPhotoIdRef.current = photoId;
        setSelectionMode(true);
        setSelectedPhotoIds((prev) => {
          const next = new Set(prev);
          next.add(photoId);
          return next;
        });
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(18);
        }
        window.setTimeout(() => {
          if (suppressNextClickPhotoIdRef.current === photoId) {
            suppressNextClickPhotoIdRef.current = null;
          }
        }, 600);
      }, 450);
    },
    [cancelLongPress]
  );

  const moveLongPress = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const start = longPressStartPosRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        cancelLongPress();
      }
    },
    [cancelLongPress]
  );

  const handleFolderPhotoClick = (photo: PhotoItem) => {
    if (suppressNextClickPhotoIdRef.current === photo.id) {
      suppressNextClickPhotoIdRef.current = null;
      return;
    }
    if (selectionMode) {
      togglePhotoSelection(photo.id);
    } else {
      setLightboxScope('folder');
      setLightboxPhoto(photo);
    }
  };

  const handleBulkDownloadSelected = async (mode: 'direct' | 'zip') => {
    const selectedList = folderPhotos.filter((p) => selectedPhotoIds.has(p.id));
    if (selectedList.length === 0 || bulkDownloading) return;

    if (selectedList.length === 1 || mode === 'direct') {
      setBulkDownloading(true);
      setBulkDownloadMode('direct');
      setBulkProgress({ current: 0, total: selectedList.length });
      let successCount = 0;
      let failedCount = 0;

      try {
        for (let i = 0; i < selectedList.length; i++) {
          const photo = selectedList[i];
          setBulkProgress({ current: i + 1, total: selectedList.length });
          const { url, headers, fileName } = resolvePhotoDownloadRequest(photo);
          try {
            const resp = await fetch(url, { headers });
            if (!resp.ok) {
              failedCount++;
              continue;
            }
            const blob = await resp.blob();
            const dlUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = dlUrl;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
            successCount++;
            if (i < selectedList.length - 1) {
              await new Promise((r) => window.setTimeout(r, 320));
            }
          } catch {
            failedCount++;
          }
        }

        if (successCount === 0) {
          showToast('Gagal mengunduh foto terpilih. Pastikan konfigurasi Telegram aktif.');
          return;
        }

        showToast(
          failedCount > 0
            ? `${successCount} foto diunduh langsung (${failedCount} gagal).`
            : `${successCount} foto berhasil diunduh langsung tanpa ZIP.`
        );
        setSelectionMode(false);
        setSelectedPhotoIds(new Set());
      } finally {
        setBulkDownloading(false);
        setBulkDownloadMode(null);
        setBulkProgress(null);
      }
      return;
    }

    setBulkDownloading(true);
    setBulkDownloadMode('zip');
    setBulkProgress({ current: 0, total: selectedList.length });
    const entries: ZipEntryInput[] = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < selectedList.length; i++) {
        const photo = selectedList[i];
        setBulkProgress({ current: i + 1, total: selectedList.length });
        const { url, headers, fileName } = resolvePhotoDownloadRequest(photo);
        try {
          const resp = await fetch(url, { headers });
          if (!resp.ok) {
            failedCount++;
            continue;
          }
          const buf = new Uint8Array(await resp.arrayBuffer());
          entries.push({ filename: fileName, data: buf });
        } catch {
          failedCount++;
        }
      }

      if (entries.length === 0) {
        showToast('Gagal mengunduh foto terpilih. Pastikan koneksi & konfigurasi Telegram aktif.');
        return;
      }

      const zipBlob = buildStoreZipBlob(entries);
      const zipBase =
        (activeFolder?.slug || activeFolder?.name || 'galeri')
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/g, '-')
          .replace(/^-|-$/g, '') || 'galeri';
      const zipName = `${zipBase}-${entries.length}-foto.zip`;

      const dlUrl = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = zipName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);

      showToast(
        failedCount > 0
          ? `${entries.length} foto diunduh ke ZIP (${failedCount} gagal).`
          : `${entries.length} foto berhasil dikemas & diunduh (${zipName}).`
      );
      setSelectionMode(false);
      setSelectedPhotoIds(new Set());
    } finally {
      setBulkDownloading(false);
      setBulkDownloadMode(null);
      setBulkProgress(null);
    }
  };

  const handleDeletePhoto = async (photo: PhotoItem) => {
    if (!currentUser) return;
    const folder =
      myFolders.find((f) => f.id === photo.folderId) ||
      folders.find((f) => f.id === photo.folderId);
    if (!folder) return;

    try {
      const galleryKey = folder.isPublic ? 'public' : await getOwnerGalleryKey(folder.id);
      await deletePhotoFromFolder({ folder, galleryKey, photo });
      setLightboxPhoto(null);
      setPublicPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      setFolderPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      fetchFolders();
      fetchMyFolders();
      showToast('Foto berhasil dihapus.');
    } catch {
      showToast('Tidak memiliki izin menghapus foto ini.');
    }
  };

  const handleDeleteFolder = async (folder: FolderItem) => {
    if (!currentUser) return;
    try {
      await deleteFolderRecord(folder.id);
      if (activeFolder?.id === folder.id) {
        setActiveFolder(null);
        setFolderPhotos([]);
      }
      fetchFolders();
      fetchMyFolders();
      fetchPublicPhotos();
      showToast(`Folder "${folder.name}" dihapus.`);
    } catch {
      showToast('Gagal menghapus folder.');
    }
  };

  const handleCopyShareLink = (folder: FolderItem) => {
    const url = `${window.location.origin}/?folder=${encodeURIComponent(folder.slug)}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedFolderId(folder.id);
      showToast('Tautan folder disalin.');
      setTimeout(() => setCopiedFolderId(null), 2000);
    });
  };

  const handleUploadCta = (targetFolderId?: string) => {
    setUploadInitialFolderId(targetFolderId);
    if (userToken) {
      setUploadOpen(true);
    } else {
      setOpenUploadAfterAuth(true);
      setAuthModalOpen(true);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
    } catch {
      // ignore signOut failure and clear local state anyway
    }
    setUserToken(null);
    setCurrentUser(null);
    setMyFolders([]);
    if (activeFolder && !activeFolder.isPublic && !folderTokens[activeFolder.id]) {
      setActiveFolder(null);
      setFolderPhotos([]);
    }
    fetchFolders(null);
    showToast('Keluar dari akun.');
  };

  const activeLightboxList = lightboxScope === 'folder' ? folderPhotos : publicPhotos;
  const activeLightboxAuth = lightboxPhoto
    ? getEffectiveTokenForPhoto(lightboxPhoto)
    : { token: null, requiresAuth: false };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] text-zinc-900">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-40 bg-[#FAFAFA]/95 backdrop-blur-sm border-b border-zinc-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('gallery');
              setActiveFolder(null);
            }}
            className="text-lg font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            LensaArsip
          </button>

          {/* Zone 2: 4 Concise Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600">
            <button
              type="button"
              onClick={() => {
                setActiveTab('gallery');
                setActiveFolder(null);
              }}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'gallery'
                  ? 'text-zinc-950 underline underline-offset-8 decoration-2'
                  : 'hover:text-zinc-950'
              }`}
            >
              Galeri
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('folders');
                setActiveFolder(null);
              }}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'folders'
                  ? 'text-zinc-950 underline underline-offset-8 decoration-2'
                  : 'hover:text-zinc-950'
              }`}
            >
              Folder PIN
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('manage');
                setActiveFolder(null);
              }}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'manage'
                  ? 'text-zinc-950 underline underline-offset-8 decoration-2'
                  : 'hover:text-zinc-950'
              }`}
            >
              Kelola Folder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('converter')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'converter'
                  ? 'text-zinc-950 underline underline-offset-8 decoration-2'
                  : 'hover:text-zinc-950'
              }`}
            >
              Konverter RAW
            </button>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => handleUploadCta()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Unggah Foto
            </button>
          </div>
        </div>

        {/* Mobile Nav */}
        <div className="flex md:hidden items-center justify-around border-t border-zinc-100 px-3 py-2 text-xs font-medium text-zinc-600">
          {(
            [
              ['gallery', 'Galeri'],
              ['folders', 'Folder PIN'],
              ['manage', 'Kelola'],
              ['converter', 'RAW'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                if (id !== 'folders') setActiveFolder(null);
              }}
              className={`px-2 py-1 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === id ? 'text-zinc-950 font-semibold' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {activeTab === 'gallery' && (
          <section className="max-w-7xl mx-auto px-6 py-10 space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-6 pb-8 border-b border-zinc-200">
              <div className="max-w-xl space-y-2">
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 [text-wrap:balance]">
                  Galeri Foto Publik
                </h1>
                <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
                  Koleksi foto resolusi penuh dengan metadata kamera utuh. Klik foto untuk melihat detail atau mengunduh berkas JPG asli.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('folders')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Buka Folder PIN
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('manage')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  {currentUser ? `Kelola (${currentUser.name})` : 'Kelola Folder Saya'}
                </button>
              </div>
            </div>

            {loadingPublic ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="aspect-[4/3] rounded-2xl bg-zinc-200/70 animate-pulse" />
                ))}
              </div>
            ) : publicPhotos.length === 0 ? (
              <div className="py-16 text-center bg-white border border-zinc-200 rounded-2xl">
                <p className="text-sm text-zinc-600">
                  Belum ada foto publik. Klik Unggah Foto untuk menambahkan foto pertama.
                </p>
              </div>
            ) : (
              <div className="columns-1 sm:columns-2 lg:columns-3 gap-6 space-y-6">
                {publicPhotos.map((photo) => (
                  <article
                    key={photo.id}
                    className="break-inside-avoid bg-white border border-zinc-200 rounded-2xl overflow-hidden group"
                  >
                    <div
                      onClick={() => {
                        setLightboxScope('public');
                        setLightboxPhoto(photo);
                      }}
                      className="relative overflow-hidden bg-zinc-100 cursor-pointer"
                    >
                      <ProtectedImage
                        photoId={photo.id}
                        telegramFileId={photo.telegramFileId}
                        thumbTelegramFileId={photo.thumbTelegramFileId}
                        assetUrl={photo.assetUrl}
                        thumbMode
                        alt={photo.title}
                        className="w-full h-auto object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-end justify-end p-3 opacity-0 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadPhoto(photo);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-950 bg-white/95 hover:bg-white rounded-lg shadow-sm cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Unduh JPG
                        </button>
                      </div>
                    </div>

                    <div className="p-4 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2
                          onClick={() => {
                            setLightboxScope('public');
                            setLightboxPhoto(photo);
                          }}
                          className="text-sm font-semibold text-zinc-900 truncate cursor-pointer hover:underline"
                        >
                          {photo.title}
                        </h2>
                        <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1 truncate">
                          {formatExifLine(photo.exif) ||
                            `${photo.originalFormat} · ${formatBytes(photo.fileSize)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadPhoto(photo)}
                        className="p-2 text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors shrink-0 cursor-pointer"
                        aria-label={`Unduh ${photo.title}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'folders' && (
          <section className="max-w-7xl mx-auto px-6 py-10 space-y-8">
            {activeFolder ? (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200">
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveFolder(null);
                        setFolderPhotos([]);
                        setSelectionMode(false);
                        setSelectedPhotoIds(new Set());
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 mb-2 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Kembali ke Daftar Folder
                    </button>
                    <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-950">
                      {activeFolder.name}
                    </h1>
                    {activeFolder.description && (
                      <p className="text-sm text-zinc-600 max-w-2xl">{activeFolder.description}</p>
                    )}
                    <p className="text-xs font-mono tabular-nums text-zinc-500 pt-1">
                      {activeFolder.isPublic ? 'Folder Publik' : 'Folder Privat (PIN Terverifikasi)'}
                      {' · '}
                      {folderPhotos.length} foto
                      {activeFolder.ownerName ? ` · Oleh ${activeFolder.ownerName}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div
                      role="group"
                      aria-label="Pilihan tampilan folder"
                      className="inline-flex items-center p-1 bg-zinc-100 border border-zinc-200 rounded-lg"
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectFolderViewMode('grid4')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          folderViewMode === 'grid4'
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        }`}
                        title="Tampilan 4×4 Grid"
                      >
                        <Grid2x2 className="w-3.5 h-3.5" />
                        <span>4×4 Grid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectFolderViewMode('full')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          folderViewMode === 'full'
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        }`}
                        title="Tampilan Full Grid"
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                        <span>Full Grid</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectFolderViewMode('list')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          folderViewMode === 'list'
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        }`}
                        title="Tampilan List"
                      >
                        <List className="w-3.5 h-3.5" />
                        <span>List</span>
                      </button>
                    </div>

                    {folderPhotos.length > 0 && (
                      <button
                        type="button"
                        disabled={bulkDownloading}
                        onClick={() => {
                          setSelectionMode((prev) => {
                            if (prev) setSelectedPhotoIds(new Set());
                            return !prev;
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                          selectionMode
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-zinc-800 border-zinc-300 hover:bg-zinc-100'
                        }`}
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        {selectionMode ? 'Selesai Pilih' : 'Pilih Unduh'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopyShareLink(activeFolder)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedFolderId === activeFolder.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedFolderId === activeFolder.id ? 'Tautan Disalin' : 'Salin Tautan'}
                    </button>

                    {!activeFolder.isPublic && !activeFolder.isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setFolderTokens((prev) => {
                            const next = { ...prev };
                            delete next[activeFolder.id];
                            return next;
                          });
                          setActiveFolder(null);
                          setFolderPhotos([]);
                          setSelectionMode(false);
                          setSelectedPhotoIds(new Set());
                          showToast('Folder dikunci kembali.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Kunci Kembali
                      </button>
                    )}

                    {activeFolder.isOwner && (
                      <button
                        type="button"
                        onClick={() => handleUploadCta(activeFolder.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Tambah Foto
                      </button>
                    )}
                  </div>
                </div>

                {/* Multiple Selection Downloader Bar */}
                {selectionMode && folderPhotos.length > 0 && (
                  <div className="sticky top-[6.5rem] md:top-[4.5rem] z-30 flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white/95 backdrop-blur-sm border border-zinc-300 rounded-xl shadow-md">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-semibold text-zinc-900 font-mono tabular-nums">
                        {selectedPhotoIds.size} / {folderPhotos.length} dipilih
                      </span>
                      <button
                        type="button"
                        disabled={bulkDownloading}
                        onClick={() => {
                          if (selectedPhotoIds.size === folderPhotos.length) {
                            setSelectedPhotoIds(new Set());
                          } else {
                            setSelectedPhotoIds(new Set(folderPhotos.map((p) => p.id)));
                          }
                        }}
                        className="text-xs font-medium text-blue-600 hover:text-blue-700 underline cursor-pointer disabled:opacity-50"
                      >
                        {selectedPhotoIds.size === folderPhotos.length ? 'Batal Semua' : 'Pilih Semua'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkDownloading || selectedPhotoIds.size === 0}
                        onClick={() => handleBulkDownloadSelected('direct')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {bulkDownloading && bulkDownloadMode === 'direct' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {bulkDownloading && bulkDownloadMode === 'direct' && bulkProgress
                          ? `Mengunduh ${bulkProgress.current}/${bulkProgress.total}...`
                          : selectedPhotoIds.size > 1
                          ? `Unduh Langsung (${selectedPhotoIds.size})`
                          : selectedPhotoIds.size === 1
                          ? 'Unduh 1 Foto'
                          : 'Unduh Foto'}
                      </button>

                      {selectedPhotoIds.size > 1 && (
                        <button
                          type="button"
                          disabled={bulkDownloading}
                          onClick={() => handleBulkDownloadSelected('zip')}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {bulkDownloading && bulkDownloadMode === 'zip' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          {bulkDownloading && bulkDownloadMode === 'zip' && bulkProgress
                            ? `ZIP ${bulkProgress.current}/${bulkProgress.total}...`
                            : `Unduh ZIP (${selectedPhotoIds.size})`}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={bulkDownloading}
                        onClick={() => {
                          setSelectionMode(false);
                          setSelectedPhotoIds(new Set());
                        }}
                        className="p-2 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
                        aria-label="Tutup mode pilih foto"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {loadingFolderPhotos ? (
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <div key={n} className="aspect-square rounded-lg sm:rounded-xl bg-zinc-200/70 animate-pulse" />
                    ))}
                  </div>
                ) : folderPhotos.length === 0 ? (
                  <div className="py-16 text-center bg-white border border-zinc-200 rounded-2xl">
                    <p className="text-sm text-zinc-600">Folder ini belum memiliki foto.</p>
                  </div>
                ) : folderViewMode === 'full' ? (
                      <div className="columns-1 sm:columns-2 lg:columns-3 gap-6 space-y-6">
                        {folderPhotos.map((photo) => {
                          const authInfo = getEffectiveTokenForPhoto(photo);
                          const isSelected = selectedPhotoIds.has(photo.id);
                          return (
                            <article
                              key={photo.id}
                              className={`break-inside-avoid bg-white border rounded-2xl overflow-hidden group transition-all select-none ${
                                selectionMode && isSelected
                                  ? 'border-zinc-950 ring-2 ring-zinc-950'
                                  : 'border-zinc-200'
                              }`}
                            >
                              <div
                                onPointerDown={(e) => startLongPress(photo.id, e)}
                                onPointerMove={moveLongPress}
                                onPointerUp={cancelLongPress}
                                onPointerCancel={cancelLongPress}
                                onPointerLeave={cancelLongPress}
                                onContextMenu={(e) => e.preventDefault()}
                                onClick={() => handleFolderPhotoClick(photo)}
                                className="bg-zinc-100 overflow-hidden cursor-pointer relative"
                              >
                                <ProtectedImage
                                  photoId={photo.id}
                                  telegramFileId={photo.telegramFileId}
                                  thumbTelegramFileId={photo.thumbTelegramFileId}
                                  assetUrl={photo.assetUrl}
                                  thumbMode
                                  alt={photo.title}
                                  token={authInfo.token}
                                  requiresAuth={false}
                                  className="w-full h-auto object-cover transition-transform duration-300 group-hover:scale-[1.02] pointer-events-none"
                                />
                            {selectionMode ? (
                              <div className="absolute top-2.5 right-2.5">
                                <span
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded-md shadow-xs border ${
                                    isSelected
                                      ? 'bg-zinc-950 border-zinc-950 text-white'
                                      : 'bg-white/90 border-zinc-300 text-zinc-600'
                                  }`}
                                >
                                  {isSelected ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 opacity-60" />
                                  )}
                                </span>
                              </div>
                            ) : (
                              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-end justify-end p-3 opacity-0 group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadPhoto(photo);
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-950 bg-white/95 hover:bg-white rounded-lg shadow-sm cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Unduh JPG
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="p-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h2
                                onClick={() => handleFolderPhotoClick(photo)}
                                className="text-sm font-semibold text-zinc-900 truncate cursor-pointer hover:underline"
                              >
                                {photo.title}
                              </h2>
                              <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1 truncate">
                                {formatExifLine(photo.exif) ||
                                  `${photo.wasRaw ? `RAW ${photo.originalFormat} → JPG` : photo.originalFormat} · ${formatBytes(photo.fileSize)}`}
                              </p>
                            </div>
                            {!selectionMode && (
                              <button
                                type="button"
                                onClick={() => handleDownloadPhoto(photo)}
                                className="p-2 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors shrink-0 cursor-pointer"
                                aria-label={`Unduh ${photo.title}`}
                              >
                                <Download className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : folderViewMode === 'grid4' ? (
                  <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
                    {folderPhotos.map((photo) => {
                      const authInfo = getEffectiveTokenForPhoto(photo);
                      const isSelected = selectedPhotoIds.has(photo.id);
                      return (
                        <article
                          key={photo.id}
                          onPointerDown={(e) => startLongPress(photo.id, e)}
                          onPointerMove={moveLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={() => handleFolderPhotoClick(photo)}
                          className={`aspect-square bg-zinc-100 border rounded-lg sm:rounded-xl overflow-hidden cursor-pointer relative group transition-all select-none ${
                            selectionMode && isSelected
                              ? 'border-zinc-950 ring-2 ring-zinc-950'
                              : 'border-zinc-200'
                          }`}
                        >
                          <ProtectedImage
                            photoId={photo.id}
                            telegramFileId={photo.telegramFileId}
                            thumbTelegramFileId={photo.thumbTelegramFileId}
                            assetUrl={photo.assetUrl}
                            thumbMode
                            alt={photo.title}
                            token={authInfo.token}
                            requiresAuth={false}
                            className={`w-full h-full object-cover transition-transform duration-300 pointer-events-none ${
                              selectionMode && isSelected ? 'scale-95' : 'group-hover:scale-[1.03]'
                            }`}
                          />
                          {selectionMode ? (
                            <div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2">
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 rounded-md shadow-xs border ${
                                  isSelected
                                    ? 'bg-zinc-950 border-zinc-950 text-white'
                                    : 'bg-white/90 border-zinc-300 text-zinc-600'
                                }`}
                              >
                                {isSelected ? (
                                  <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                ) : (
                                  <Square className="w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-60" />
                                )}
                              </span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDownloadPhoto(photo);
                              }}
                              className="hidden sm:inline-flex absolute bottom-2 right-2 p-1.5 text-zinc-950 bg-white/90 hover:bg-white rounded-md shadow-xs opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                              aria-label={`Unduh ${photo.title}`}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200 bg-white border border-zinc-200 rounded-2xl overflow-hidden">
                    {folderPhotos.map((photo) => {
                      const authInfo = getEffectiveTokenForPhoto(photo);
                      const isSelected = selectedPhotoIds.has(photo.id);
                      return (
                        <article
                          key={photo.id}
                          onPointerDown={(e) => startLongPress(photo.id, e)}
                          onPointerMove={moveLongPress}
                          onPointerUp={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onContextMenu={(e) => e.preventDefault()}
                          onClick={selectionMode ? () => handleFolderPhotoClick(photo) : undefined}
                          className={`p-3 sm:p-4 flex items-center justify-between gap-3 sm:gap-4 transition-colors select-none ${
                            selectionMode
                              ? isSelected
                                ? 'bg-zinc-100 cursor-pointer'
                                : 'hover:bg-zinc-50 cursor-pointer'
                              : 'hover:bg-zinc-50/70'
                          }`}
                        >
                          <div
                            onClick={
                              selectionMode
                                ? undefined
                                : () => handleFolderPhotoClick(photo)
                            }
                            className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 cursor-pointer"
                          >
                            {selectionMode && (
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 rounded-md border shrink-0 ${
                                  isSelected
                                    ? 'bg-zinc-950 border-zinc-950 text-white'
                                    : 'bg-white border-zinc-300 text-zinc-400'
                                }`}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5" />}
                              </span>
                            )}
                            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-zinc-100 overflow-hidden shrink-0 border border-zinc-200">
                              <ProtectedImage
                                photoId={photo.id}
                                telegramFileId={photo.telegramFileId}
                                thumbTelegramFileId={photo.thumbTelegramFileId}
                                assetUrl={photo.assetUrl}
                                thumbMode
                                alt={photo.title}
                                token={authInfo.token}
                                requiresAuth={false}
                                className="w-full h-full object-cover pointer-events-none"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h2 className="text-sm font-semibold text-zinc-900 truncate hover:underline">
                                {photo.title}
                              </h2>
                              <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1 truncate">
                                {photo.wasRaw ? `RAW ${photo.originalFormat} → JPG` : photo.originalFormat}
                                {' · '}
                                {formatBytes(photo.fileSize)}
                              </p>
                              {formatExifLine(photo.exif) && (
                                <p className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5 truncate">
                                  {formatExifLine(photo.exif)}
                                </p>
                              )}
                            </div>
                          </div>

                          {!selectionMode && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelLongPress();
                                handleDownloadPhoto(photo);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors shrink-0 cursor-pointer"
                              aria-label={`Unduh ${photo.title}`}
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Unduh</span>
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
                  <div className="max-w-xl space-y-1.5">
                    <h1 className="text-3xl font-semibold tracking-tight text-zinc-950">
                      Folder Foto &amp; Akses PIN
                    </h1>
                    <p className="text-sm text-zinc-600 leading-relaxed">
                      Pilih folder untuk melihat isinya. Folder privat memerlukan kode PIN dan hanya membuka foto di dalam folder tersebut.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('manage')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Kelola Folder Akun Saya
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {folders.map((folder) => {
                    const isUnlocked =
                      folder.isPublic || Boolean(folder.isOwner) || Boolean(folderTokens[folder.id]);
                    const previewToken =
                      (folder.isOwner ? userToken : null) || folderTokens[folder.id] || null;

                    return (
                      <div
                        key={folder.id}
                        className="bg-white border border-zinc-200 rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div
                          onClick={() => openFolderWithToken(folder)}
                          className="aspect-[16/10] bg-zinc-100 relative overflow-hidden cursor-pointer flex items-center justify-center"
                        >
                          {isUnlocked && (folder.coverPhotoId || folder.coverTelegramFileId) ? (
                            <ProtectedImage
                              photoId={folder.coverPhotoId || folder.id}
                              telegramFileId={folder.coverTelegramFileId || folder.coverPhotoId}
                              thumbMode
                              alt={folder.name}
                              token={previewToken}
                              requiresAuth={false}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-zinc-500 p-6 text-center">
                              {folder.isPublic ? (
                                <FolderOpen className="w-8 h-8 mb-2 text-zinc-400" />
                              ) : (
                                <FolderLock className="w-8 h-8 mb-2 text-zinc-700" />
                              )}
                              <span className="text-xs font-medium text-zinc-700">
                                {folder.isPublic
                                  ? 'Folder Publik'
                                  : 'Terkunci PIN · Klik untuk Membuka'}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div>
                            <h2
                              onClick={() => openFolderWithToken(folder)}
                              className="text-base font-semibold text-zinc-900 cursor-pointer hover:underline"
                            >
                              {folder.name}
                            </h2>
                            <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1">
                              {folder.isPublic ? 'Publik' : isUnlocked ? 'Privat (Terbuka)' : 'Privat (PIN)'}
                              {' · '}
                              {folder.photoCount} foto
                            </p>
                            {folder.description && (
                              <p className="text-xs text-zinc-600 mt-2 line-clamp-2 leading-relaxed">
                                {folder.description}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100">
                            <button
                              type="button"
                              onClick={() => openFolderWithToken(folder)}
                              className="px-3.5 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isUnlocked ? 'Buka Galeri' : 'Masukkan PIN'}
                            </button>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCopyShareLink(folder)}
                                className="p-2 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                                aria-label={`Salin tautan ${folder.name}`}
                                title="Salin tautan folder"
                              >
                                {copiedFolderId === folder.id ? (
                                  <Check className="w-4 h-4 text-emerald-600" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>

                              {folder.isOwner && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFolder(folder);
                                      setFolderFormOpen(true);
                                    }}
                                    className="p-2 text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                                    aria-label={`Ubah pengaturan ${folder.name}`}
                                  >
                                    <Settings2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteFolder(folder)}
                                    className="p-2 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    aria-label={`Hapus ${folder.name}`}
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'manage' && (
          <MyFoldersManager
            authReady={authReady}
            user={currentUser}
            userToken={userToken}
            myFolders={myFolders}
            loading={loadingMyFolders}
            copiedFolderId={copiedFolderId}
            onOpenAuthModal={() => {
              setOpenUploadAfterAuth(false);
              setAuthModalOpen(true);
            }}
            onLogout={handleLogout}
            onCreateFolder={() => {
              setEditingFolder(null);
              setFolderFormOpen(true);
            }}
            onEditFolder={(folder) => {
              setEditingFolder(folder);
              setFolderFormOpen(true);
            }}
            onDeleteFolder={handleDeleteFolder}
            onOpenFolder={(folder) => openFolderWithToken(folder)}
            onUploadToFolder={(folder) => handleUploadCta(folder.id)}
            onCopyShareLink={handleCopyShareLink}
          />
        )}

        {activeTab === 'converter' && <RawConverterView />}
      </main>

      {/* Simple Footer */}
      <footer className="border-t border-zinc-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 pt-5 pb-20 sm:pb-16 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
          <span>LensaArsip · Galeri Publik &amp; Folder PIN Per Akun</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab('gallery')}
              className="hover:text-zinc-900 cursor-pointer"
            >
              Galeri
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('folders')}
              className="hover:text-zinc-900 cursor-pointer"
            >
              Folder PIN
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className="hover:text-zinc-900 cursor-pointer"
            >
              Kelola Folder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('converter')}
              className="hover:text-zinc-900 cursor-pointer"
            >
              Konverter RAW
            </button>
          </div>
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 right-4 sm:right-6 z-50 px-4 py-2.5 text-xs font-medium text-white bg-zinc-900 rounded-xl shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {/* Modals */}
      <LightboxModal
        photo={lightboxPhoto}
        photos={activeLightboxList}
        token={activeLightboxAuth.token}
        requiresAuth={activeLightboxAuth.requiresAuth}
        isAdmin={lightboxPhoto ? isOwnedPhoto(lightboxPhoto) : false}
        onClose={() => setLightboxPhoto(null)}
        onSelectPhoto={(p) => setLightboxPhoto(p)}
        onDownload={handleDownloadPhoto}
        onDelete={lightboxPhoto && isOwnedPhoto(lightboxPhoto) ? handleDeletePhoto : undefined}
      />

      <PinGateModal
        folder={pinTargetFolder}
        onClose={() => setPinTargetFolder(null)}
        onUnlocked={(folderId, token) => {
          const target = folders.find((f) => f.id === folderId) || pinTargetFolder;
          setFolderTokens((prev) => ({ ...prev, [folderId]: token }));
          setPinTargetFolder(null);
          if (target) {
            openFolderWithToken(target, token);
          }
        }}
      />

      <AdminAccessModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setOpenUploadAfterAuth(false);
        }}
        onSuccess={(token, user) => {
          setUserToken(token);
          setCurrentUser(user);
          setAuthModalOpen(false);
          fetchAuthStatus(token);
          fetchFolders(user.id);
          fetchMyFolders(user.id);
          if (openUploadAfterAuth) {
            setOpenUploadAfterAuth(false);
            setUploadOpen(true);
          }
        }}
      />

      {userToken && currentUser && (
        <>
          <UploadModal
            isOpen={uploadOpen}
            user={currentUser}
            adminToken={userToken}
            folders={myFolders}
            initialFolderId={uploadInitialFolderId || activeFolder?.id}
            telegramStatus={authStatus.telegram}
            onClose={() => setUploadOpen(false)}
            onFolderCreated={(newFld) => {
              setMyFolders((prev) => [newFld, ...prev]);
              setFolders((prev) => [newFld, ...prev]);
            }}
            onUploadComplete={(targetFolderId) => {
              fetchFolders();
              fetchMyFolders();
              fetchPublicPhotos();
              if (activeFolder && activeFolder.id === targetFolderId) {
                openFolderWithToken(activeFolder);
              }
            }}
          />

          <FolderFormModal
            isOpen={folderFormOpen}
            user={currentUser}
            editingFolder={editingFolder}
            onClose={() => setFolderFormOpen(false)}
            onSaved={(savedFolderId) => {
              if (savedFolderId) {
                setFolderTokens((prev) => {
                  const next = { ...prev };
                  delete next[savedFolderId];
                  return next;
                });
              }
              fetchFolders();
              fetchMyFolders();
              fetchPublicPhotos();
              showToast('Pengaturan folder disimpan.');
            }}
          />
        </>
      )}
    </div>
  );
}
