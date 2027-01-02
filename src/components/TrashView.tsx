import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FolderOpen,
  Image as ImageIcon,
  Info,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { computeRemainingRetentionDays } from '../services/workspaceService';
import type { Folder, MediaItem } from '../types';
import { ProtectedImage } from './ProtectedImage';

type TrashFilterType = 'all' | 'media' | 'folder';

interface TrashViewProps {
  trashedFolders: Folder[];
  trashedMedia: MediaItem[];
  allFolders: Folder[];
  retentionDays: number;
  readOnly?: boolean;
  onRestoreFolder: (folder: Folder) => Promise<void> | void;
  onRestoreMedia: (media: MediaItem) => Promise<void> | void;
  onRestoreAll: () => Promise<void> | void;
  onPurgeFolder: (folder: Folder) => Promise<void> | void;
  onPurgeMedia: (media: MediaItem) => Promise<void> | void;
  onEmptyTrash: () => Promise<void> | void;
}

export function TrashView({
  trashedFolders,
  trashedMedia,
  allFolders,
  retentionDays,
  readOnly = false,
  onRestoreFolder,
  onRestoreMedia,
  onRestoreAll,
  onPurgeFolder,
  onPurgeMedia,
  onEmptyTrash,
}: TrashViewProps) {
  const [filterType, setFilterType] = useState<TrashFilterType>('all');
  const [inlineConfirmId, setInlineConfirmId] = useState<string | null>(null);
  const [emptyConfirmOpen, setEmptyConfirmOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!emptyConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busyKey !== 'empty-trash') {
        setEmptyConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [emptyConfirmOpen, busyKey]);

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of allFolders) map.set(f.id, f.name);
    for (const f of trashedFolders) map.set(f.id, f.name);
    return map;
  }, [allFolders, trashedFolders]);

  const totalCount = trashedFolders.length + trashedMedia.length;

  const rows = useMemo(() => {
    const list: (
      | { kind: 'folder'; id: string; folder: Folder; deletedAt: string }
      | { kind: 'media'; id: string; media: MediaItem; deletedAt: string }
    )[] = [];

    if (filterType === 'all' || filterType === 'folder') {
      for (const folder of trashedFolders) {
        list.push({
          kind: 'folder',
          id: `f:${folder.id}`,
          folder,
          deletedAt: folder.deletedAt || folder.updatedAt,
        });
      }
    }

    if (filterType === 'all' || filterType === 'media') {
      for (const media of trashedMedia) {
        list.push({
          kind: 'media',
          id: `m:${media.id}`,
          media,
          deletedAt: media.deletedAt || media.uploadedAt,
        });
      }
    }

    return list.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }, [filterType, trashedFolders, trashedMedia]);

  const runAction = async (key: string, fn: () => Promise<void> | void) => {
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
      setInlineConfirmId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Auto-retention Banner */}
      <div className="flex items-start gap-3 px-4 py-3.5 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]">
        <Info className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1] shrink-0 mt-0.5" />
        <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
          File &amp; folder yang dihapus disimpan sementara di Sampah selama{' '}
          <span className="font-semibold tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {retentionDays} hari
          </span>{' '}
          (mengikuti Pengaturan) sebelum dihapus secara permanen. Item di Sampah tidak dihitung ke metrik Dashboard aktif.
        </p>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter jenis item Sampah"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] self-start"
        >
          {(
            [
              ['all', `Semua (${totalCount})`],
              ['media', `File Media (${trashedMedia.length})`],
              ['folder', `Folder (${trashedFolders.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilterType(id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filterType === id
                  ? 'bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827]'
                  : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {!readOnly && totalCount > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => runAction('restore-all', onRestoreAll)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-white/5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Pulihkan Semua</span>
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => setEmptyConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Kosongkan Sampah</span>
            </button>
          </div>
        )}
      </div>

      {/* Trash Table / Empty State */}
      {rows.length === 0 ? (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-12 text-center space-y-2.5">
          <Trash2 className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] opacity-60" />
          <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
            Tidak ada file sementara di Sampah
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] max-w-md mx-auto">
            Folder atau file media yang Anda pindahkan ke Sampah akan muncul di sini dan dapat dipulihkan sebelum masa retensi berakhir.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6E8EC] dark:border-[#232329] text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                  <th className="py-3 pl-5 sm:pl-6 pr-3">Item</th>
                  <th className="py-3 px-3">Jenis</th>
                  <th className="py-3 px-3">Asal Folder</th>
                  <th className="py-3 px-3">Tanggal Dihapus</th>
                  <th className="py-3 px-3">Sisa Retensi</th>
                  <th className="py-3 pl-3 pr-5 sm:pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-[#232329] text-xs">
                {rows.map((row) => {
                  const remaining = computeRemainingRetentionDays(row.deletedAt, retentionDays);
                  const deletedDateText = new Date(row.deletedAt).toLocaleDateString('id-ID', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });
                  const isConfirming = inlineConfirmId === row.id;

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-[#F8F9FA] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3.5 pl-5 sm:pl-6 pr-3">
                        <div className="flex items-center gap-3 min-w-[210px]">
                          <div className="w-10 h-10 rounded-lg bg-[#F3F4F6] dark:bg-[#18181C] border border-[#E6E8EC] dark:border-[#232329] overflow-hidden shrink-0 flex items-center justify-center">
                            {row.kind === 'media' && (row.media.telegramFileId || row.media.thumbTelegramFileId) ? (
                              <ProtectedImage
                                photoId={row.media.id}
                                telegramFileId={row.media.telegramFileId}
                                thumbTelegramFileId={row.media.thumbTelegramFileId}
                                readSeal={row.media.readSeal}
                                assetUrl={
                                  row.media.thumbnailUrl && !row.media.thumbnailUrl.startsWith('/api/')
                                    ? row.media.thumbnailUrl
                                    : undefined
                                }
                                thumbMode
                                alt={row.media.title}
                                className="w-full h-full object-cover"
                              />
                            ) : row.kind === 'media' && (row.media.thumbnailUrl || row.media.url) ? (
                              <img
                                src={row.media.thumbnailUrl || row.media.url}
                                alt={row.media.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : row.kind === 'folder' ? (
                              <FolderOpen className="w-4 h-4 text-[#6B7280]" />
                            ) : (
                              <ImageIcon className="w-4 h-4 text-[#6B7280]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                              {row.kind === 'folder' ? row.folder.name : row.media.title}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                              {row.kind === 'folder'
                                ? `/f/${row.folder.slug}`
                                : `${row.media.dimensions} · ${row.media.sizeMb.toFixed(2)} MB`}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap text-[#6B7280] dark:text-[#A1A1AA]">
                        {row.kind === 'folder' ? 'Folder' : 'File Media'}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap text-[#6B7280] dark:text-[#A1A1AA]">
                        {row.kind === 'folder'
                          ? 'Workspace Utama'
                          : folderNameMap.get(row.media.folderId) || 'Folder Terhapus'}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-[#6B7280] dark:text-[#A1A1AA]">
                        {deletedDateText}
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          {remaining} hari tersisa
                        </span>
                      </td>

                      <td className="py-3.5 pl-3 pr-5 sm:pr-6 text-right whitespace-nowrap">
                        {readOnly ? (
                          <span className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                            Hanya baca
                          </span>
                        ) : isConfirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                runAction(row.id, () =>
                                  row.kind === 'folder'
                                    ? onPurgeFolder(row.folder)
                                    : onPurgeMedia(row.media)
                                )
                              }
                              className="px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[#BE123C] text-white hover:opacity-90 cursor-pointer"
                            >
                              Hapus Permanen
                            </button>
                            <button
                              type="button"
                              onClick={() => setInlineConfirmId(null)}
                              className="px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() =>
                                runAction(row.id, () =>
                                  row.kind === 'folder'
                                    ? onRestoreFolder(row.folder)
                                    : onRestoreMedia(row.media)
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Pulihkan</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => setInlineConfirmId(row.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] hover:opacity-90 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* In-Page Confirmation Modal for Kosongkan Sampah */}
      {emptyConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Kosongkan Sampah"
          onClick={() => busyKey !== 'empty-trash' && setEmptyConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  Kosongkan seluruh isi Sampah?
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Tindakan ini akan menghapus permanen{' '}
                  <span className="font-semibold tabular-nums">{totalCount} item</span> di Sampah dan tidak dapat dikembalikan lagi.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busyKey === 'empty-trash'}
                onClick={() => setEmptyConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyKey === 'empty-trash'}
                onClick={async () => {
                  await runAction('empty-trash', onEmptyTrash);
                  setEmptyConfirmOpen(false);
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#BE123C] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {busyKey === 'empty-trash' ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
