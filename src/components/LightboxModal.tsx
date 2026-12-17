import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Trash2, X } from 'lucide-react';
import { formatBytes, formatExifLine, type PhotoItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

interface LightboxModalProps {
  photo: PhotoItem | null;
  photos: PhotoItem[];
  token?: string | null;
  requiresAuth?: boolean;
  isAdmin?: boolean;
  onClose: () => void;
  onSelectPhoto: (photo: PhotoItem) => void;
  onDownload: (photo: PhotoItem) => Promise<void>;
  onDelete?: (photo: PhotoItem) => Promise<void>;
}

export function LightboxModal({
  photo,
  photos,
  token,
  requiresAuth = false,
  isAdmin = false,
  onClose,
  onSelectPhoto,
  onDownload,
  onDelete,
}: LightboxModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const currentIndex = photo ? photos.findIndex((p) => p.id === photo.id) : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < photos.length - 1;

  useEffect(() => {
    if (!photo) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && hasPrev) onSelectPhoto(photos[currentIndex - 1]);
      if (e.key === 'ArrowRight' && hasNext) onSelectPhoto(photos[currentIndex + 1]);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [photo, currentIndex, hasPrev, hasNext, photos, onClose, onSelectPhoto]);

  if (!photo) return null;

  const exifLine = formatExifLine(photo.exif);

  const handleDownloadClick = async () => {
    setDownloading(true);
    try {
      await onDownload(photo);
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(photo);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 text-zinc-100 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={photo.title}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-zinc-800/80">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-white truncate">
            {photo.title}
          </h2>
          <p className="text-xs text-zinc-400 font-mono tabular-nums truncate mt-0.5">
            {photo.originalFilename}
            {' · '}
            {photo.wasRaw ? `RAW (${photo.originalFormat}) → JPG 100%` : `${photo.originalFormat} → JPG`}
            {photo.width && photo.height ? ` · ${photo.width}×${photo.height}px` : ''}
            {' · '}
            {formatBytes(photo.fileSize)}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDownloadClick}
            disabled={downloading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-950 bg-white rounded-lg hover:bg-zinc-200 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {downloading ? 'Mengunduh...' : 'Unduh JPG Asli'}
          </button>

          {isAdmin && onDelete && (
            <button
              type="button"
              onClick={handleDeleteClick}
              disabled={deleting}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-300 border border-rose-500/40 rounded-lg hover:bg-rose-500/15 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              aria-label="Hapus foto"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? 'Menghapus...' : 'Hapus'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-300 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
            aria-label="Tutup pratinjau"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Media Area */}
      <div className="relative flex-1 flex items-center justify-center p-4 sm:p-8 overflow-hidden">
        {hasPrev && (
          <button
            type="button"
            onClick={() => onSelectPhoto(photos[currentIndex - 1])}
            className="absolute left-4 z-10 p-3 rounded-full bg-zinc-900/80 text-white border border-zinc-700/60 hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Foto sebelumnya"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <div className="max-w-full max-h-full flex items-center justify-center">
          <ProtectedImage
            photoId={photo.id}
            telegramFileId={photo.telegramFileId}
            assetUrl={photo.assetUrl}
            alt={photo.title}
            token={token}
            requiresAuth={requiresAuth}
            className="max-h-[74vh] max-w-full object-contain rounded-lg shadow-2xl"
          />
        </div>

        {hasNext && (
          <button
            type="button"
            onClick={() => onSelectPhoto(photos[currentIndex + 1])}
            className="absolute right-4 z-10 p-3 rounded-full bg-zinc-900/80 text-white border border-zinc-700/60 hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Foto berikutnya"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom EXIF Telemetry Bar */}
      <div className="px-6 py-3.5 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-400">
        <div className="font-mono tabular-nums tracking-wide">
          {exifLine || 'Metadata EXIF standar tersimpan'}
          {photo.exif?.lens ? ` · ${photo.exif.lens}` : ''}
          {photo.exif?.dateTimeOriginal ? ` · ${photo.exif.dateTimeOriginal}` : ''}
        </div>

        <div className="flex items-center gap-3 text-zinc-400">
          <span>
            {photo.storageProvider === 'telegram'
              ? 'Penyimpanan: Bot Telegram'
              : photo.storageProvider === 'showcase'
              ? 'Penyimpanan: Arsip Kurasi'
              : 'Penyimpanan: Server Lokal'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {photo.metadataPreserved ? 'Metadata EXIF Terjaga' : 'Metadata Standar'}
          </span>
        </div>
      </div>
    </div>
  );
}
