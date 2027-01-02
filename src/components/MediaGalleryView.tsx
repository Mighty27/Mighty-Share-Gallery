import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Columns3,
  Download,
  FolderInput,
  Grid3x3,
  Images,
  Info,
  LayoutGrid,
  List,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatExifLine, formatExifOverlayLine, type Folder, type MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

type MediaSortMode = 'newest' | 'oldest' | 'name' | 'largest' | 'downloads';
type MediaViewMode = 'single' | 'grid' | 'compact' | 'masonry' | 'list';
type MediaFormatFilter = 'all' | 'raw' | 'standard';

const VIEW_MODE_STORAGE_KEY = 'ms_media_view_mode';
const INFO_SUPPORTED_MODES = new Set<MediaViewMode>(['single', 'grid', 'masonry']);

function loadStoredViewMode(): MediaViewMode {
  try {
    const raw = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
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

interface MediaGalleryViewProps {
  activeFolders: Folder[];
  activeMedia: MediaItem[];
  selectedFolderFilter: string;
  hideFolderFilter?: boolean;
  readOnly?: boolean;
  onChangeFolderFilter: (folderId: string) => void;
  onOpenUpload: (folderId?: string) => void;
  onOpenLightbox: (media: MediaItem) => void;
  onDownloadMedia: (media: MediaItem) => Promise<void> | void;
  onMoveMediaToTrash: (media: MediaItem) => Promise<void> | void;
  onBulkMoveToTrash: (items: MediaItem[]) => Promise<void> | void;
  onBulkMoveToFolder: (items: MediaItem[], targetFolderId: string) => Promise<void> | void;
}

const VIEW_MODE_OPTIONS: Array<{
  id: MediaViewMode;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'single', label: '1 Foto', icon: Square },
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'compact', label: 'Padat', icon: Grid3x3 },
  { id: 'masonry', label: 'Kolase', icon: Columns3 },
  { id: 'list', label: 'Daftar', icon: List },
];

export function MediaGalleryView({
  activeFolders,
  activeMedia,
  selectedFolderFilter,
  hideFolderFilter = false,
  readOnly = false,
  onChangeFolderFilter,
  onOpenUpload,
  onOpenLightbox,
  onDownloadMedia,
  onMoveMediaToTrash,
  onBulkMoveToTrash,
  onBulkMoveToFolder,
}: MediaGalleryViewProps) {
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<MediaSortMode>('newest');
  const [formatFilter, setFormatFilter] = useState<MediaFormatFilter>('all');
  const [viewMode, setViewMode] = useState<MediaViewMode>(() => loadStoredViewMode());
  const [showExifInfo, setShowExifInfo] = useState(false);
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTargetFolderId, setBulkTargetFolderId] = useState<string>('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkTrash, setConfirmBulkTrash] = useState(false);

  const isExifOverlayVisible = showExifInfo && INFO_SUPPORTED_MODES.has(viewMode);

  const handleToggleExifInfo = () => {
    setShowExifInfo((prev) => {
      const next = !prev;
      if (next && !INFO_SUPPORTED_MODES.has(viewMode)) {
        setViewMode('grid');
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of activeFolders) map.set(f.id, f.name);
    return map;
  }, [activeFolders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeMedia.filter((m) => {
      if (selectedFolderFilter !== 'all' && m.folderId !== selectedFolderFilter) {
        return false;
      }
      if (formatFilter === 'raw' && !m.wasRaw) {
        return false;
      }
      if (formatFilter === 'standard' && m.wasRaw) {
        return false;
      }
      if (!q) return true;
      const folderLabel = folderNameMap.get(m.folderId)?.toLowerCase() || '';
      const tagHit = (m.tags || []).some((t) => t.toLowerCase().includes(q));
      const exifHit = [m.exif?.make, m.exif?.model, m.exif?.lens]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
      return (
        m.title.toLowerCase().includes(q) ||
        (m.originalFilename || '').toLowerCase().includes(q) ||
        (m.originalFormat || '').toLowerCase().includes(q) ||
        folderLabel.includes(q) ||
        tagHit ||
        exifHit
      );
    });

    const sorted = [...list];
    switch (sortMode) {
      case 'oldest':
        sorted.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
        break;
      case 'name':
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'id'));
        break;
      case 'largest':
        sorted.sort((a, b) => (b.sizeMb || 0) - (a.sizeMb || 0));
        break;
      case 'downloads':
        sorted.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
        break;
      default:
        sorted.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    }
    return sorted;
  }, [activeMedia, selectedFolderFilter, formatFilter, search, sortMode, folderNameMap]);

  const totalFilteredMb = useMemo(
    () => filtered.reduce((acc, m) => acc + (m.sizeMb || 0), 0),
    [filtered]
  );

  const selectedItems = useMemo(
    () => filtered.filter((m) => selectedIds.has(m.id)),
    [filtered, selectedIds]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    setConfirmBulkTrash(false);
    setBulkTargetFolderId('');
  };

  const handleBulkMove = async () => {
    if (!bulkTargetFolderId || selectedItems.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkMoveToFolder(selectedItems, bulkTargetFolderId);
      exitSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkTrash = async () => {
    if (selectedItems.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkMoveToTrash(selectedItems);
      exitSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  const renderMediaImage = (item: MediaItem, imgClassName: string) => {
    if (item.telegramFileId || item.thumbTelegramFileId) {
      return (
        <ProtectedImage
          photoId={item.id}
          telegramFileId={item.telegramFileId}
          thumbTelegramFileId={item.thumbTelegramFileId}
          readSeal={item.readSeal}
          assetUrl={
            item.thumbnailUrl && !item.thumbnailUrl.startsWith('/api/')
              ? item.thumbnailUrl
              : undefined
          }
          thumbMode
          alt={item.title}
          className={imgClassName}
        />
      );
    }
    return (
      <img
        src={item.thumbnailUrl || item.url}
        alt={item.title}
        referrerPolicy="no-referrer"
        loading="lazy"
        className={imgClassName}
      />
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Unified Filter & Management Toolbar */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
          {!hideFolderFilter && (
            <select
              aria-label="Filter folder media"
              value={selectedFolderFilter}
              onChange={(e) => onChangeFolderFilter(e.target.value)}
              className="lg:col-span-3 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              <option value="all">Semua Folder ({activeMedia.length})</option>
              {activeFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}

          <div
            className={`grid grid-cols-2 gap-2.5 ${
              hideFolderFilter ? 'lg:col-span-5' : 'lg:col-span-4'
            }`}
          >
            <select
              aria-label="Urutkan media"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as MediaSortMode)}
              className="px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              <option value="newest">Terbaru</option>
              <option value="oldest">Terlama</option>
              <option value="name">Nama (A–Z)</option>
              <option value="largest">Ukuran Terbesar</option>
              <option value="downloads">Terbanyak Diunduh</option>
            </select>

            <select
              aria-label="Filter jenis berkas"
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value as MediaFormatFilter)}
              className="px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              <option value="all">Semua Format</option>
              <option value="raw">Asal RAW Saja</option>
              <option value="standard">JPG / Standar</option>
            </select>
          </div>

          <div
            className={`relative sm:col-span-2 ${
              hideFolderFilter ? 'lg:col-span-7' : 'lg:col-span-5'
            }`}
          >
            <Search className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul, kamera, lensa, atau tag..."
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>
        </div>

        {/* View Switcher & Bulk Actions Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A] font-mono tabular-nums">
            <span>{filtered.length} foto</span>
            <span aria-hidden="true">·</span>
            <span>
              {totalFilteredMb >= 1024
                ? `${(totalFilteredMb / 1024).toFixed(2)} GB`
                : `${totalFilteredMb.toFixed(1)} MB`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented View Type Switcher */}
            <div
              role="group"
              aria-label="Pilih tipe tampilan grid"
              className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F4F6] dark:bg-[#18181C] border border-[#E6E8EC] dark:border-[#232329]"
            >
              {VIEW_MODE_OPTIONS.map((opt) => {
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

            {!readOnly && filtered.length > 0 && (
              <button
                type="button"
                onClick={() => (selectionMode ? exitSelection() : setSelectionMode(true))}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap cursor-pointer transition-colors ${
                  selectionMode
                    ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                    : 'bg-white dark:bg-[#121215] border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:border-[#4F46E5]/50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{selectionMode ? 'Selesai' : 'Pilih'}</span>
              </button>
            )}

            {!readOnly && !hideFolderFilter && (
              <button
                type="button"
                onClick={() =>
                  onOpenUpload(selectedFolderFilter !== 'all' ? selectedFolderFilter : undefined)
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Unggah</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {!readOnly && selectionMode && (
        <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#121215] border border-[#4F46E5]/40 dark:border-[#6366F1]/40 shadow-lg">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono tabular-nums font-semibold text-[#111827] dark:text-[#F4F4F5]">
              {selectedItems.length} / {filtered.length} dipilih
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedItems.length === filtered.length
                    ? new Set()
                    : new Set(filtered.map((m) => m.id))
                )
              }
              className="text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
            >
              {selectedItems.length === filtered.length ? 'Hapus Pilihan' : 'Pilih Semua'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeFolders.length > 1 && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Folder tujuan pindah massal"
                  value={bulkTargetFolderId}
                  onChange={(e) => setBulkTargetFolderId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5]"
                >
                  <option value="">Pindah ke folder...</option>
                  {activeFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkTargetFolderId || selectedItems.length === 0}
                  onClick={handleBulkMove}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white disabled:opacity-40 cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>Pindah</span>
                </button>
              </div>
            )}

            {confirmBulkTrash ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={bulkBusy || selectedItems.length === 0}
                  onClick={handleBulkTrash}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#BE123C] text-white disabled:opacity-40 cursor-pointer"
                >
                  {bulkBusy ? 'Memproses...' : `Ya, Hapus (${selectedItems.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBulkTrash(false)}
                  className="p-1.5 rounded-lg bg-[#F3F4F6] dark:bg-[#232329] cursor-pointer"
                  aria-label="Batal hapus massal"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={bulkBusy || selectedItems.length === 0}
                onClick={() => setConfirmBulkTrash(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ke Sampah</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-12 text-center space-y-3">
          <Images className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] opacity-60" />
          <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
            Belum ada file media yang cocok
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] max-w-md mx-auto">
            {readOnly
              ? 'Ubah filter folder atau kata kunci pencarian untuk menampilkan aset.'
              : 'Unggah foto atau ubah filter folder dan kata kunci pencarian untuk menampilkan aset Anda.'}
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={() =>
                onOpenUpload(selectedFolderFilter !== 'all' ? selectedFolderFilter : undefined)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Unggah Media</span>
            </button>
          )}
        </div>
      ) : viewMode === 'single' ? (
        /* Mode 0: Single Photo Large Showcase (1 photo per row, natural aspect ratio) */
        <div className="grid grid-cols-1 gap-4 sm:gap-5 max-w-3xl mx-auto">
          {filtered.map((item) => {
            const folderLabel = folderNameMap.get(item.folderId) || 'Folder';
            const isConfirming = confirmTrashId === item.id;
            const isSelected = selectedIds.has(item.id);
            const tagSummary =
              item.tags && item.tags.length > 0
                ? item.tags
                    .slice(0, 2)
                    .map((t) => `#${t}`)
                    .join(' ')
                : '';

            return (
              <article
                key={item.id}
                className={`bg-white dark:bg-[#121215] border rounded-xl overflow-hidden group transition-colors ${
                  selectionMode && isSelected
                    ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                    : 'border-[#E6E8EC] dark:border-[#232329]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                  className="w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block text-left"
                  aria-label={selectionMode ? `Pilih ${item.title}` : `Pratinjau ${item.title}`}
                >
                  {renderMediaImage(
                    item,
                    'w-full h-auto block object-cover transition-transform duration-300 group-hover:scale-[1.01]'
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

                  {selectionMode && (
                    <span
                      className={`absolute top-2.5 right-2.5 w-6 h-6 rounded flex items-center justify-center text-white ${
                        isSelected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                      }`}
                    >
                      {isSelected && <Check className="w-4 h-4" />}
                    </span>
                  )}
                </button>

                <div className="p-3 sm:p-4 space-y-2">
                  {!isExifOverlayVisible ? (
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                        className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                      >
                        {item.title}
                      </button>
                      <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                        {folderLabel}
                        {tagSummary ? ` · ${tagSummary}` : ''}
                        {' · '}
                        {item.sizeMb.toFixed(1)} MB · {item.downloads} unduh
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                      {folderLabel} · {item.sizeMb.toFixed(1)} MB · {item.downloads} unduh
                    </p>
                  )}

                  {!selectionMode &&
                    (isConfirming ? (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <span className="text-xs font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                          Pindahkan ke Sampah?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onMoveMediaToTrash(item);
                              setConfirmTrashId(null);
                            }}
                            className="px-2.5 py-1 text-xs font-medium rounded bg-[#BE123C] text-white cursor-pointer"
                          >
                            Ya
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(null)}
                            className="px-2.5 py-1 text-xs font-medium rounded bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <button
                          type="button"
                          onClick={() => onDownloadMedia(item)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh</span>
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(item.id)}
                            className="p-1.5 rounded-md text-[#6B7280] dark:text-[#71717A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 transition-colors cursor-pointer"
                            title="Pindahkan ke Sampah"
                            aria-label={`Pindahkan ${item.title} ke Sampah`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      ) : viewMode === 'compact' ? (
        /* Mode 2: Compact Contact Sheet Mosaic (4-col mobile, up to 6-col desktop) */
        <div className="grid grid-cols-4 sm:grid-cols-5 xl:grid-cols-6 gap-1.5 sm:gap-2.5">
          {filtered.map((item) => {
            const isSelected = selectedIds.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                aria-label={selectionMode ? `Pilih ${item.title}` : `Buka ${item.title}`}
                className={`group relative aspect-square rounded-lg sm:rounded-xl overflow-hidden bg-[#F3F4F6] dark:bg-[#18181C] border text-left cursor-pointer transition-all ${
                  selectionMode && isSelected
                    ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/50'
                    : 'border-[#E6E8EC] dark:border-[#232329]'
                }`}
              >
                {renderMediaImage(
                  item,
                  'w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]'
                )}

                <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                  <p className="text-[11px] font-medium text-white truncate">{item.title}</p>
                  <p className="text-[10px] font-mono tabular-nums text-white/75 truncate">
                    {item.sizeMb.toFixed(1)} MB
                    {item.wasRaw && item.originalFormat ? ` · ${item.originalFormat}` : ''}
                  </p>
                </div>

                {selectionMode && (
                  <span
                    className={`absolute top-1.5 right-1.5 w-5 h-5 rounded flex items-center justify-center text-white ${
                      isSelected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : viewMode === 'masonry' ? (
        /* Mode 3: Natural Aspect Ratio Masonry Showcase */
        <div className="columns-2 sm:columns-3 xl:columns-4 gap-2.5 sm:gap-4">
          {filtered.map((item) => {
            const folderLabel = folderNameMap.get(item.folderId) || 'Folder';
            const isSelected = selectedIds.has(item.id);
            const isConfirming = confirmTrashId === item.id;

            return (
              <article
                key={item.id}
                className={`break-inside-avoid mb-2.5 sm:mb-4 bg-white dark:bg-[#121215] border rounded-xl overflow-hidden group transition-colors ${
                  selectionMode && isSelected
                    ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                    : 'border-[#E6E8EC] dark:border-[#232329]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                  className="w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block text-left"
                  aria-label={selectionMode ? `Pilih ${item.title}` : `Pratinjau ${item.title}`}
                >
                  {renderMediaImage(
                    item,
                    'w-full h-auto block object-cover transition-transform duration-300 group-hover:scale-[1.02]'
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
                  {selectionMode && (
                    <span
                      className={`absolute top-2 right-2 w-5 h-5 rounded flex items-center justify-center text-white ${
                        isSelected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  )}
                </button>

                <div className="p-2.5 sm:p-3 space-y-1.5">
                  {!isExifOverlayVisible && (
                    <button
                      type="button"
                      onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                      className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                    >
                      {item.title}
                    </button>
                  )}
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                    {folderLabel} · {item.sizeMb.toFixed(1)} MB
                  </p>

                  {!selectionMode &&
                    (isConfirming ? (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <span className="text-[11px] font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                          Hapus?
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onMoveMediaToTrash(item);
                              setConfirmTrashId(null);
                            }}
                            className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#BE123C] text-white cursor-pointer"
                          >
                            Ya
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(null)}
                            className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <button
                          type="button"
                          onClick={() => onDownloadMedia(item)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Unduh</span>
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(item.id)}
                            className="p-1 rounded text-[#6B7280] dark:text-[#71717A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] cursor-pointer"
                            aria-label={`Pindahkan ${item.title} ke Sampah`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      ) : viewMode === 'list' ? (
        /* Mode 4: High-Clarity Management List View with EXIF & Fast Actions */
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-xl divide-y divide-[#E6E8EC] dark:divide-[#232329] overflow-hidden">
          {filtered.map((item) => {
            const folderLabel = folderNameMap.get(item.folderId) || 'Folder';
            const exifSummary = formatExifLine(item.exif);
            const isSelected = selectedIds.has(item.id);
            const isConfirming = confirmTrashId === item.id;

            return (
              <div
                key={item.id}
                className={`px-3 sm:px-4 py-2.5 flex items-center gap-3 transition-colors ${
                  selectionMode && isSelected
                    ? 'bg-[#EEF2FF]/60 dark:bg-indigo-950/25'
                    : 'hover:bg-[#F8F9FA] dark:hover:bg-white/[0.02]'
                }`}
              >
                {selectionMode && (
                  <button
                    type="button"
                    onClick={() => toggleSelect(item.id)}
                    aria-label={`Pilih ${item.title}`}
                    className={`w-5 h-5 rounded flex items-center justify-center shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#4F46E5] text-white'
                        : 'border border-[#D1D5DB] dark:border-[#3F3F46] bg-white dark:bg-[#0A0A0B]'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg overflow-hidden bg-[#F3F4F6] dark:bg-[#18181C] shrink-0 cursor-pointer"
                  aria-label={`Pratinjau ${item.title}`}
                >
                  {renderMediaImage(item, 'w-full h-full object-cover')}
                </button>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                    className="text-xs sm:text-sm font-medium text-[#111827] dark:text-[#F4F4F5] truncate hover:underline block w-full text-left cursor-pointer"
                  >
                    {item.title}
                  </button>

                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                    {folderLabel}
                    {' · '}
                    {item.originalFormat || (item.wasRaw ? 'RAW' : 'JPG')}
                    {' · '}
                    {item.dimensions}
                    {' · '}
                    {item.sizeMb.toFixed(2)} MB
                    {' · '}
                    {item.downloads} unduh
                  </p>

                  {exifSummary && (
                    <p className="text-[11px] font-mono text-[#4F46E5] dark:text-[#818CF8] truncate">
                      {exifSummary}
                    </p>
                  )}
                </div>

                {!selectionMode && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await onMoveMediaToTrash(item);
                            setConfirmTrashId(null);
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#BE123C] text-white cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTrashId(null)}
                          className="px-2 py-1 text-[11px] font-medium rounded-md bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                        >
                          Batal
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onDownloadMedia(item)}
                          title="Unduh JPG dengan EXIF"
                          aria-label={`Unduh ${item.title}`}
                          className="p-2 rounded-lg text-[#4F46E5] dark:text-[#6366F1] hover:bg-[#EEF2FF] dark:hover:bg-indigo-950/40 transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(item.id)}
                            title="Pindahkan ke Sampah"
                            aria-label={`Pindahkan ${item.title} ke Sampah`}
                            className="p-2 rounded-lg text-[#6B7280] dark:text-[#71717A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* Mode 1 (Default): Clean Balanced Grid (2-col mobile, 3-col tablet, 4-col desktop) */
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-4">
          {filtered.map((item) => {
            const folderLabel = folderNameMap.get(item.folderId) || 'Folder';
            const isConfirming = confirmTrashId === item.id;
            const isSelected = selectedIds.has(item.id);
            const tagSummary =
              item.tags && item.tags.length > 0
                ? item.tags
                    .slice(0, 2)
                    .map((t) => `#${t}`)
                    .join(' ')
                : '';

            return (
              <article
                key={item.id}
                className={`bg-white dark:bg-[#121215] border rounded-xl overflow-hidden flex flex-col justify-between group transition-colors ${
                  selectionMode && isSelected
                    ? 'border-[#4F46E5] ring-2 ring-[#4F46E5]/40'
                    : 'border-[#E6E8EC] dark:border-[#232329]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                  className="aspect-[4/3] w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer block text-left"
                  aria-label={selectionMode ? `Pilih ${item.title}` : `Pratinjau ${item.title}`}
                >
                  {renderMediaImage(
                    item,
                    'w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]'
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

                  {selectionMode && (
                    <span
                      className={`absolute top-2 right-2 w-5 h-5 rounded flex items-center justify-center text-white ${
                        isSelected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  )}
                </button>

                <div className="p-2.5 sm:p-3.5 space-y-2">
                  {!isExifOverlayVisible ? (
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => (selectionMode ? toggleSelect(item.id) : onOpenLightbox(item))}
                        className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline block w-full text-left"
                      >
                        {item.title}
                      </button>
                      <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                        {folderLabel}
                        {tagSummary ? ` · ${tagSummary}` : ''}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                        {item.sizeMb.toFixed(1)} MB · {item.downloads} unduh
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                      {folderLabel} · {item.sizeMb.toFixed(1)} MB · {item.downloads} unduh
                    </p>
                  )}

                  {!selectionMode &&
                    (isConfirming ? (
                      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <span className="text-[11px] font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                          Ke Sampah?
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onMoveMediaToTrash(item);
                              setConfirmTrashId(null);
                            }}
                            className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#BE123C] text-white cursor-pointer"
                          >
                            Ya
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(null)}
                            className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                        <button
                          type="button"
                          onClick={() => onDownloadMedia(item)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh</span>
                        </button>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(item.id)}
                            className="p-1 rounded-md text-[#6B7280] dark:text-[#71717A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 transition-colors cursor-pointer"
                            title="Pindahkan ke Sampah"
                            aria-label={`Pindahkan ${item.title} ke Sampah`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
