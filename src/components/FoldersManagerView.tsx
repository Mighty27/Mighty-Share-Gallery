import { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  Edit3,
  FolderLock,
  FolderOpen,
  FolderPlus,
  QrCode,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { isFolderExpired } from '../services/workspaceService';
import { formatBytes, type Folder, type FolderStatus, type MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';
import { StatusBadge } from './StatusBadge';

interface FoldersManagerViewProps {
  folders: Folder[];
  activeMedia: MediaItem[];
  copiedFolderId: string | null;
  workspaceReadSeal?: string | null;
  sourceReadSeals?: Record<string, string | null>;
  readOnly?: boolean;
  onCreateFolder: () => void;
  onUploadMedia: () => void;
  onEditFolder: (folder: Folder) => void;
  onOpenFolder: (folderId: string) => void;
  onCopyShareLink: (folder: Folder) => void;
  onOpenQrCode: (folder: Folder) => void;
  onMoveFolderToTrash: (folder: Folder) => Promise<void> | void;
}

export function FoldersManagerView({
  folders,
  activeMedia,
  copiedFolderId,
  workspaceReadSeal,
  sourceReadSeals,
  readOnly = false,
  onCreateFolder,
  onUploadMedia,
  onEditFolder,
  onOpenFolder,
  onCopyShareLink,
  onOpenQrCode,
  onMoveFolderToTrash,
}: FoldersManagerViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | FolderStatus>('all');
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);

  const mediaByFolder = useMemo(() => {
    const map = new Map<
      string,
      { count: number; totalBytes: number; cover?: string; coverItem?: MediaItem }
    >();
    for (const m of activeMedia) {
      const prev = map.get(m.folderId) || { count: 0, totalBytes: 0 };
      map.set(m.folderId, {
        count: prev.count + 1,
        totalBytes: prev.totalBytes + Math.round((m.sizeMb || 0) * 1024 * 1024),
        cover: prev.cover || m.thumbnailUrl || m.url,
        coverItem: prev.coverItem || m,
      });
    }
    return map;
  }, [activeMedia]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return folders.filter((f) => {
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.slug.toLowerCase().includes(q)
      );
    });
  }, [folders, search, statusFilter]);

  const handleConfirmTrash = async (folder: Folder) => {
    setMovingId(folder.id);
    try {
      await onMoveFolderToTrash(folder);
    } finally {
      setMovingId(null);
      setConfirmTrashId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Search & Status Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama folder, slug, atau deskripsi..."
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
            />
          </div>

          <div
            role="group"
            aria-label="Filter status folder"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
          >
            {(
              [
                ['all', 'Semua Status'],
                ['public', 'Publik'],
                ['protected', 'Kata Sandi'],
                ['private', 'Privat'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === val
                    ? 'bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827]'
                    : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {!readOnly && (
          <div className="grid grid-cols-2 md:flex md:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onCreateFolder}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folder Baru</span>
            </button>
            <button
              type="button"
              onClick={onUploadMedia}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-white/5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Unggah</span>
            </button>
          </div>
        )}
      </div>

      {/* Folder Cards Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-12 text-center space-y-3">
          <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
            Tidak ada folder yang cocok
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] max-w-md mx-auto">
            {readOnly
              ? 'Coba ubah kata kunci pencarian atau filter status untuk menampilkan folder.'
              : 'Coba ubah kata kunci pencarian atau filter status, atau buat folder baru untuk mengorganisasi media Anda.'}
          </p>
          {!readOnly && (
            <button
              type="button"
              onClick={onCreateFolder}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folder Baru</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((folder) => {
            const mediaMeta = mediaByFolder.get(folder.id);
            const coverItem = mediaMeta?.coverItem;
            const cover = folder.coverUrl || mediaMeta?.cover;
            const fileCount = mediaMeta?.count ?? folder.firestorePhotoCount ?? 0;
            const totalBytes =
              mediaMeta && mediaMeta.totalBytes > 0
                ? mediaMeta.totalBytes
                : folder.firestoreBytes ?? 0;
            const isConfirming = confirmTrashId === folder.id;
            const expired = isFolderExpired(folder.expiresAt);

            return (
              <article
                key={folder.id}
                className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] hover:border-[#4F46E5]/50 dark:hover:border-[#6366F1]/50 rounded-2xl overflow-hidden flex flex-col justify-between transition-colors"
              >
                {/* Clickable folder body (cover + info + stats) */}
                <button
                  type="button"
                  onClick={() => onOpenFolder(folder.id)}
                  className="flex-1 flex flex-col text-left cursor-pointer group focus:outline-none"
                  aria-label={`Buka folder ${folder.name}`}
                >
                  {/* Automatic Cover */}
                  <div className="aspect-[16/9] w-full bg-[#F3F4F6] dark:bg-[#18181C] relative overflow-hidden shrink-0">
                    {folder.coverTelegramFileId ||
                    coverItem?.telegramFileId ||
                    coverItem?.thumbTelegramFileId ? (
                      <ProtectedImage
                        photoId={coverItem?.id || folder.id}
                        telegramFileId={
                          coverItem?.telegramFileId || folder.coverTelegramFileId
                        }
                        thumbTelegramFileId={
                          coverItem?.thumbTelegramFileId || folder.coverTelegramFileId
                        }
                        readSeal={
                          coverItem
                            ? coverItem.readSeal ?? null
                            : folder.sourceWorkspaceId &&
                              sourceReadSeals &&
                              Object.prototype.hasOwnProperty.call(
                                sourceReadSeals,
                                folder.sourceWorkspaceId
                              )
                            ? sourceReadSeals[folder.sourceWorkspaceId]
                            : workspaceReadSeal
                        }
                        thumbMode
                        alt={folder.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : cover ? (
                      <img
                        src={cover}
                        alt={folder.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#6B7280] dark:text-[#71717A] gap-1.5">
                        {folder.status === 'public' ? (
                          <FolderOpen className="w-7 h-7 opacity-60" />
                        ) : (
                          <FolderLock className="w-7 h-7 opacity-60" />
                        )}
                        <span className="text-[11px]">Belum ada sampul media</span>
                      </div>
                    )}

                    {folder.expiresAt && (
                      <span
                        className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium backdrop-blur-xs ${
                          expired
                            ? 'bg-rose-900/80 text-rose-100'
                            : 'bg-black/60 text-white'
                        }`}
                      >
                        <CalendarClock className="w-3 h-3" />
                        {expired
                          ? 'Kedaluwarsa'
                          : `s.d. ${new Date(folder.expiresAt).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'short',
                            })}`}
                      </span>
                    )}
                  </div>

                  {/* Card Details & Stats */}
                  <div className="w-full p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-semibold leading-snug text-[#111827] dark:text-[#F4F4F5] group-hover:text-[#4F46E5] dark:group-hover:text-[#818CF8] line-clamp-1 transition-colors">
                          {folder.name}
                        </span>
                        <StatusBadge status={folder.status} compact />
                      </div>

                      {folder.description && (
                        <p className="text-xs leading-normal text-[#6B7280] dark:text-[#71717A] line-clamp-2">
                          {folder.description}
                        </p>
                      )}

                      {folder.createdAt && !Number.isNaN(new Date(folder.createdAt).getTime()) && (
                        <p className="text-[11px] font-mono tabular-nums leading-snug text-[#6B7280]/85 dark:text-[#71717A]">
                          Dibuat{' '}
                          {new Date(folder.createdAt).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </p>
                      )}
                    </div>

                    {/* 4-Column Statistics including Total Size */}
                    <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[#E6E8EC] dark:border-[#232329]">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] leading-tight text-[#6B7280] dark:text-[#71717A] truncate">
                          File
                        </p>
                        <p className="text-xs font-mono tabular-nums font-medium leading-tight text-[#111827] dark:text-[#F4F4F5]">
                          {fileCount}
                        </p>
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] leading-tight text-[#6B7280] dark:text-[#71717A] truncate">
                          Ukuran
                        </p>
                        <p className="text-xs font-mono tabular-nums font-medium leading-tight text-[#111827] dark:text-[#F4F4F5] whitespace-nowrap">
                          {formatBytes(totalBytes)}
                        </p>
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] leading-tight text-[#6B7280] dark:text-[#71717A] truncate">
                          Kunjungan
                        </p>
                        <p className="text-xs font-mono tabular-nums font-medium leading-tight text-[#111827] dark:text-[#F4F4F5]">
                          {folder.visits.toLocaleString('id-ID')}
                        </p>
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] leading-tight text-[#6B7280] dark:text-[#71717A] truncate">
                          Unduhan
                        </p>
                        <p className="text-xs font-mono tabular-nums font-medium leading-tight text-[#4F46E5] dark:text-[#6366F1]">
                          {folder.downloads.toLocaleString('id-ID')}
                        </p>
                      </div>
                    </div>
                  </div>
                </button>

                {/* Utility Actions Bar */}
                {isConfirming ? (
                  <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-2 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA]/60 dark:bg-[#0A0A0B]/40">
                    <span className="text-[11px] text-[#BE123C] dark:text-[#FDA4AF] font-medium">
                      Pindah ke Sampah?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={movingId === folder.id}
                        onClick={() => handleConfirmTrash(folder)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#BE123C] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        {movingId === folder.id ? 'Memproses...' : 'Ya, Pindahkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmTrashId(null)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="px-4 sm:px-5 py-2 flex items-center justify-between gap-2 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA]/50 dark:bg-[#0A0A0B]/30">
                    <span className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] truncate">
                      /f/{folder.slug}
                    </span>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenQrCode(folder)}
                        className="p-2 rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:bg-white dark:hover:bg-white/5 transition-colors cursor-pointer"
                        title="QR Code berbagi"
                        aria-label={`QR Code ${folder.name}`}
                      >
                        <QrCode className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onCopyShareLink(folder)}
                        className="p-2 rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:bg-white dark:hover:bg-white/5 transition-colors cursor-pointer"
                        title="Salin tautan berbagi"
                        aria-label={`Salin tautan ${folder.name}`}
                      >
                        {copiedFolderId === folder.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => onEditFolder(folder)}
                            className="p-2 rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:bg-white dark:hover:bg-white/5 transition-colors cursor-pointer"
                            title="Edit folder"
                            aria-label={`Edit ${folder.name}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTrashId(folder.id)}
                            className="p-2 rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/50 transition-colors cursor-pointer"
                            title="Pindahkan ke Sampah"
                            aria-label={`Pindahkan ${folder.name} ke Sampah`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
