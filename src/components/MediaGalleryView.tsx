import { useMemo, useState } from 'react';
import {
  Download,
  Images,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Folder, MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

interface MediaGalleryViewProps {
  activeFolders: Folder[];
  activeMedia: MediaItem[];
  selectedFolderFilter: string;
  onChangeFolderFilter: (folderId: string) => void;
  onOpenUpload: (folderId?: string) => void;
  onOpenLightbox: (media: MediaItem) => void;
  onDownloadMedia: (media: MediaItem) => Promise<void> | void;
  onMoveMediaToTrash: (media: MediaItem) => Promise<void> | void;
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
}: MediaGalleryViewProps) {
  const [search, setSearch] = useState('');
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of activeFolders) map.set(f.id, f.name);
    return map;
  }, [activeFolders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeMedia.filter((m) => {
      if (selectedFolderFilter !== 'all' && m.folderId !== selectedFolderFilter) {
        return false;
      }
      if (!q) return true;
      const folderLabel = folderNameMap.get(m.folderId)?.toLowerCase() || '';
      return (
        m.title.toLowerCase().includes(q) ||
        (m.originalFilename || '').toLowerCase().includes(q) ||
        folderLabel.includes(q)
      );
    });
  }, [activeMedia, selectedFolderFilter, search, folderNameMap]);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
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

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari judul foto atau nama file..."
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onOpenUpload(selectedFolderFilter !== 'all' ? selectedFolderFilter : undefined)
          }
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Unggah Media</span>
        </button>
      </div>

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

            return (
              <article
                key={item.id}
                className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden flex flex-col justify-between group"
              >
                <div
                  onClick={() => onOpenLightbox(item)}
                  className="aspect-[4/3] bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden cursor-pointer"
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
                </div>

                <div className="p-4 space-y-3">
                  <div className="min-w-0">
                    <h3
                      onClick={() => onOpenLightbox(item)}
                      className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5] truncate cursor-pointer hover:underline"
                    >
                      {item.title}
                    </h3>
                    <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate mt-0.5">
                      {folderLabel}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] mt-1">
                      {item.dimensions} · {item.sizeMb.toFixed(2)} MB · {item.downloads} unduh
                    </p>
                  </div>

                  {isConfirming ? (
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
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
