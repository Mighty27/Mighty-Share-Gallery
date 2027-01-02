import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  CalendarClock,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderLock,
  Grid3x3,
  Heart,
  Info,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  MapPin,
  Moon,
  Send,
  ShieldCheck,
  Square,
  Sun,
  X,
} from 'lucide-react';
import {
  getFolderBySlug,
  listFolderPhotos,
  loadCloudWorkspaceSettings,
  loadWorkspaceReadSeal,
  loadWorkspaceSettingsById,
  recordAnalyticsEvent,
  submitProofingSelection,
  verifyFolderPin,
} from '../services/firestoreGallery';
import {
  buildTelegramFileUrl,
  isFolderExpired,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  type ThemeMode,
} from '../services/workspaceService';
import {
  formatExifLine,
  formatExifOverlayLine,
  type ExifSummary,
  type Folder,
  type FolderItem,
  type MediaItem,
  type WorkspaceSettings,
} from '../types';
import {
  ensureDownloadedJpegExif,
  hasCameraExif,
  inspectExifFromBlob,
  mergeExifSummaries,
} from '../utils/clientConverter';
import { buildStoreZipBlob, type ZipEntryInput } from '../utils/zipDownload';
import { ProtectedImage } from './ProtectedImage';
import { StatusBadge } from './StatusBadge';

type PublicViewMode = 'single' | 'grid' | 'compact' | 'masonry' | 'list';

const PUBLIC_VIEW_MODE_STORAGE_KEY = 'ms_public_media_view_mode';
const PUBLIC_INFO_SUPPORTED_MODES = new Set<PublicViewMode>(['single', 'grid', 'masonry']);

function loadStoredPublicViewMode(): PublicViewMode {
  try {
    const raw = localStorage.getItem(PUBLIC_VIEW_MODE_STORAGE_KEY);
    if (
      raw === 'single' ||
      raw === 'grid' ||
      raw === 'compact' ||
      raw === 'masonry' ||
      raw === 'list'
    ) {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'grid';
}

const PUBLIC_VIEW_MODE_OPTIONS: Array<{
  id: PublicViewMode;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'single', label: '1 Foto', icon: Square },
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'compact', label: 'Padat', icon: Grid3x3 },
  { id: 'masonry', label: 'Kolase', icon: Columns3 },
  { id: 'list', label: 'Daftar', icon: List },
];

interface PublicShareViewProps {
  slug: string;
  theme: ThemeMode;
  settings: WorkspaceSettings;
  onToggleTheme: () => void;
  onTrackVisit: (folderId: string) => void;
  onTrackDownload: (folderId: string, mediaId: string) => void;
}

export function PublicShareView({
  slug,
  theme,
  settings,
  onToggleTheme,
  onTrackVisit,
  onTrackDownload,
}: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState<Folder | null>(null);
  const [firestoreFolder, setFirestoreFolder] = useState<FolderItem | null>(null);
  const [workspaceReadSeal, setWorkspaceReadSeal] = useState<string | null>(null);
  const [effectiveSettings, setEffectiveSettings] = useState<WorkspaceSettings>(settings);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [expired, setExpired] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [viewMode, setViewMode] = useState<PublicViewMode>(() => loadStoredPublicViewMode());
  const [showExifInfo, setShowExifInfo] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<MediaItem | null>(null);
  const [showExifDetail, setShowExifDetail] = useState(true);

  const isExifOverlayVisible = showExifInfo && PUBLIC_INFO_SUPPORTED_MODES.has(viewMode);

  const handleToggleExifInfo = () => {
    setShowExifInfo((prev) => {
      const next = !prev;
      if (next && !PUBLIC_INFO_SUPPORTED_MODES.has(viewMode)) {
        setViewMode('grid');
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(PUBLIC_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);
  const [inspectedExif, setInspectedExif] = useState<ExifSummary | null>(null);
  const [inspectingExif, setInspectingExif] = useState(false);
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
  const exifCacheRef = useRef<Map<string, ExifSummary>>(new Map());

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

  // Load folder directly from Firestore
  useEffect(() => {
    let active = true;
    setLoading(true);
    setPinError(null);
    setUnlocked(false);
    setExpired(false);
    setWorkspaceReadSeal(null);
    setMedia([]);
    setFavoriteIds(new Set());
    setShowFavoritesOnly(false);
    trackedVisitFolderRef.current = null;

    (async () => {
      try {
        const fbFolder = await getFolderBySlug(slug, null);
        if (!active) return;
        if (fbFolder && !fbFolder.deletedAt) {
          setFirestoreFolder(fbFolder);
          const mapped = mapFolderItemToPrdFolder(fbFolder);
          setFolder(mapped);

          let resolvedSeal: string | null = null;
          const sealWsId = fbFolder.sourceWorkspaceId || fbFolder.workspaceId || null;
          if (sealWsId) {
            resolvedSeal = await loadWorkspaceReadSeal(sealWsId).catch(() => null);
            if (!active) return;
            setWorkspaceReadSeal(resolvedSeal);
          }
          if (fbFolder.workspaceId) {

            loadWorkspaceSettingsById(fbFolder.workspaceId)
              .then((wsSettings) => {
                if (active && wsSettings) {
                  setEffectiveSettings((prev) => ({ ...prev, ...wsSettings }));
                } else if (active && fbFolder.ownerId) {
                  return loadCloudWorkspaceSettings(fbFolder.ownerId).then((cloudSettings) => {
                    if (active && cloudSettings) {
                      setEffectiveSettings((prev) => ({ ...prev, ...cloudSettings }));
                    }
                  });
                }
                return undefined;
              })
              .catch(() => {});
          } else if (fbFolder.ownerId) {
            // Load owner's cloud settings best-effort (falls back gracefully if denied by rules)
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
                .map((p) => mapPhotoItemToMediaItem(p, 0, null, resolvedSeal))
            );
            setUnlocked(true);
            recordVisitOnce(fbFolder.id, true);
          }
          setLoading(false);
          return;
        }
      } catch {
        // Firestore unavailable or folder inaccessible
      }

      if (!active) return;
      setFirestoreFolder(null);
      setFolder(null);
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

  // Live EXIF inspection for lightbox image when stored metadata is missing/incomplete
  useEffect(() => {
    if (!lightboxItem) {
      setInspectedExif(null);
      setInspectingExif(false);
      return;
    }

    const cached = exifCacheRef.current.get(lightboxItem.id);
    if (cached) {
      setInspectedExif(cached);
      setInspectingExif(false);
      return;
    }

    if (hasCameraExif(lightboxItem.exif) && lightboxItem.exif?.model) {
      setInspectedExif(null);
      setInspectingExif(false);
      return;
    }

    const sourceUrl = lightboxItem.telegramFileId
      ? buildTelegramFileUrl(
          lightboxItem.telegramFileId,
          lightboxItem.readSeal ?? workspaceReadSeal
        )
      : lightboxItem.url;
    if (!sourceUrl) {
      setInspectedExif(null);
      setInspectingExif(false);
      return;
    }

    let cancelled = false;
    setInspectingExif(true);
    setInspectedExif(null);

    fetch(sourceUrl)
      .then((res) => (res.ok ? res.blob() : null))
      .then(async (blob) => {
        if (!blob || cancelled) return;
        const parsed = await inspectExifFromBlob(blob);
        if (!cancelled) {
          exifCacheRef.current.set(lightboxItem.id, parsed);
          setInspectedExif(parsed);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setInspectingExif(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lightboxItem]);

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
      if (!firestoreFolder) {
        setPinError('Folder tidak tersedia.');
        return;
      }
      const key = await verifyFolderPin(firestoreFolder.id, passwordInput.trim());
      if (!key) {
        setPinError('Kata sandi salah. Silakan periksa kembali.');
        return;
      }
      const fallbackSealWsId =
        firestoreFolder.sourceWorkspaceId || firestoreFolder.workspaceId || null;
      const seal =
        workspaceReadSeal ||
        (fallbackSealWsId
          ? await loadWorkspaceReadSeal(fallbackSealWsId).catch(() => null)
          : null);
      if (seal && !workspaceReadSeal) {
        setWorkspaceReadSeal(seal);
      }
      const photos = await listFolderPhotos(firestoreFolder.id, key);
      setMedia(
        photos
          .filter((p) => !p.deletedAt)
          .map((p) => mapPhotoItemToMediaItem(p, 0, null, seal))
      );
      setUnlocked(true);
      recordVisitOnce(firestoreFolder.id, true);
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
        url: buildTelegramFileUrl(
          item.telegramFileId,
          item.readSeal ?? workspaceReadSeal,
          { download: true, name: safeName }
        ),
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
      const rawBlob = await resp.blob();
      const cachedExif = exifCacheRef.current.get(item.id);
      const effectiveExif = mergeExifSummaries(item.exif, cachedExif);
      const blob = await ensureDownloadedJpegExif(rawBlob, {
        ...item,
        exif: effectiveExif,
      });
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
      showNotice(`${item.title} diunduh dengan metadata EXIF.`);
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
          const rawBlob = await resp.blob();
          const cachedExif = exifCacheRef.current.get(item.id);
          const effectiveExif = mergeExifSummaries(item.exif, cachedExif);
          const finalBlob = await ensureDownloadedJpegExif(rawBlob, {
            ...item,
            exif: effectiveExif,
          });
          entries.push({
            filename: fileName,
            data: new Uint8Array(await finalBlob.arrayBuffer()),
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
        showNotice(`${entries.length} foto + metadata EXIF dikemas ke ZIP.`);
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
      if (!firestoreFolder) {
        throw new Error('Folder cloud tidak ditemukan.');
      }
      await submitProofingSelection({
        folderId: firestoreFolder.id,
        clientName: cleanName,
        note: cleanNote,
        photoIds,
        photoTitles,
      });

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
      <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/90 dark:bg-[#121215]/90 backdrop-blur-md border-b border-[#E6E8EC] dark:border-[#232329]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#4F46E5]/10 dark:bg-[#6366F1]/15 border border-[#4F46E5]/20 dark:border-[#6366F1]/25 flex items-center justify-center text-[#4F46E5] dark:text-[#818CF8] shrink-0">
              <Camera className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs sm:text-sm font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] truncate">
              {effectiveSettings.workspaceName}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer"
            aria-label="Ganti tema tampilan"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col">
        {loading ? (
          <div className="flex-1 min-h-[calc(100dvh-8.5rem)] flex flex-col items-center justify-center gap-3 text-xs text-[#6B7280] dark:text-[#71717A]">
            <Loader2 className="w-6 h-6 animate-spin text-[#4F46E5]" />
            <span>Memuat galeri berbagi...</span>
          </div>
        ) : !folder ? (
          <div className="flex-1 min-h-[calc(100dvh-8.5rem)] flex items-center justify-center py-4">
            <div className="w-full max-w-[420px] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-7 sm:p-8 text-center space-y-3 shadow-[0_20px_50px_-15px_rgba(17,24,39,0.08)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)]">
              <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-zinc-100 dark:bg-zinc-900 border border-[#E6E8EC] dark:border-[#232329] text-[#6B7280] dark:text-[#A1A1AA]">
                <FolderLock className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight">Tautan Folder Tidak Ditemukan</h1>
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#6B7280] dark:text-[#71717A]">
                Folder mungkin telah dipindahkan ke Sampah atau tautan berbagi sudah tidak tersedia. Hubungi pengirim tautan untuk URL terbaru.
              </p>
            </div>
          </div>
        ) : expired ? (
          <div className="flex-1 min-h-[calc(100dvh-8.5rem)] flex items-center justify-center py-4">
            <div className="w-full max-w-[420px] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-7 sm:p-8 text-center space-y-3 shadow-[0_20px_50px_-15px_rgba(17,24,39,0.08)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)]">
              <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400">
                <CalendarClock className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight">Tautan Sudah Kedaluwarsa</h1>
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#6B7280] dark:text-[#71717A]">
                Masa aktif tautan untuk folder{' '}
                <span className="font-medium text-[#111827] dark:text-[#F4F4F5]">{folder.name}</span>{' '}
                telah berakhir. Hubungi pemilik galeri untuk memperpanjang akses.
              </p>
            </div>
          </div>
        ) : folder.status === 'private' && !unlocked ? (
          <div className="flex-1 min-h-[calc(100dvh-8.5rem)] flex items-center justify-center py-4">
            <div className="w-full max-w-[420px] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-7 sm:p-8 text-center space-y-3 shadow-[0_20px_50px_-15px_rgba(17,24,39,0.08)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)]">
              <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-zinc-100 dark:bg-zinc-900 border border-[#E6E8EC] dark:border-[#232329] text-[#6B7280] dark:text-[#A1A1AA]">
                <Lock className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight">Folder Bersifat Privat</h1>
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#6B7280] dark:text-[#71717A]">
                Pemilik belum membuka akses publik untuk folder{' '}
                <span className="font-medium text-[#111827] dark:text-[#F4F4F5]">{folder.name}</span>.
              </p>
            </div>
          </div>
        ) : !unlocked ? (
          <div className="flex-1 min-h-[calc(100dvh-8.5rem)] flex items-center justify-center py-4 sm:py-8 relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              <div className="w-[340px] h-[340px] sm:w-[460px] sm:h-[460px] rounded-full bg-[#4F46E5]/[0.06] dark:bg-[#4F46E5]/[0.11] blur-3xl" />
            </div>

            <div className="relative w-full max-w-[420px] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-[0_20px_50px_-15px_rgba(17,24,39,0.08)] dark:shadow-[0_24px_60px_-15px_rgba(0,0,0,0.65)] overflow-hidden">
              <div className="px-6 pt-7 pb-6 sm:px-8 sm:pt-8 border-b border-[#E6E8EC] dark:border-[#232329] text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-amber-500/10 dark:bg-amber-400/10 border border-amber-500/20 text-amber-600 dark:text-amber-400">
                  <Lock className="w-5 h-5" />
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium tracking-wider uppercase text-[#6B7280] dark:text-[#71717A]">
                    {(folder.ownerName || effectiveSettings.workspaceName)} · Galeri Terproteksi
                  </p>
                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
                    {folder.name}
                  </h1>
                  {folder.description && (
                    <p className="text-xs sm:text-[13px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed line-clamp-2 pt-0.5">
                      {folder.description}
                    </p>
                  )}
                </div>

                {((typeof folder.firestorePhotoCount === 'number' && folder.firestorePhotoCount > 0) ||
                  folder.expiresAt) && (
                  <div className="pt-0.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                    {typeof folder.firestorePhotoCount === 'number' &&
                      folder.firestorePhotoCount > 0 && (
                        <span>{folder.firestorePhotoCount} foto</span>
                      )}
                    {typeof folder.firestorePhotoCount === 'number' &&
                      folder.firestorePhotoCount > 0 &&
                      folder.expiresAt && <span>·</span>}
                    {folder.expiresAt && (
                      <span>
                        Berlaku s.d.{' '}
                        {new Date(folder.expiresAt).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <form onSubmit={handleUnlock} className="px-6 py-6 sm:px-8 sm:py-7 space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="folder-pin-input"
                      className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                    >
                      Kata Sandi Folder (Angka)
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                      {passwordInput.length > 0 ? `${passwordInput.length} digit` : 'Hanya 0–9'}
                    </span>
                  </div>

                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="folder-pin-input"
                      type={showPassword ? 'tel' : 'password'}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      autoFocus
                      maxLength={16}
                      value={passwordInput}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 16);
                        setPasswordInput(digitsOnly);
                        if (pinError) setPinError(null);
                      }}
                      placeholder="Masukkan PIN angka..."
                      aria-invalid={Boolean(pinError)}
                      className={`w-full h-12 pl-10 pr-12 font-mono tabular-nums rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border text-[#111827] dark:text-[#F4F4F5] placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-[#6B7280]/80 dark:placeholder:text-[#71717A]/80 focus:outline-none focus:ring-2 transition-colors ${
                        passwordInput.length > 0 ? 'text-base tracking-[0.22em]' : 'text-sm'
                      } ${
                        pinError
                          ? 'border-rose-500/70 focus:border-rose-500 focus:ring-rose-500/15'
                          : 'border-[#E6E8EC] dark:border-[#232329] focus:border-[#4F46E5] dark:focus:border-[#6366F1] focus:ring-[#4F46E5]/15'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer"
                      aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {pinError && (
                  <p
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/60 text-xs text-[#BE123C] dark:text-[#FDA4AF]"
                  >
                    {pinError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={verifying || passwordInput.length === 0}
                  className="w-full h-12 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-medium transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Memverifikasi...</span>
                    </>
                  ) : (
                    <span>Buka Galeri Folder</span>
                  )}
                </button>

                <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-[#6B7280] dark:text-[#71717A] text-center">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Masukkan kode angka dari fotografer untuk melihat foto</span>
                </div>
              </form>
            </div>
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
                <div
                  role="group"
                  aria-label="Pilih tipe tampilan grid"
                  className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F4F6] dark:bg-[#18181C] border border-[#E6E8EC] dark:border-[#232329]"
                >
                  {PUBLIC_VIEW_MODE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = viewMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setViewMode(opt.id)}
                        aria-pressed={active}
                        title={`Tampilan ${opt.label}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] shadow-xs'
                            : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="hidden sm:inline">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleToggleExifInfo}
                  aria-pressed={showExifInfo}
                  title={
                    showExifInfo
                      ? 'Nonaktifkan info EXIF foto'
                      : 'Tampilkan info EXIF foto (1 Foto, Grid 2–4, Kolase 2–4)'
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap cursor-pointer transition-colors ${
                    showExifInfo
                      ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-xs'
                      : 'bg-white dark:bg-[#121215] border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:border-[#4F46E5]/50'
                  }`}
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>Info</span>
                </button>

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
            ) : viewMode === 'single' ? (
              /* Mode 0: Single Photo Large Showcase (1 photo per row, natural aspect ratio) */
              <div className="grid grid-cols-1 gap-4 sm:gap-5 max-w-3xl mx-auto">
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
                      className={`bg-white dark:bg-[#121215] border rounded-xl overflow-hidden group transition-colors select-none ${
                        selected && selectionMode
                          ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                          : 'border-[#E6E8EC] dark:border-[#232329]'
                      }`}
                    >
                      <div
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
                        className="w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block"
                      >
                        {item.telegramFileId || item.thumbTelegramFileId ? (
                          <ProtectedImage
                            photoId={item.id}
                            telegramFileId={item.telegramFileId}
                            thumbTelegramFileId={item.thumbTelegramFileId}
                            readSeal={item.readSeal ?? workspaceReadSeal}
                            assetUrl={
                              item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                                ? item.thumbnailUrl
                                : undefined
                            }
                            thumbMode
                            alt={item.title}
                            className="w-full h-auto block object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.01]"
                          />
                        ) : (
                          <img
                            src={item.thumbnailUrl || item.url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-auto block object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.01]"
                          />
                        )}

                        {effectiveSettings.autoWatermark && (
                          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/45 text-[10px] text-white/85 pointer-events-none">
                            {effectiveSettings.workspaceName}
                          </span>
                        )}

                        {isExifOverlayVisible && (
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-12 px-3.5 pb-3 sm:px-5 sm:pb-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent text-left">
                            <p className="text-[11px] sm:text-xs font-mono tabular-nums text-white/90 leading-snug line-clamp-2">
                              {formatExifOverlayLine(item)}
                            </p>
                            <p className="text-sm sm:text-base font-semibold text-white truncate mt-1">
                              {item.title}
                            </p>
                          </div>
                        )}

                        {allowProofing && !selectionMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(item.id);
                            }}
                            aria-label={fav ? `Hapus favorit ${item.title}` : `Favorit ${item.title}`}
                            className="absolute top-2.5 right-2.5 p-2 rounded-full bg-black/45 backdrop-blur-xs text-white hover:bg-black/65 cursor-pointer"
                          >
                            <Heart className={`w-4 h-4 ${fav ? 'fill-rose-500 text-rose-500' : ''}`} />
                          </button>
                        )}

                        {selectionMode && (
                          <span
                            className={`absolute top-2.5 right-2.5 w-6 h-6 rounded flex items-center justify-center text-white ${
                              selected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                            }`}
                          >
                            {selected && <Check className="w-4 h-4" />}
                          </span>
                        )}
                      </div>

                      <div className="p-3 sm:p-4 space-y-2">
                        {!isExifOverlayVisible ? (
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => (selectionMode ? undefined : setLightboxItem(item))}
                              className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                            >
                              {item.title}
                            </button>
                            <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                              {item.dimensions} · {item.sizeMb.toFixed(1)} MB
                            </p>
                          </div>
                        ) : (
                          <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                            {item.dimensions} · {item.sizeMb.toFixed(1)} MB
                          </p>
                        )}

                        {!selectionMode && effectiveSettings.allowOriginalDownload && (
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                            <button
                              type="button"
                              onClick={() => void handleDownloadOne(item)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Unduh</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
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
                              readSeal={item.readSeal ?? workspaceReadSeal}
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
                          <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                            {item.dimensions} · {item.sizeMb.toFixed(2)} MB
                            {formatExifLine(item.exif) ? ` · ${formatExifLine(item.exif)}` : ''}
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
            ) : viewMode === 'compact' ? (
              /* Mode 2: Compact Contact Sheet Mosaic (4-col mobile, up to 6-col desktop) */
              <div className="grid grid-cols-4 sm:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2.5">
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
                      className={`group relative aspect-square rounded-lg sm:rounded-xl overflow-hidden bg-[#F3F4F6] dark:bg-[#18181C] border cursor-pointer select-none transition-all ${
                        selected && selectionMode
                          ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/50'
                          : 'border-[#E6E8EC] dark:border-[#232329]'
                      }`}
                    >
                      {item.telegramFileId || item.thumbTelegramFileId ? (
                        <ProtectedImage
                          photoId={item.id}
                          telegramFileId={item.telegramFileId}
                          thumbTelegramFileId={item.thumbTelegramFileId}
                          readSeal={item.readSeal ?? workspaceReadSeal}
                          assetUrl={
                            item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                              ? item.thumbnailUrl
                              : undefined
                          }
                          thumbMode
                          alt={item.title}
                          className="w-full h-full object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                      ) : (
                        <img
                          src={item.thumbnailUrl || item.url}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.04]"
                        />
                      )}

                      {effectiveSettings.autoWatermark && (
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/45 text-[9px] text-white/85 pointer-events-none">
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
                          className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-black/45 backdrop-blur-xs text-white hover:bg-black/65 cursor-pointer"
                        >
                          <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      )}

                      {selectionMode && (
                        <span
                          className={`absolute top-1.5 right-1.5 w-5 h-5 rounded flex items-center justify-center text-white ${
                            selected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : viewMode === 'masonry' ? (
              /* Mode 3: Natural Aspect Ratio Masonry Showcase (matches MediaGalleryView) */
              <div className="columns-2 sm:columns-3 xl:columns-4 gap-2.5 sm:gap-4">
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
                      className={`break-inside-avoid mb-2.5 sm:mb-4 bg-white dark:bg-[#121215] border rounded-xl overflow-hidden group transition-colors select-none ${
                        selected && selectionMode
                          ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                          : 'border-[#E6E8EC] dark:border-[#232329]'
                      }`}
                    >
                      <div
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
                        className="w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block"
                      >
                        {item.telegramFileId || item.thumbTelegramFileId ? (
                          <ProtectedImage
                            photoId={item.id}
                            telegramFileId={item.telegramFileId}
                            thumbTelegramFileId={item.thumbTelegramFileId}
                            readSeal={item.readSeal ?? workspaceReadSeal}
                            assetUrl={
                              item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                                ? item.thumbnailUrl
                                : undefined
                            }
                            thumbMode
                            alt={item.title}
                            className="w-full h-auto block object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <img
                            src={item.thumbnailUrl || item.url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-auto block object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                        )}

                        {effectiveSettings.autoWatermark && (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/45 text-[9px] text-white/85 pointer-events-none">
                            {effectiveSettings.workspaceName}
                          </span>
                        )}

                        {isExifOverlayVisible && (
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-10 px-2.5 pb-2.5 sm:px-3.5 sm:pb-3 bg-gradient-to-t from-black/90 via-black/55 to-transparent text-left">
                            <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-white/90 leading-snug line-clamp-2">
                              {formatExifOverlayLine(item)}
                            </p>
                            <p className="text-xs sm:text-sm font-semibold text-white truncate mt-1">
                              {item.title}
                            </p>
                          </div>
                        )}

                        {allowProofing && !selectionMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(item.id);
                            }}
                            aria-label={fav ? `Hapus favorit ${item.title}` : `Favorit ${item.title}`}
                            className="absolute top-2 right-2 p-1.5 rounded-full bg-black/45 backdrop-blur-xs text-white hover:bg-black/65 cursor-pointer"
                          >
                            <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-rose-500 text-rose-500' : ''}`} />
                          </button>
                        )}

                        {selectionMode && (
                          <span
                            className={`absolute top-2 right-2 w-5 h-5 rounded flex items-center justify-center text-white ${
                              selected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5" />}
                          </span>
                        )}
                      </div>

                      <div className="p-2.5 sm:p-3 space-y-1.5">
                        {!isExifOverlayVisible && (
                          <button
                            type="button"
                            onClick={() => (selectionMode ? undefined : setLightboxItem(item))}
                            className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                          >
                            {item.title}
                          </button>
                        )}
                        <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                          {item.dimensions} · {item.sizeMb.toFixed(1)} MB
                        </p>

                        {!selectionMode && effectiveSettings.allowOriginalDownload && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E6E8EC] dark:border-[#232329]">
                            <button
                              type="button"
                              onClick={() => void handleDownloadOne(item)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>Unduh</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              /* Mode 1 (Default): Clean Balanced Grid 2–4 (2-col mobile, 3-col tablet, 4-col desktop) */
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-4">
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
                      className={`bg-white dark:bg-[#121215] border rounded-xl overflow-hidden flex flex-col justify-between group transition-colors select-none ${
                        selected && selectionMode
                          ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                          : 'border-[#E6E8EC] dark:border-[#232329]'
                      }`}
                    >
                      <div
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
                        className="aspect-[4/3] w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block"
                      >
                        {item.telegramFileId || item.thumbTelegramFileId ? (
                          <ProtectedImage
                            photoId={item.id}
                            telegramFileId={item.telegramFileId}
                            thumbTelegramFileId={item.thumbTelegramFileId}
                            readSeal={item.readSeal ?? workspaceReadSeal}
                            assetUrl={
                              item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
                                ? item.thumbnailUrl
                                : undefined
                            }
                            thumbMode
                            alt={item.title}
                            className="w-full h-full object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <img
                            src={item.thumbnailUrl || item.url}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover pointer-events-none transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        )}

                        {effectiveSettings.autoWatermark && (
                          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/45 text-[9px] text-white/85 pointer-events-none">
                            {effectiveSettings.workspaceName}
                          </span>
                        )}

                        {isExifOverlayVisible && (
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-10 px-2.5 pb-2.5 sm:px-3.5 sm:pb-3 bg-gradient-to-t from-black/90 via-black/55 to-transparent text-left">
                            <p className="text-[10px] sm:text-[11px] font-mono tabular-nums text-white/90 leading-snug line-clamp-2">
                              {formatExifOverlayLine(item)}
                            </p>
                            <p className="text-xs sm:text-sm font-semibold text-white truncate mt-1">
                              {item.title}
                            </p>
                          </div>
                        )}

                        {allowProofing && !selectionMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(item.id);
                            }}
                            aria-label={fav ? `Hapus favorit ${item.title}` : `Favorit ${item.title}`}
                            className="absolute top-2 right-2 p-1.5 rounded-full bg-black/45 backdrop-blur-xs text-white hover:bg-black/65 cursor-pointer"
                          >
                            <Heart className={`w-3.5 h-3.5 ${fav ? 'fill-rose-500 text-rose-500' : ''}`} />
                          </button>
                        )}

                        {selectionMode && (
                          <span
                            className={`absolute top-2 right-2 w-5 h-5 rounded flex items-center justify-center text-white ${
                              selected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                            }`}
                          >
                            {selected && <Check className="w-3.5 h-3.5" />}
                          </span>
                        )}
                      </div>

                      <div className="p-2.5 sm:p-3.5 space-y-2">
                        {!isExifOverlayVisible ? (
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => (selectionMode ? undefined : setLightboxItem(item))}
                              className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                            >
                              {item.title}
                            </button>
                            <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                              {item.dimensions} · {item.sizeMb.toFixed(1)} MB
                            </p>
                          </div>
                        ) : (
                          <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                            {item.dimensions} · {item.sizeMb.toFixed(1)} MB
                          </p>
                        )}

                        {!selectionMode && effectiveSettings.allowOriginalDownload && (
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                            <button
                              type="button"
                              onClick={() => void handleDownloadOne(item)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Unduh</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Public Lightbox with Prev/Next, Keyboard Nav, Proofing & EXIF Metadata */}
      {lightboxItem && (() => {
        const effectiveExif = mergeExifSummaries(lightboxItem.exif, inspectedExif);
        const exifLine = formatExifLine(effectiveExif);
        const cameraText = [effectiveExif.make, effectiveExif.model].filter(Boolean).join(' · ');
        const hasGps =
          typeof effectiveExif.gpsLatitude === 'number' &&
          typeof effectiveExif.gpsLongitude === 'number';
        const exifItems: { label: string; value: string }[] = [
          cameraText ? { label: 'Kamera', value: cameraText } : null,
          effectiveExif.lens ? { label: 'Lensa', value: effectiveExif.lens } : null,
          effectiveExif.focalLength ? { label: 'Fokal', value: effectiveExif.focalLength } : null,
          effectiveExif.aperture ? { label: 'Bukaan', value: effectiveExif.aperture } : null,
          effectiveExif.shutterSpeed ? { label: 'Shutter', value: effectiveExif.shutterSpeed } : null,
          typeof effectiveExif.iso === 'number'
            ? { label: 'ISO', value: `ISO ${effectiveExif.iso}` }
            : null,
          effectiveExif.dateTimeOriginal
            ? { label: 'Tanggal', value: effectiveExif.dateTimeOriginal }
            : null,
          effectiveExif.colorSpace
            ? { label: 'Warna', value: effectiveExif.colorSpace }
            : null,
          effectiveExif.artist ? { label: 'Fotografer', value: effectiveExif.artist } : null,
        ].filter((v): v is { label: string; value: string } => Boolean(v));

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={`Pratinjau ${lightboxItem.title}`}
            onClick={() => setLightboxItem(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-4xl w-full max-h-[94dvh] flex flex-col bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="bg-[#0A0A0B] flex items-center justify-center max-h-[66dvh] min-h-[240px] overflow-hidden relative shrink-0">
                {lightboxItem.telegramFileId || lightboxItem.thumbTelegramFileId ? (
                  <ProtectedImage
                    photoId={lightboxItem.id}
                    telegramFileId={lightboxItem.telegramFileId}
                    thumbTelegramFileId={lightboxItem.thumbTelegramFileId}
                    readSeal={lightboxItem.readSeal ?? workspaceReadSeal}
                    assetUrl={lightboxItem.url.startsWith('/api/') ? undefined : lightboxItem.url}
                    alt={lightboxItem.title}
                    className="max-w-full max-h-[66dvh] object-contain"
                  />
                ) : (
                  <img
                    src={lightboxItem.url}
                    alt={lightboxItem.title}
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-[66dvh] object-contain"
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

              <div className="overflow-y-auto">
                <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{lightboxItem.title}</p>
                    <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] mt-0.5">
                      {lightboxItem.originalFilename ? `${lightboxItem.originalFilename} · ` : ''}
                      {lightboxItem.dimensions} · {lightboxItem.sizeMb.toFixed(2)} MB
                    </p>
                    {exifLine && (
                      <p className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#4F46E5] dark:text-[#818CF8] mt-1">
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{exifLine}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowExifDetail((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:bg-[#F8F9FA] dark:hover:bg-white/5 cursor-pointer"
                      aria-expanded={showExifDetail}
                    >
                      <Camera className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#6366F1]" />
                      <span className="hidden sm:inline">EXIF</span>
                      {showExifDetail ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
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
                        onClick={() => void handleDownloadOne({ ...lightboxItem, exif: effectiveExif })}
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

                {showExifDetail && (
                  <div className="px-4 pb-4 pt-2.5 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B]">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-semibold text-[#111827] dark:text-[#F4F4F5] inline-flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#6366F1]" />
                        <span>Metadata EXIF Foto</span>
                      </span>
                      {inspectingExif && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[#6B7280] dark:text-[#71717A]">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Memindai berkas...</span>
                        </span>
                      )}
                    </div>

                    {exifItems.length > 0 || hasGps ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {exifItems.map((entry) => (
                          <div
                            key={entry.label}
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
                          >
                            <p className="text-[10px] text-[#6B7280] dark:text-[#71717A]">
                              {entry.label}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                              {entry.value}
                            </p>
                          </div>
                        ))}
                        {hasGps && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]">
                            <p className="text-[10px] text-[#6B7280] dark:text-[#71717A] inline-flex items-center gap-1">
                              <MapPin className="w-2.5 h-2.5" />
                              <span>Koordinat GPS</span>
                            </p>
                            <p className="text-[11px] font-mono tabular-nums font-medium text-[#4F46E5] dark:text-[#818CF8] truncate">
                              {effectiveExif.gpsLatitude?.toFixed(5)}, {effectiveExif.gpsLongitude?.toFixed(5)}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                        {inspectingExif
                          ? 'Memeriksa metadata EXIF tertanam pada berkas foto...'
                          : 'Tag EXIF kamera (Make/Model/ISO) tidak tersedia pada berkas asli.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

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
