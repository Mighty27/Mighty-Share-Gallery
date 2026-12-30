import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderLock,
  Grid2x2,
  Heart,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Moon,
  Send,
  Square,
  Sun,
  X,
} from 'lucide-react';
import {
  getFolderBySlug,
  listFolderPhotos,
  loadCloudWorkspaceSettings,
  recordAnalyticsEvent,
  submitProofingSelection,
  verifyFolderPin,
} from '../services/firestoreGallery';
import {
  hashWorkspaceSecret,
  isFolderExpired,
  loadDemoWorkspaceState,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  type ThemeMode,
} from '../services/workspaceService';
import type {
  Folder,
  FolderItem,
  MediaItem,
  ProofingSelection,
  WorkspaceSettings,
} from '../types';
import { buildStoreZipBlob, type ZipEntryInput } from '../utils/zipDownload';
import { ProtectedImage } from './ProtectedImage';
import { StatusBadge } from './StatusBadge';

type PublicViewMode = 'grid4' | 'full' | 'list';

interface PublicShareViewProps {
  slug: string;
  theme: ThemeMode;
  settings: WorkspaceSettings;
  onToggleTheme: () => void;
  onGoToDashboard: () => void;
  onTrackVisit: (folderId: string) => void;
  onTrackDownload: (folderId: string, mediaId: string) => void;
  onDemoProofingSubmit?: (selection: ProofingSelection) => void;
}

export function PublicShareView({
  slug,
  theme,
  settings,
  onToggleTheme,
  onGoToDashboard,
  onTrackVisit,
  onTrackDownload,
  onDemoProofingSubmit,
}: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState<Folder | null>(null);
  const [firestoreFolder, setFirestoreFolder] = useState<FolderItem | null>(null);
  const [effectiveSettings, setEffectiveSettings] = useState<WorkspaceSettings>(settings);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [expired, setExpired] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [viewMode, setViewMode] = useState<PublicViewMode>('grid4');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<MediaItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Client Proofing (Favorites)
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [proofingModalOpen, setProofingModalOpen] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [submittingProof, setSubmittingProof] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const trackedVisitFolderRef = useRef<string | null>(null);

  const showNotice = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((p) => (p === msg ? null : p));
    }, 3200);
  };

  useEffect(() => {
    setEffectiveSettings(settings);
  }, [settings]);

  const recordVisitOnce = (folderId: string, isCloud: boolean) => {
    if (trackedVisitFolderRef.current === folderId) return;
    trackedVisitFolderRef.current = folderId;
    if (isCloud) {
      void recordAnalyticsEvent({ folderId, type: 'visit', count: 1 });
    }
    onTrackVisit(folderId);
  };

  // Load folder: Firestore FIRST so local demo slugs never hijack cloud links
  useEffect(() => {
    let active = true;
    setLoading(true);
    setPinError(null);
    setUnlocked(false);
    setExpired(false);
    setMedia([]);
    setFavoriteIds(new Set());
    setShowFavoritesOnly(false);
    trackedVisitFolderRef.current = null;

    (async () => {
      // 1. Try Firestore cloud lookup first
      let foundCloud = false;
      try {
        const fbFolder = await getFolderBySlug(slug, null);
        if (!active) return;
        if (fbFolder) {
          foundCloud = true;
          // Respect soft delete (Trash) across devices
          if (fbFolder.deletedAt) {
            setFolder(null);
            setFirestoreFolder(null);
            setLoading(false);
            return;
          }

          setFirestoreFolder(fbFolder);
          const mapped = mapFolderItemToPrdFolder(fbFolder);
          setFolder(mapped);

          // Load owner's cloud settings best-effort (falls back gracefully if denied by rules)
          if (fbFolder.ownerId) {
            loadCloudWorkspaceSettings(fbFolder.ownerId)
              .then((cloudSettings) => {
                if (active && cloudSettings) {
                  setEffectiveSettings((prev) => ({ ...prev, ...cloudSettings }));
                }
              })
              .catch(() => {});
          }

          if (isFolderExpired(fbFolder.expiresAt)) {
            setExpired(true);
            setLoading(false);
            return;
          }

          if (mapped.status === 'public') {
            const photos = await listFolderPhotos(fbFolder.id, 'public');
            if (!active) return;
            setMedia(
              photos
                .filter((p) => !p.deletedAt)
                .map((p) => mapPhotoItemToMediaItem(p))
            );
            setUnlocked(true);
            recordVisitOnce(fbFolder.id, true);
          }
          setLoading(false);
          return;
        }
      } catch {
        // Offline or Firestore unavailable — fall through to Demo workspace lookup
      }

      if (foundCloud || !active) return;

      // 2. Fallback to local Demo workspace
      const demoState = loadDemoWorkspaceState();
      const demoMatch = demoState.folders.find(
        (f) => f.slug === slug && !f.deletedAt
      );
      if (demoMatch) {
        setFolder(demoMatch);
        setFirestoreFolder(null);
        if (isFolderExpired(demoMatch.expiresAt)) {
          setExpired(true);
          setLoading(false);
          return;
        }
        if (demoMatch.status === 'public') {
          const items = demoState.media.filter(
            (m) => m.folderId === demoMatch.id && !m.deletedAt
          );
          setMedia(items);
          setUnlocked(true);
          recordVisitOnce(demoMatch.id, false);
        }
      } else {
        setFolder(null);
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const displayedMedia = useMemo(
    () => (showFavoritesOnly ? media.filter((m) => favoriteIds.has(m.id)) : media),
    [media, showFavoritesOnly, favoriteIds]
  );

  // Lightbox keyboard navigation (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxItem(null);
      if (e.key === 'ArrowRight') {
        const idx = displayedMedia.findIndex((m) => m.id === lightboxItem.id);
        if (idx >= 0 && idx < displayedMedia.length - 1) setLightboxItem(displayedMedia[idx + 1]);
      }
      if (e.key === 'ArrowLeft') {
        const idx = displayedMedia.findIndex((m) => m.id === lightboxItem.id);
        if (idx > 0) setLightboxItem(displayedMedia[idx - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxItem, displayedMedia]);

  useEffect(() => {
    if (!proofingModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingProof) setProofingModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proofingModalOpen, submittingProof]);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!folder || !passwordInput.trim()) {
      setPinError('Masukkan kata sandi folder terlebih dahulu.');
      return;
    }
    setVerifying(true);
    setPinError(null);

    try {
      if (firestoreFolder) {
        const key = await verifyFolderPin(firestoreFolder.id, passwordInput.trim());
        if (!key) {
          setPinError('Kata sandi salah. Silakan periksa kembali.');
          return;
        }
        const photos = await listFolderPhotos(firestoreFolder.id, key);
        setMedia(
          photos
            .filter((p) => !p.deletedAt)
            .map((p) => mapPhotoItemToMediaItem(p))
        );
        setUnlocked(true);
        recordVisitOnce(firestoreFolder.id, true);
        return;
      }

      // Demo mode strict hash verification (reject empty passwordHash or raw bypass except explicit seeded demo hash)
      if (!folder.passwordHash) {
        setPinError('Folder demo ini belum memiliki kata sandi yang valid.');
        return;
      }
      const candidateHash = await hashWorkspaceSecret(folder.id, passwordInput.trim());
      const isSeededDemo = folder.id.startsWith('fld_demo_') && folder.passwordHash === passwordInput.trim();
      if (folder.passwordHash !== candidateHash && !isSeededDemo) {
        setPinError('Kata sandi salah. Silakan periksa kembali.');
        return;
      }

      const demoState = loadDemoWorkspaceState();
      setMedia(demoState.media.filter((m) => m.folderId === folder.id && !m.deletedAt));
      setUnlocked(true);
      recordVisitOnce(folder.id, false);
    } catch {
      setPinError('Gagal memverifikasi kata sandi.');
    } finally {
      setVerifying(false);
    }
  };

  const resolveDownloadUrl = (item: MediaItem): { url: string; fileName: string } => {
    const base = (item.originalFilename || item.title || 'foto').replace(/\.[^.]+$/, '');
    const safeName = `${base.replace(/[^a-zA-Z0-9._-]/g, '_') || 'foto'}.jpg`;
    if (item.telegramFileId) {
      return {
        url: `/api/telegram/file/${encodeURIComponent(item.telegramFileId)}?download=1&name=${encodeURIComponent(safeName)}`,
        fileName: safeName,
      };
    }
    return { url: item.url, fileName: safeName };
  };

  const handleDownloadOne = async (item: MediaItem) => {
    if (!folder || !effectiveSettings.allowOriginalDownload) {
      showNotice('Pemilik workspace membatasi unduhan resolusi asli.');
      return;
    }
    const { url, fileName } = resolveDownloadUrl(item);
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('failed');
      const blob = await resp.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1200);

      if (firestoreFolder) {
        void recordAnalyticsEvent({
          folderId: firestoreFolder.id,
          type: 'download',
          photoId: item.id,
          count: 1,
        });
      }
      onTrackDownload(folder.id, item.id);
      showNotice(`${item.title} diunduh.`);
    } catch {
      showNotice('Gagal mengunduh file media.');
    }
  };

  const handleBulkDownload = async (mode: 'direct' | 'zip') => {
    if (!folder || !effectiveSettings.allowOriginalDownload) {
      showNotice('Unduhan resolusi asli dinonaktifkan oleh pemilik.');
      return;
    }
    const list = media.filter((m) => selectedIds.has(m.id));
    if (list.length === 0 || bulkDownloading) return;

    setBulkDownloading(true);
    try {
      if (mode === 'direct' || list.length === 1) {
        for (let i = 0; i < list.length; i++) {
          await handleDownloadOne(list[i]);
          if (i < list.length - 1) {
            await new Promise((r) => window.setTimeout(r, 250));
          }
        }
        setSelectionMode(false);
        setSelectedIds(new Set());
        return;
      }

      const entries: ZipEntryInput[] = [];
      for (const item of list) {
        const { url, fileName } = resolveDownloadUrl(item);
        const resp = await fetch(url);
        if (resp.ok) {
          entries.push({
            filename: fileName,
            data: new Uint8Array(await resp.arrayBuffer()),
          });
          onTrackDownload(folder.id, item.id);
        }
      }
      if (entries.length > 0) {
        if (firestoreFolder) {
          void recordAnalyticsEvent({
            folderId: firestoreFolder.id,
            type: 'download',
            count: entries.length,
          });
        }
        const zipBlob = buildStoreZipBlob(entries);
        const dlUrl = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = `${folder.slug}-${entries.length}-foto.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1200);
        showNotice(`${entries.length} foto dikemas ke ZIP.`);
      }
      setSelectionMode(false);
      setSelectedIds(new Set());
    } finally {
      setBulkDownloading(false);
    }
  };

  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmitProofing = async (e: FormEvent) => {
    e.preventDefault();
    if (!folder || favoriteIds.size === 0) return;
    const picked = media.filter((m) => favoriteIds.has(m.id));
    const photoIds = picked.map((m) => m.id);
    const photoTitles = picked.map((m) => m.originalFilename || m.title);
    const cleanName = clientName.trim() || 'Klien';
    const cleanNote = clientNote.trim();

    setSubmittingProof(true);
    try {
      if (firestoreFolder) {
        await submitProofingSelection({
          folderId: firestoreFolder.id,
          clientName: cleanName,
          note: cleanNote,
          photoIds,
          photoTitles,
        });
      } else {
        onDemoProofingSubmit?.({
          id: `prf_${Date.now()}`,
          folderId: folder.id,
          clientName: cleanName,
          note: cleanNote,
          photoIds,
          photoTitles,
          createdAt: new Date().toISOString(),
        });
      }

      try {
        await navigator.clipboard.writeText(photoTitles.join('\n'));
      } catch {
        // ignore clipboard permission errors
      }
      setProofingModalOpen(false);
      setClientName('');
      setClientNote('');
      showNotice(`${picked.length} foto favorit dikirim ke fotografer & disalin.`);
    } catch {
      showNotice('Gagal mengirim seleksi favorit.');
    } finally {
      setSubmittingProof(false);
    }
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const startLongPress = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelLongPress();
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      suppressClickIdRef.current = id;
      setSelectionMode(true);
      setSelectedIds((prev) => new Set(prev).add(id));
      window.setTimeout(() => {
        if (suppressClickIdRef.current === id) suppressClickIdRef.current = null;
      }, 500);
    }, 450);
  };

  const moveLongPress = (e: ReactPointerEvent<HTMLElement>) => {
    const start = longPressStartRef.current;
    if (!start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancelLongPress();
  };

  const lightboxIdx = lightboxItem
    ? displayedMedia.findIndex((m) => m.id === lightboxItem.id)
    : -1;
  const prevLightboxItem = lightboxIdx > 0 ? displayedMedia[lightboxIdx - 1] : null;
  const nextLightboxItem =
    lightboxIdx >= 0 && lightboxIdx < displayedMedia.length - 1
      ? displayedMedia[lightboxIdx + 1]
      : null;

  const allowProofing = effectiveSettings.allowClientProofing ?? true;

  return (
    <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] flex flex-col">
      <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#121215]/90 backdrop-blur-sm border-b border-[#E6E8EC] dark:border-[#232329]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onGoToDashboard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-85 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Workspace</span>
            </button>
            <span className="text-xs font-medium text-[#6B7280] dark:text-[#71717A] truncate hidden sm:inline">
              {effectiveSettings.workspaceName}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg border border-[#E6E8EC] dark:border-[#232329] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] cursor-pointer"
            aria-label="Ganti tema tampilan"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-xs text-[#6B7280]">
            <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
            <span>Memuat galeri berbagi...</span>
          </div>
        ) : !folder ? (
          <div className="max-w-md mx-auto bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-8 text-center space-y-3">
            <FolderLock className="w-8 h-8 mx-auto text-[#6B7280]" />
            <h1 className="text-base font-semibold">Tautan Folder Tidak Ditemukan</h1>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
              Folder mungkin telah dipindahkan ke Sampah atau URL berbagi tidak valid.
            </p>
            <button
              type="button"
              onClick={onGoToDashboard}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] cursor-pointer"
            >
              Masuk ke Workspace
            </button>
          </div>
        ) : expired ? (
          <div className="max-w-md mx-auto bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-8 text-center space-y-3">
            <CalendarClock className="w-8 h-8 mx-auto text-amber-500" />
            <h1 className="text-base font-semibold">Tautan Sudah Kedaluwarsa</h1>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
              Masa aktif tautan untuk folder <span className="font-medium">{folder.name}</span> telah berakhir. Hubungi pemilik galeri untuk memperpanjang akses.
            </p>
          </div>
        ) : folder.status === 'private' && !unlocked ? (
          <div className="max-w-md mx-auto bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-8 text-center space-y-3">
            <Lock className="w-8 h-8 mx-auto text-[#6B7280]" />
            <h1 className="text-base font-semibold">Folder Bersifat Privat</h1>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
              Pemilik belum membuka akses publik untuk folder <span className="font-medium">{folder.name}</span>.
            </p>
          </div>
        ) : !unlocked ? (
          <div className="max-w-md mx-auto bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-semibold">{folder.name}</h1>
                <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                  Folder dilindungi kata sandi
                </p>
              </div>
            </div>

            <form onSubmit={handleUnlock} className="space-y-4">
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Masukkan kata sandi folder..."
                  className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] focus:outline-none focus:border-[#4F46E5]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#6B7280] cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {pinError && (
                <p className="text-xs text-[#BE123C] dark:text-[#FDA4AF]">{pinError}</p>
              )}

              <button
                type="submit"
                disabled={verifying}
                className="w-full py-2.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {verifying ? 'Memverifikasi...' : 'Buka Galeri Folder'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#E6E8EC] dark:border-[#232329]">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight">{folder.name}</h1>
                  <StatusBadge status={folder.status} />
                </div>
                {folder.description && (
                  <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] max-w-2xl">
                    {folder.description}
                  </p>
                )}
                <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                  {media.length} foto tersedia
                  {favoriteIds.size > 0 ? ` · ${favoriteIds.size} favorit` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-1 rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]">
                  {(
                    [
                      ['grid4', '4×4 Grid', Grid2x2],
                      ['full', 'Full Grid', LayoutGrid],
                      ['list', 'List', List],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setViewMode(id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        viewMode === id
                          ? 'bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827]'
                          : 'text-[#6B7280] dark:text-[#71717A]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{label}</span>
                    </button>
                  ))}
                </div>

                {allowProofing && favoriteIds.size > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowFavoritesOnly((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        showFavoritesOnly
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white dark:bg-[#121215] border-[#E6E8EC] dark:border-[#232329]'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${showFavoritesOnly ? 'fill-white' : 'text-rose-500'}`} />
                      <span>{favoriteIds.size}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setProofingModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Kirim Pilihan</span>
                    </button>
                  </>
                )}

                {media.length > 0 && effectiveSettings.allowOriginalDownload && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectionMode((v) => {
                        if (v) setSelectedIds(new Set());
                        return !v;
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                      selectionMode
                        ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                        : 'bg-white dark:bg-[#121215] border-[#E6E8EC] dark:border-[#232329]'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{selectionMode ? 'Selesai Pilih' : 'Pilih Unduh'}</span>
                  </button>
                )}
              </div>
            </div>

            {selectionMode && (
              <div className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] shadow-lg">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-mono tabular-nums font-semibold">
                    {selectedIds.size} / {media.length} dipilih
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.size === media.length
                          ? new Set()
                          : new Set(media.map((m) => m.id))
                      )
                    }
                    className="text-[#4F46E5] dark:text-[#6366F1] underline cursor-pointer"
                  >
                    {selectedIds.size === media.length ? 'Batal Semua' : 'Pilih Semua'}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkDownloading || selectedIds.size === 0}
                    onClick={() => handleBulkDownload('direct')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh ({selectedIds.size})</span>
                  </button>
                  {selectedIds.size > 1 && (
                    <button
                      type="button"
                      disabled={bulkDownloading}
                      onClick={() => handleBulkDownload('zip')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ZIP</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {displayedMedia.length === 0 ? (
              <div className="py-16 text-center bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl text-xs text-[#6B7280]">
                {showFavoritesOnly
                  ? 'Belum ada foto yang ditandai favorit.'
                  : 'Folder ini belum memiliki foto.'}
              </div>
            ) : viewMode === 'list' ? (
              <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
                {displayedMedia.map((item) => {
                  const selected = selectedIds.has(item.id);
                  const fav = favoriteIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (selectionMode) {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          });
                        } else {
                          setLightboxItem(item);
                        }
                      }}
                      className="p-3.5 flex items-center justify-between gap-4 hover:bg-[#F8F9FA] dark:hover:bg-white/[0.02] cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {selectionMode &&
                          (selected ? (
                            <Check className="w-4 h-4 text-[#4F46E5] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-[#6B7280] shrink-0" />
                          ))}
                        <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-[#F3F4F6] dark:bg-[#18181C]">
                          {item.telegramFileId || item.thumbTelegramFileId ? (
                            <ProtectedImage
                              photoId={item.id}
                              telegramFileId={item.telegramFileId}
                              thumbTelegramFileId={item.thumbTelegramFileId}
                              assetUrl={
                                item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                                  ? item.thumbnailUrl
                                  : undefined
                              }
                              thumbMode
                              alt={item.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <img
                              src={item.thumbnailUrl || item.url}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{item.title}</p>
                          <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                            {item.dimensions} · {item.sizeMb.toFixed(2)} MB
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {allowProofing && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(item.id);
                            }}
                            className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/10 cursor-pointer"
                            aria-label={fav ? `Hapus favorit ${item.title}` : `Favorit ${item.title}`}
                          >
                            <Heart className={`w-4 h-4 ${fav ? 'fill-rose-500 text-rose-500' : 'text-[#6B7280]'}`} />
                          </button>
                        )}
                        {effectiveSettings.allowOriginalDownload && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDownloadOne(item);
                            }}
                            className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/10 cursor-pointer"
                            aria-label={`Unduh ${item.title}`}
                          >
                            <Download className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className={
                  viewMode === 'grid4'
                    ? 'grid grid-cols-4 gap-1.5 sm:gap-3'
                    : 'columns-1 sm:columns-2 lg:columns-3 gap-5 space-y-5'
                }
              >
                {displayedMedia.map((item) => {
                  const selected = selectedIds.has(item.id);
                  const fav = favoriteIds.has(item.id);
                  return (
                    <article
                      key={item.id}
                      onPointerDown={(e) => startLongPress(item.id, e)}
                      onPointerMove={moveLongPress}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={() => {
                        if (suppressClickIdRef.current === item.id) {
                          suppressClickIdRef.current = null;
                          return;
                        }
                        if (selectionMode) {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.id)) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          });
                        } else {
                          setLightboxItem(item);
                        }
                      }}
                      className={`relative overflow-hidden bg-[#F3F4F6] dark:bg-[#18181C] cursor-pointer select-none ${
                        viewMode === 'grid4'
                          ? 'aspect-square rounded-lg sm:rounded-xl'
                          : 'break-inside-avoid rounded-2xl border border-[#E6E8EC] dark:border-[#232329]'
                      } ${selected && selectionMode ? 'ring-2 ring-[#4F46E5]' : ''}`}
                    >
                      {item.telegramFileId || item.thumbTelegramFileId ? (
                        <ProtectedImage
                          photoId={item.id}
                          telegramFileId={item.telegramFileId}
                          thumbTelegramFileId={item.thumbTelegramFileId}
                          assetUrl={
                            item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                              ? item.thumbnailUrl
                              : undefined
                          }
                          thumbMode
                          alt={item.title}
                          className={
                            viewMode === 'grid4'
                              ? 'w-full h-full object-cover pointer-events-none'
                              : 'w-full h-auto object-cover pointer-events-none'
                          }
                        />
                      ) : (
                        <img
                          src={item.thumbnailUrl || item.url}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className={
                            viewMode === 'grid4'
                              ? 'w-full h-full object-cover pointer-events-none'
                              : 'w-full h-auto object-cover pointer-events-none'
                          }
                        />
                      )}

                      {effectiveSettings.autoWatermark && (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/45 text-[9px] text-white/85 pointer-events-none">
                          {effectiveSettings.workspaceName}
                        </span>
                      )}

                      {allowProofing && !selectionMode && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(item.id);
                          }}
                          aria-label={fav ? `Hapus favorit ${item.title}` : `Favorit ${item.title}`}
                          className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 p-1.5 rounded-full bg-black/45 backdrop-blur-xs text-white hover:bg-black/65 cursor-pointer"
                        >
                          <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      )}

                      {selectionMode && (
                        <span
                          className={`absolute top-2 right-2 w-5 h-5 rounded flex items-center justify-center text-white ${
                            selected ? 'bg-[#4F46E5]' : 'bg-black/40 border border-white/60'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Public Lightbox with Prev/Next, Keyboard Nav, Proofing & ProtectedImage */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${lightboxItem.title}`}
          onClick={() => setLightboxItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="bg-[#0A0A0B] flex items-center justify-center max-h-[75dvh] min-h-[260px] overflow-hidden relative">
              {lightboxItem.telegramFileId || lightboxItem.thumbTelegramFileId ? (
                <ProtectedImage
                  photoId={lightboxItem.id}
                  telegramFileId={lightboxItem.telegramFileId}
                  thumbTelegramFileId={lightboxItem.thumbTelegramFileId}
                  assetUrl={lightboxItem.url.startsWith('/api/') ? undefined : lightboxItem.url}
                  alt={lightboxItem.title}
                  className="max-w-full max-h-[75dvh] object-contain"
                />
              ) : (
                <img
                  src={lightboxItem.url}
                  alt={lightboxItem.title}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[75dvh] object-contain"
                />
              )}

              {prevLightboxItem && (
                <button
                  type="button"
                  onClick={() => setLightboxItem(prevLightboxItem)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  aria-label="Foto sebelumnya"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {nextLightboxItem && (
                <button
                  type="button"
                  onClick={() => setLightboxItem(nextLightboxItem)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  aria-label="Foto berikutnya"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}

              {effectiveSettings.autoWatermark && (
                <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/55 text-xs text-white/85 pointer-events-none">
                  {effectiveSettings.workspaceName}
                </span>
              )}
            </div>
            <div className="p-4 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{lightboxItem.title}</p>
                <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                  {lightboxItem.dimensions} · {lightboxItem.sizeMb.toFixed(2)} MB
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {allowProofing && (
                  <button
                    type="button"
                    onClick={() => toggleFavorite(lightboxItem.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                      favoriteIds.has(lightboxItem.id)
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'border-[#E6E8EC] dark:border-[#232329]'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${favoriteIds.has(lightboxItem.id) ? 'fill-white' : ''}`} />
                    <span className="hidden sm:inline">
                      {favoriteIds.has(lightboxItem.id) ? 'Difavoritkan' : 'Favorit'}
                    </span>
                  </button>
                )}
                {effectiveSettings.allowOriginalDownload && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadOne(lightboxItem)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  className="p-2 rounded-lg border border-[#E6E8EC] dark:border-[#232329] cursor-pointer"
                  aria-label="Tutup pratinjau"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Client Proofing Submit Modal */}
      {proofingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Kirim Pilihan Favorit"
          onClick={() => !submittingProof && setProofingModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitProofing}
            className="w-full max-w-md bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
              <h2 className="text-sm font-semibold inline-flex items-center gap-2">
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500" />
                <span>Kirim {favoriteIds.size} Foto Pilihan</span>
              </h2>
              <button
                type="button"
                disabled={submittingProof}
                onClick={() => setProofingModalOpen(false)}
                className="p-1.5 rounded-lg text-[#6B7280] cursor-pointer"
                aria-label="Tutup modal pilihan"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="proofing-client-name"
                  className="block text-xs font-medium mb-1.5"
                >
                  Nama Anda
                </label>
                <input
                  id="proofing-client-name"
                  type="text"
                  required
                  maxLength={80}
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Mis. Raka & Tari"
                  className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] focus:outline-none focus:border-[#4F46E5]"
                />
              </div>
              <div>
                <label
                  htmlFor="proofing-client-note"
                  className="block text-xs font-medium mb-1.5"
                >
                  Catatan untuk Fotografer (Opsional)
                </label>
                <textarea
                  id="proofing-client-note"
                  rows={2}
                  maxLength={400}
                  value={clientNote}
                  onChange={(e) => setClientNote(e.target.value)}
                  placeholder="Mis. Untuk dicetak ukuran 16R atau diedit tone hangat..."
                  className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] resize-none focus:outline-none focus:border-[#4F46E5]"
                />
              </div>
              <div className="p-3 rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[11px] font-mono text-[#6B7280] dark:text-[#A1A1AA] max-h-24 overflow-y-auto">
                {media
                  .filter((m) => favoriteIds.has(m.id))
                  .map((m) => m.originalFilename || m.title)
                  .join(', ')}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const names = media
                      .filter((m) => favoriteIds.has(m.id))
                      .map((m) => m.originalFilename || m.title)
                      .join('\n');
                    void navigator.clipboard.writeText(names);
                    showNotice('Daftar nama file favorit disalin.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin Saja</span>
                </button>
                <button
                  type="submit"
                  disabled={submittingProof}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{submittingProof ? 'Mengirim...' : 'Kirim ke Fotografer'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
