import { useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  Download,
  Eye,
  EyeOff,
  FolderLock,
  Grid2x2,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Moon,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { getFolderBySlug, listFolderPhotos, verifyFolderPin } from '../services/firestoreGallery';
import {
  hashWorkspaceSecret,
  loadDemoWorkspaceState,
  mapFolderItemToPrdFolder,
  mapPhotoItemToMediaItem,
  type ThemeMode,
} from '../services/workspaceService';
import type { Folder, FolderItem, MediaItem, WorkspaceSettings } from '../types';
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
}

export function PublicShareView({
  slug,
  theme,
  settings,
  onToggleTheme,
  onGoToDashboard,
  onTrackVisit,
  onTrackDownload,
}: PublicShareViewProps) {
  const [loading, setLoading] = useState(true);
  const [folder, setFolder] = useState<Folder | null>(null);
  const [firestoreFolder, setFirestoreFolder] = useState<FolderItem | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [unlocked, setUnlocked] = useState(false);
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

  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);

  const showNotice = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((p) => (p === msg ? null : p)), 3000);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setPinError(null);
    setUnlocked(false);
    setMedia([]);

    (async () => {
      // 1. Check Demo workspace in localStorage first
      const demoState = loadDemoWorkspaceState();
      const demoMatch = demoState.folders.find(
        (f) => f.slug === slug && !f.deletedAt
      );
      if (demoMatch) {
        if (!active) return;
        setFolder(demoMatch);
        setFirestoreFolder(null);
        if (demoMatch.status === 'public') {
          const items = demoState.media.filter(
            (m) => m.folderId === demoMatch.id && !m.deletedAt
          );
          setMedia(items);
          setUnlocked(true);
          onTrackVisit(demoMatch.id);
        }
        setLoading(false);
        return;
      }

      // 2. Fallback to Firestore folder lookup
      try {
        const fbFolder = await getFolderBySlug(slug, null);
        if (!active) return;
        if (fbFolder) {
          setFirestoreFolder(fbFolder);
          const mapped = mapFolderItemToPrdFolder(fbFolder);
          setFolder(mapped);
          if (fbFolder.isPublic) {
            const photos = await listFolderPhotos(fbFolder.id, 'public');
            if (!active) return;
            setMedia(photos.map((p) => mapPhotoItemToMediaItem(p)));
            setUnlocked(true);
            onTrackVisit(fbFolder.id);
          }
        } else {
          setFolder(null);
        }
      } catch {
        if (active) setFolder(null);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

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
        setMedia(photos.map((p) => mapPhotoItemToMediaItem(p)));
        setUnlocked(true);
        onTrackVisit(firestoreFolder.id);
        return;
      }

      const candidateHash = await hashWorkspaceSecret(folder.id, passwordInput.trim());
      if (
        folder.passwordHash &&
        folder.passwordHash !== candidateHash &&
        folder.passwordHash !== passwordInput.trim()
      ) {
        setPinError('Kata sandi salah. Silakan periksa kembali.');
        return;
      }

      const demoState = loadDemoWorkspaceState();
      setMedia(demoState.media.filter((m) => m.folderId === folder.id && !m.deletedAt));
      setUnlocked(true);
      onTrackVisit(folder.id);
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
    if (!folder || !settings.allowOriginalDownload) {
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
      onTrackDownload(folder.id, item.id);
      showNotice(`${item.title} diunduh.`);
    } catch {
      showNotice('Gagal mengunduh file media.');
    }
  };

  const handleBulkDownload = async (mode: 'direct' | 'zip') => {
    if (!folder || !settings.allowOriginalDownload) {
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
              {settings.workspaceName}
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
                <div className="flex items-center gap-2.5">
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
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {media.length > 0 && settings.allowOriginalDownload && (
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
                    <span>Unduh Langsung ({selectedIds.size})</span>
                  </button>
                  {selectedIds.size > 1 && (
                    <button
                      type="button"
                      disabled={bulkDownloading}
                      onClick={() => handleBulkDownload('zip')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh ZIP</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {media.length === 0 ? (
              <div className="py-16 text-center bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl text-xs text-[#6B7280]">
                Folder ini belum memiliki foto.
              </div>
            ) : viewMode === 'list' ? (
              <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
                {media.map((item) => {
                  const selected = selectedIds.has(item.id);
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
                        <img
                          src={item.thumbnailUrl || item.url}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-12 h-12 rounded-lg object-cover shrink-0 bg-[#F3F4F6] dark:bg-[#18181C]"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{item.title}</p>
                          <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                            {item.dimensions} · {item.sizeMb.toFixed(2)} MB
                          </p>
                        </div>
                      </div>
                      {settings.allowOriginalDownload && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownloadOne(item);
                          }}
                          className="p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/10 cursor-pointer"
                          aria-label={`Unduh ${item.title}`}
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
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
                {media.map((item) => {
                  const selected = selectedIds.has(item.id);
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
                        viewMode === 'grid4' ? 'aspect-square rounded-lg sm:rounded-xl' : 'break-inside-avoid rounded-2xl border border-[#E6E8EC] dark:border-[#232329]'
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

                      {settings.autoWatermark && (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/45 text-[9px] text-white/85 pointer-events-none">
                          {settings.workspaceName}
                        </span>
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

      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          onClick={() => setLightboxItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="bg-[#0A0A0B] flex items-center justify-center max-h-[75dvh] overflow-hidden relative">
              <img
                src={lightboxItem.url}
                alt={lightboxItem.title}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[75dvh] object-contain"
              />
              {settings.autoWatermark && (
                <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/55 text-xs text-white/85">
                  {settings.workspaceName}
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
                {settings.allowOriginalDownload && (
                  <button
                    type="button"
                    onClick={() => handleDownloadOne(lightboxItem)}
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
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
