import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderInput,
  ImagePlus,
  Loader2,
  MapPin,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { buildTelegramFileUrl } from '../services/workspaceService';
import { formatExifLine, type ExifSummary, type Folder, type MediaItem } from '../types';
import {
  hasCameraExif,
  inspectExifFromBlob,
  mergeExifSummaries,
} from '../utils/clientConverter';
import { ProtectedImage } from './ProtectedImage';

interface MediaLightboxModalProps {
  media: MediaItem | null;
  mediaList: MediaItem[];
  activeFolders: Folder[];
  readOnly?: boolean;
  onClose: () => void;
  onSelectMedia: (item: MediaItem) => void;
  onDownloadMedia: (item: MediaItem) => Promise<void> | void;
  onMoveMediaToFolder: (item: MediaItem, targetFolderId: string) => Promise<void> | void;
  onMoveMediaToTrash: (item: MediaItem) => Promise<void> | void;
  onUpdateMediaDetails: (item: MediaItem, patch: { title: string; tags: string[] }) => Promise<void> | void;
  onSetAsFolderCover: (item: MediaItem) => Promise<void> | void;
}

function buildExifRows(exif: ExifSummary): { label: string; value: string; mono?: boolean }[] {
  const rows: { label: string; value: string; mono?: boolean }[] = [];
  const cameraText = [exif.make, exif.model].filter(Boolean).join(' · ');
  if (cameraText) rows.push({ label: 'Kamera', value: cameraText });
  if (exif.lens) rows.push({ label: 'Lensa', value: exif.lens });
  if (exif.focalLength) rows.push({ label: 'Panjang Fokus', value: exif.focalLength, mono: true });
  if (exif.aperture) rows.push({ label: 'Bukaan (Aperture)', value: exif.aperture, mono: true });
  if (exif.shutterSpeed) rows.push({ label: 'Kecepatan Rana', value: exif.shutterSpeed, mono: true });
  if (typeof exif.iso === 'number') rows.push({ label: 'ISO', value: `ISO ${exif.iso}`, mono: true });
  if (exif.dateTimeOriginal) {
    rows.push({ label: 'Waktu Pemotretan', value: exif.dateTimeOriginal, mono: true });
  }
  if (exif.colorSpace) rows.push({ label: 'Ruang Warna', value: exif.colorSpace, mono: true });
  if (exif.artist) rows.push({ label: 'Fotografer', value: exif.artist });
  if (exif.copyright) rows.push({ label: 'Hak Cipta', value: exif.copyright });
  return rows;
}

export function MediaLightboxModal({
  media,
  mediaList,
  activeFolders,
  readOnly = false,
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
  const [inspectedExif, setInspectedExif] = useState<ExifSummary | null>(null);
  const [inspectingExif, setInspectingExif] = useState(false);
  const exifCacheRef = useRef<Map<string, ExifSummary>>(new Map());

  useEffect(() => {
    if (media) {
      setTargetFolderId(media.folderId);
      setTitleDraft(media.title);
      setTagsDraft((media.tags || []).join(', '));
      setSavedMeta(false);
      setConfirmTrash(false);
    }
  }, [media]);

  // Live fallback EXIF scan from full-resolution JPEG bytes if stored metadata is incomplete
  useEffect(() => {
    if (!media) {
      setInspectedExif(null);
      setInspectingExif(false);
      return;
    }

    const cached = exifCacheRef.current.get(media.id);
    if (cached) {
      setInspectedExif(cached);
      setInspectingExif(false);
      return;
    }

    if (hasCameraExif(media.exif) && media.exif?.model) {
      setInspectedExif(null);
      setInspectingExif(false);
      return;
    }

    const sourceUrl = media.telegramFileId
      ? buildTelegramFileUrl(media.telegramFileId, media.readSeal)
      : media.url;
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
          exifCacheRef.current.set(media.id, parsed);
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

  const effectiveExif = useMemo(
    () => mergeExifSummaries(media?.exif, inspectedExif),
    [media?.exif, inspectedExif]
  );
  const exifRows = useMemo(() => buildExifRows(effectiveExif), [effectiveExif]);
  const exifLine = useMemo(() => formatExifLine(effectiveExif), [effectiveExif]);
  const hasGps =
    typeof effectiveExif.gpsLatitude === 'number' &&
    typeof effectiveExif.gpsLongitude === 'number';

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
      await onDownloadMedia({ ...media, exif: effectiveExif });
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
        <div className="flex-1 bg-[#0A0A0B] relative flex items-center justify-center min-h-[240px] sm:min-h-[420px] overflow-hidden">
          {media.telegramFileId || media.thumbTelegramFileId ? (
            <ProtectedImage
              photoId={media.id}
              telegramFileId={media.telegramFileId}
              thumbTelegramFileId={media.thumbTelegramFileId}
              readSeal={media.readSeal}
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

          {exifLine && (
            <div className="hidden sm:flex items-center gap-1.5 absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-xs text-[11px] font-mono tabular-nums text-white/95 pointer-events-none">
              <Camera className="w-3 h-3 text-indigo-300 shrink-0" />
              <span>{exifLine}</span>
            </div>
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
        <div className="w-full lg:w-84 border-t lg:border-t-0 lg:border-l border-[#E6E8EC] dark:border-[#232329] p-5 flex flex-col justify-between gap-4 overflow-y-auto">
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

            {/* Title & Tags */}
            {readOnly ? (
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] break-words">
                  {media.title}
                </h3>
                {media.tags && media.tags.length > 0 && (
                  <p className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A]">
                    {media.tags.map((t) => `#${t}`).join(' ')}
                  </p>
                )}
              </div>
            ) : (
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
            )}

            {/* File Metadata Card */}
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
            </div>

            {/* Dedicated EXIF Metadata Card */}
            <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E6E8EC] dark:border-[#232329]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  <Camera className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Data EXIF Kamera</span>
                </span>
                {inspectingExif && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#6B7280] dark:text-[#71717A]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Membaca...</span>
                  </span>
                )}
              </div>

              {exifRows.length > 0 ? (
                <div className="space-y-1.5">
                  {exifRows.map((row) => (
                    <div key={row.label} className="flex items-start justify-between gap-3 text-[11px]">
                      <span className="text-[#6B7280] dark:text-[#71717A] shrink-0">
                        {row.label}
                      </span>
                      <span
                        className={`text-right text-[#111827] dark:text-[#F4F4F5] break-words ${
                          row.mono ? 'font-mono tabular-nums' : 'font-medium'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                  {hasGps && (
                    <div className="flex items-center justify-between gap-3 text-[11px] pt-1 border-t border-[#E6E8EC] dark:border-[#232329]">
                      <span className="inline-flex items-center gap-1 text-[#6B7280] dark:text-[#71717A] shrink-0">
                        <MapPin className="w-3 h-3" />
                        <span>Lokasi GPS</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#4F46E5] dark:text-[#6366F1] text-right">
                        {effectiveExif.gpsLatitude?.toFixed(5)}, {effectiveExif.gpsLongitude?.toFixed(5)}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] leading-relaxed">
                  {inspectingExif
                    ? 'Memeriksa metadata EXIF tertanam pada berkas...'
                    : 'Tag EXIF kamera (Make/Model/ISO) tidak ditemukan pada berkas asli. Saat diunduh, metadata dimensi & ruang warna standar tetap disertakan.'}
                </p>
              )}
            </div>

            {!readOnly && activeFolders.length > 0 && (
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
            {!readOnly && (
              <button
                type="button"
                disabled={settingCover}
                onClick={handleSetCover}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{settingCover ? 'Mengatur Sampul...' : 'Jadikan Sampul Folder'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] dark:bg-[#6366F1] text-white hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? 'Mengunduh...' : 'Unduh Resolusi Asli (+ EXIF)'}</span>
            </button>

            {!readOnly &&
              (confirmTrash ? (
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
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
