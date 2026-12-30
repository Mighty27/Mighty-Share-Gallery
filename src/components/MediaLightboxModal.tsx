import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderInput,
  ImagePlus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { formatExifLine, type Folder, type MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

interface MediaLightboxModalProps {
  media: MediaItem | null;
  mediaList: MediaItem[];
  activeFolders: Folder[];
  onClose: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onDownloadMedia: (item: MediaItem) => Promise<void> | void;
  onMoveMediaToFolder: (item: MediaItem, targetFolderId: string) => Promise<void> | void;
  onMoveMediaToTrash: (item: MediaItem) => Promise<void> | void;
  onUpdateMediaDetails: (item: MediaItem, patch: { title: string; tags: string[] }) => Promise<void> | void;
  onSetAsFolderCover: (item: MediaItem) => Promise<void> | void;
}

export function MediaLightboxModal({
  media,
  mediaList,
  activeFolders,
  onClose,
  onSelectMedia,
  onDownloadMedia,
  onMoveMediaToFolder,
  onMoveMediaToTrash,
  onUpdateMediaDetails,
  onSetAsFolderCover,
}: MediaLightboxModalProps) {
  const [targetFolderId, setTargetFolderId] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [savedMeta, setSavedMeta] = useState(false);
  const [settingCover, setSettingCover] = useState(false);
  const [moving, setMoving] = useState(false);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (media) {
      setTargetFolderId(media.folderId);
      setTitleDraft(media.title);
      setTagsDraft((media.tags || []).join(', '));
      setSavedMeta(false);
      setConfirmTrash(false);
    }
  }, [media]);

  useEffect(() => {
    if (!media) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') onClose();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        const idx = mediaList.findIndex((m) => m.id === media.id);
        if (idx >= 0 && idx < mediaList.length - 1) onSelectMedia(mediaList[idx + 1]);
      }
      if (e.key === 'ArrowLeft') {
        const idx = mediaList.findIndex((m) => m.id === media.id);
        if (idx > 0) onSelectMedia(mediaList[idx - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [media, mediaList, onClose, onSelectMedia]);

  if (!media) return null;

  const idx = mediaList.findIndex((m) => m.id === media.id);
  const prevItem = idx > 0 ? mediaList[idx - 1] : null;
  const nextItem = idx >= 0 && idx < mediaList.length - 1 ? mediaList[idx + 1] : null;
  const folderName =
    activeFolders.find((f) => f.id === media.folderId)?.name || 'Tanpa Folder';

  const handleFolderMove = async (nextFolderId: string) => {
    setTargetFolderId(nextFolderId);
    if (!nextFolderId || nextFolderId === media.folderId) return;
    setMoving(true);
    try {
      await onMoveMediaToFolder(media, nextFolderId);
    } finally {
      setMoving(false);
    }
  };

  const handleSaveDetails = async () => {
    const cleanTitle = titleDraft.trim();
    if (!cleanTitle) return;
    const tags = tagsDraft
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
    setSavingMeta(true);
    try {
      await onUpdateMediaDetails(media, { title: cleanTitle, tags });
      setSavedMeta(true);
      window.setTimeout(() => setSavedMeta(false), 2000);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleSetCover = async () => {
    setSettingCover(true);
    try {
      await onSetAsFolderCover(media);
    } finally {
      setSettingCover(false);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await onDownloadMedia(media);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau ${media.title}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[92dvh] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden flex flex-col lg:flex-row"
      >
        {/* Preview Stage */}
        <div className="flex-1 bg-[#0A0A0B] relative flex items-center justify-center min-h-[260px] sm:min-h-[420px] overflow-hidden">
          {media.telegramFileId || media.thumbTelegramFileId ? (
            <ProtectedImage
              photoId={media.id}
              telegramFileId={media.telegramFileId}
              thumbTelegramFileId={media.thumbTelegramFileId}
              assetUrl={media.url.startsWith('/api/') ? undefined : media.url}
              alt={media.title}
              className="max-w-full max-h-[75dvh] object-contain"
            />
          ) : (
            <img
              src={media.url}
              alt={media.title}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[75dvh] object-contain"
            />
          )}

          {prevItem && (
            <button
              type="button"
              onClick={() => onSelectMedia(prevItem)}
              className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
              aria-label="Media sebelumnya"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {nextItem && (
            <button
              type="button"
              onClick={() => onSelectMedia(nextItem)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
              aria-label="Media berikutnya"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Metadata & Actions Panel */}
        <div className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-[#E6E8EC] dark:border-[#232329] p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
                  Folder: {folderName}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
                aria-label="Tutup pratinjau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Editable Title & Tags */}
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="lightbox-title"
                  className="block text-[11px] font-medium text-[#6B7280] dark:text-[#71717A] mb-1"
                >
                  Judul Foto
                </label>
                <input
                  id="lightbox-title"
                  type="text"
                  maxLength={160}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-medium rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                />
              </div>

              <div>
                <label
                  htmlFor="lightbox-tags"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B7280] dark:text-[#71717A] mb-1"
                >
                  <Tag className="w-3 h-3" />
                  <span>Tag (pisahkan koma)</span>
                </label>
                <input
                  id="lightbox-tags"
                  type="text"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  placeholder="mis. wedding, potret, favorit"
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                />
              </div>

              <button
                type="button"
                disabled={savingMeta || !titleDraft.trim()}
                onClick={handleSaveDetails}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savedMeta ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : null}
                <span>{savingMeta ? 'Menyimpan...' : savedMeta ? 'Tersimpan' : 'Simpan Judul & Tag'}</span>
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280] dark:text-[#71717A]">Dimensi</span>
                <span className="font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                  {media.dimensions}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280] dark:text-[#71717A]">Ukuran</span>
                <span className="font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                  {media.sizeMb.toFixed(2)} MB
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280] dark:text-[#71717A]">Format</span>
                <span className="font-mono uppercase text-[#111827] dark:text-[#F4F4F5]">
                  {media.originalFormat || media.mimeType.split('/')[1] || 'JPG'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#6B7280] dark:text-[#71717A]">Total Unduhan</span>
                <span className="font-mono tabular-nums font-medium text-[#4F46E5] dark:text-[#6366F1]">
                  {media.downloads}
                </span>
              </div>
              {formatExifLine(media.exif) && (
                <div className="pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mb-0.5">
                    EXIF Kamera
                  </p>
                  <p className="text-[11px] font-mono text-[#111827] dark:text-[#F4F4F5]">
                    {formatExifLine(media.exif)}
                  </p>
                </div>
              )}
            </div>

            {activeFolders.length > 0 && (
              <div className="space-y-1.5">
                <label
                  htmlFor="lightbox-move-folder"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>Pindahkan ke Folder</span>
                </label>
                <select
                  id="lightbox-move-folder"
                  value={targetFolderId}
                  disabled={moving}
                  onChange={(e) => handleFolderMove(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                >
                  {activeFolders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-3 border-t border-[#E6E8EC] dark:border-[#232329]">
            <button
              type="button"
              disabled={settingCover}
              onClick={handleSetCover}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{settingCover ? 'Mengatur Sampul...' : 'Jadikan Sampul Folder'}</span>
            </button>

            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] dark:bg-[#6366F1] text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? 'Mengunduh...' : 'Unduh Resolusi Asli'}</span>
            </button>

            {confirmTrash ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onMoveMediaToTrash(media)}
                  className="flex-1 px-3 py-2 text-xs font-medium rounded-lg bg-[#BE123C] text-white hover:opacity-90 cursor-pointer"
                >
                  Ya, Ke Sampah
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmTrash(false)}
                  className="px-3 py-2 text-xs font-medium rounded-lg bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmTrash(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] text-[#BE123C] dark:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Pindahkan ke Sampah</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
