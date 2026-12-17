import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Lock,
  Settings2,
  Trash2,
  Upload,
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
import { ProtectedImage } from './components/ProtectedImage';
import { LightboxModal } from './components/LightboxModal';
import { PinGateModal } from './components/PinGateModal';
import { UploadModal } from './components/UploadModal';
import { RawConverterView } from './components/RawConverterView';
import { AdminAccessModal } from './components/AdminAccessModal';
import { FolderFormModal } from './components/FolderFormModal';
import { MyFoldersManager } from './components/MyFoldersManager';

type NavTab = 'gallery' | 'folders' | 'manage' | 'converter';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('gallery');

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
    async (tokenOverride?: string | null) => {
      try {
        const headers: HeadersInit = {};
        const tok = tokenOverride ?? userToken;
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const resp = await fetch('/api/folders', { headers });
        if (resp.ok) {
          const data = (await resp.json()) as { folders: FolderItem[] };
          setFolders(data.folders || []);
          return data.folders || [];
        }
      } catch {
        // ignore
      }
      return [];
    },
    [userToken]
  );

  const fetchMyFolders = useCallback(
    async (tokenOverride?: string | null) => {
      const tok = tokenOverride ?? userToken;
      if (!tok) {
        setMyFolders([]);
        return;
      }
      setLoadingMyFolders(true);
      try {
        const resp = await fetch('/api/my/folders', {
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (resp.ok) {
          const data = (await resp.json()) as { folders: FolderItem[] };
          setMyFolders(data.folders || []);
        }
      } finally {
        setLoadingMyFolders(false);
      }
    },
    [userToken]
  );

  const fetchPublicPhotos = useCallback(async () => {
    setLoadingPublic(true);
    try {
      const resp = await fetch('/api/photos/public');
      if (resp.ok) {
        const data = (await resp.json()) as { photos: PhotoItem[] };
        setPublicPhotos(data.photos || []);
      }
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  const openFolderWithToken = useCallback(
    async (folder: FolderItem, explicitToken?: string) => {
      const ownerTok = folder.isOwner ? userToken : null;
      const tokenToUse = ownerTok || explicitToken || folderTokens[folder.id] || null;
      if (!folder.isPublic && !tokenToUse) {
        setPinTargetFolder(folder);
        return;
      }

      setActiveFolder(folder);
      setActiveTab('folders');
      setLoadingFolderPhotos(true);
      try {
        const headers: HeadersInit = {};
        if (tokenToUse) headers.Authorization = `Bearer ${tokenToUse}`;
        const resp = await fetch(`/api/folders/${encodeURIComponent(folder.id)}/photos`, {
          headers,
        });
        if (resp.status === 403 || resp.status === 401) {
          setActiveFolder(null);
          setPinTargetFolder(folder);
          return;
        }
        if (resp.ok) {
          const data = (await resp.json()) as {
            folder?: FolderItem;
            photos: PhotoItem[];
          };
          if (data.folder) {
            setActiveFolder((prev) => (prev ? { ...prev, ...data.folder } : folder));
          }
          setFolderPhotos(data.photos || []);
        }
      } finally {
        setLoadingFolderPhotos(false);
      }
    },
    [userToken, folderTokens]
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
          fetchFolders(token);
          fetchMyFolders(token);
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
    fetchFolders().then(async (loadedFolders) => {
      const params = new URLSearchParams(window.location.search);
      const slug = params.get('folder');
      if (slug) {
        const match = loadedFolders.find((f) => f.slug === slug);
        if (match) {
          setActiveTab('folders');
          if (match.isPublic) openFolderWithToken(match);
          else setPinTargetFolder(match);
        } else {
          try {
            const resp = await fetch(`/api/folders/by-slug/${encodeURIComponent(slug)}`);
            if (resp.ok) {
              const data = (await resp.json()) as { folder: FolderItem };
              setActiveTab('folders');
              if (data.folder.isPublic) openFolderWithToken(data.folder);
              else setPinTargetFolder(data.folder);
            }
          } catch {
            // ignore
          }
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

  const handleDownloadPhoto = async (photo: PhotoItem) => {
    const { token, requiresAuth } = getEffectiveTokenForPhoto(photo);
    const headers: HeadersInit = {};
    if (requiresAuth && token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const resp = await fetch(`/api/photos/${encodeURIComponent(photo.id)}/download`, {
      headers,
    });

    if (!resp.ok) {
      showToast('Gagal mengunduh foto. Pastikan akses folder masih aktif.');
      return;
    }

    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = photo.originalFilename.replace(/\.[^.]+$/, '') || photo.title || 'foto';
    a.download = `${base}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDeletePhoto = async (photo: PhotoItem) => {
    if (!userToken) return;
    const resp = await fetch(`/api/photos/${encodeURIComponent(photo.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    if (resp.ok) {
      setLightboxPhoto(null);
      setPublicPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      setFolderPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      fetchFolders();
      fetchMyFolders();
      showToast('Foto berhasil dihapus.');
    } else {
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      showToast(data.error || 'Tidak memiliki izin menghapus foto ini.');
    }
  };

  const handleDeleteFolder = async (folder: FolderItem) => {
    if (!userToken) return;
    const resp = await fetch(`/api/folders/${encodeURIComponent(folder.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    if (resp.ok) {
      if (activeFolder?.id === folder.id) {
        setActiveFolder(null);
        setFolderPhotos([]);
      }
      fetchFolders();
      fetchMyFolders();
      fetchPublicPhotos();
      showToast(`Folder "${folder.name}" dihapus.`);
    } else {
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      showToast(data.error || 'Gagal menghapus folder.');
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
                      {activeFolder.ownerEmail ? ` · Oleh ${activeFolder.ownerEmail}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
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

                {loadingFolderPhotos ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="aspect-[4/3] rounded-2xl bg-zinc-200/70 animate-pulse" />
                    ))}
                  </div>
                ) : folderPhotos.length === 0 ? (
                  <div className="py-16 text-center bg-white border border-zinc-200 rounded-2xl">
                    <p className="text-sm text-zinc-600">Folder ini belum memiliki foto.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {folderPhotos.map((photo) => {
                      const authInfo = getEffectiveTokenForPhoto(photo);
                      return (
                        <article
                          key={photo.id}
                          className="bg-white border border-zinc-200 rounded-2xl overflow-hidden group"
                        >
                          <div
                            onClick={() => {
                              setLightboxScope('folder');
                              setLightboxPhoto(photo);
                            }}
                            className="aspect-[4/3] bg-zinc-100 overflow-hidden cursor-pointer relative"
                          >
                            <ProtectedImage
                              photoId={photo.id}
                              alt={photo.title}
                              token={authInfo.token}
                              requiresAuth={authInfo.requiresAuth}
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          </div>

                          <div className="p-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h2
                                onClick={() => {
                                  setLightboxScope('folder');
                                  setLightboxPhoto(photo);
                                }}
                                className="text-sm font-semibold text-zinc-900 truncate cursor-pointer hover:underline"
                              >
                                {photo.title}
                              </h2>
                              <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1 truncate">
                                {photo.wasRaw ? `RAW ${photo.originalFormat} → JPG` : photo.originalFormat}
                                {' · '}
                                {formatBytes(photo.fileSize)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDownloadPhoto(photo)}
                              className="p-2 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors shrink-0 cursor-pointer"
                              aria-label={`Unduh ${photo.title}`}
                            >
                              <Download className="w-4 h-4" />
                            </button>
                          </div>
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
                          {isUnlocked && folder.coverPhotoId ? (
                            <ProtectedImage
                              photoId={folder.coverPhotoId}
                              alt={folder.name}
                              token={previewToken}
                              requiresAuth={!folder.isPublic}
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
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-500">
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
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 text-xs font-medium text-white bg-zinc-900 rounded-xl shadow-lg"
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
          fetchFolders(token);
          fetchMyFolders(token);
          if (openUploadAfterAuth) {
            setOpenUploadAfterAuth(false);
            setUploadOpen(true);
          }
        }}
      />

      {userToken && (
        <>
          <UploadModal
            isOpen={uploadOpen}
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
            adminToken={userToken}
            editingFolder={editingFolder}
            onClose={() => setFolderFormOpen(false)}
            onSaved={() => {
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
