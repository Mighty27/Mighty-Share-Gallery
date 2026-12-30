import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Download,
  FolderInput,
  Images,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Folder, MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

type MediaSortMode = 'newest' | 'oldest' | 'name' | 'largest' | 'downloads';

interface MediaGalleryViewProps {
  activeFolders: Folder[];
  activeMedia: MediaItem[];
  selectedFolderFilter: string;
  onChangeFolderFilter: (folderId: string) => void;
  onOpenUpload: (folderId?: string) => void;
  onOpenLightbox: (media: MediaItem) => void;
  onDownloadMedia: (media: MediaItem) => Promise<void> | void;
  onMoveMediaToTrash: (media: MediaItem) => Promise<void> | void;
  onBulkMoveToTrash: (items: MediaItem[]) => Promise<void> | void;
  onBulkMoveToFolder: (items: MediaItem[], targetFolderId: string) => Promise<void> | void;
}

export function MediaGalleryView({
  activeFolders,
  activeMedia,
  selectedFolderFilter,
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
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTargetFolderId, setBulkTargetFolderId] = useState<string>('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkTrash, setConfirmBulkTrash] = useState(false);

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
      if (!q) return true;
      const folderLabel = folderNameMap.get(m.folderId)?.toLowerCase() || '';
      const tagHit = (m.tags || []).some((t) => t.toLowerCase().includes(q));
      return (
        m.title.toLowerCase().includes(q) ||
        (m.originalFilename || '').toLowerCase().includes(q) ||
        folderLabel.includes(q) ||
        tagHit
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
  }, [activeMedia, selectedFolderFilter, search, sortMode, folderNameMap]);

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

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter folder media"
            value={selectedFolderFilter}
            onChange={(e) => onChangeFolderFilter(e.target.value)}
            className="px-3.5 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
          >
            <option value="all">Semua Folder ({activeMedia.length})</option>
            {activeFolders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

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
            <option value="downloads">Unduhan Terbanyak</option>
          </select>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul, nama file, atau tag..."
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => (selectionMode ? exitSelection() : setSelectionMode(true))}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap cursor-pointer ${
                selectionMode
                  ? 'bg-[#4F46E5] text-white border-[#4F46E5]'
                  : 'bg-white dark:bg-[#121215] border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5]'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{selectionMode ? 'Batal Pilih' : 'Pilih Massal'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onOpenUpload(selectedFolderFilter !== 'all' ? selectedFolderFilter : undefined)
            }
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Unggah Media</span>
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectionMode && (
        <div className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] shadow-lg">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono tabular-nums font-semibold">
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
                  {bulkBusy ? 'Memproses...' : `Ya, Pindahkan (${selectedItems.length})`}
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

      {/* Media Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-12 text-center space-y-3">
          <Images className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] opacity-60" />
          <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
            Belum ada file media aktif
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] max-w-md mx-auto">
            Unggah foto atau ubah filter folder untuk menampilkan aset visual Anda di sini.
          </p>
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
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((item) => {
            const folderLabel = folderNameMap.get(item.folderId) || 'Folder';
            const isConfirming = confirmTrashId === item.id;
            const isSelected = selectedIds.has(item.id);

            return (
              <article
                key={item.id}
                className={`bg-white dark:bg-[#121215] border rounded-2xl overflow-hidden flex flex-col justify-between group transition-colors ${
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
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <img
                      src={item.thumbnailUrl || item.url}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  )}

                  {selectionMode && (
                    <span
                      className={`absolute top-2.5 right-2.5 w-5 h-5 rounded flex items-center justify-center text-white ${
                        isSelected ? 'bg-[#4F46E5]' : 'bg-black/45 border border-white/60'
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </span>
                  )}
                </button>

                <div className="p-4 space-y-3">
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
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] mt-1">
                      {item.dimensions} · {item.sizeMb.toFixed(2)} MB · {item.downloads} unduh
                    </p>
                    {item.tags && item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {item.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-[#F3F4F6] dark:bg-[#232329] text-[#6B7280] dark:text-[#A1A1AA]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {!selectionMode && (isConfirming ? (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                      <span className="text-[11px] font-medium text-[#BE123C] dark:text-[#FDA4AF]">
                        Ke Sampah?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onMoveMediaToTrash(item);
                            setConfirmTrashId(null);
                          }}
                          className="px-2 py-1 text-[11px] font-medium rounded bg-[#BE123C] text-white cursor-pointer"
                        >
                          Ya
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTrashId(null)}
                          className="px-2 py-1 text-[11px] font-medium rounded bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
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
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmTrashId(item.id)}
                        className="p-1.5 rounded-md text-[#6B7280] dark:text-[#71717A] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 transition-colors cursor-pointer"
                        title="Pindahkan ke Sampah"
                        aria-label={`Pindahkan ${item.title} ke Sampah`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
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
