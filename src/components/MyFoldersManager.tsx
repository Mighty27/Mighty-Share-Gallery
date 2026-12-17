import { useState } from 'react';
import {
  Check,
  Copy,
  FolderLock,
  FolderOpen,
  FolderPlus,
  LogIn,
  LogOut,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatBytes, type FolderItem, type UserAccount } from '../types';
import { ProtectedImage } from './ProtectedImage';

interface MyFoldersManagerProps {
  authReady: boolean;
  user: UserAccount | null;
  userToken: string | null;
  myFolders: FolderItem[];
  loading: boolean;
  copiedFolderId: string | null;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onCreateFolder: () => void;
  onEditFolder: (folder: FolderItem) => void;
  onDeleteFolder: (folder: FolderItem) => Promise<void>;
  onOpenFolder: (folder: FolderItem) => void;
  onUploadToFolder: (folder: FolderItem) => void;
  onCopyShareLink: (folder: FolderItem) => void;
}

export function MyFoldersManager({
  authReady,
  user,
  userToken,
  myFolders,
  loading,
  copiedFolderId,
  onOpenAuthModal,
  onLogout,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onOpenFolder,
  onUploadToFolder,
  onCopyShareLink,
}: MyFoldersManagerProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (!authReady) {
    return (
      <section className="max-w-3xl mx-auto px-6 py-16">
        <div className="h-56 rounded-2xl bg-zinc-200/70 animate-pulse" />
      </section>
    );
  }

  if (!user || !userToken) {
    return (
      <section className="max-w-3xl mx-auto px-6 py-16">
        <div className="bg-white border border-zinc-200 rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-800">
            <FolderLock className="w-6 h-6" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
              Manajemen Folder Berbagi Per Akun
            </h1>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Masuk atau daftar akun Firebase menggunakan Google atau email dan password untuk membuat folder pribadi Anda sendiri, mengatur kode PIN, menyalin tautan berbagi, dan mengunggah foto.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Masuk atau Daftar Akun
            </button>
          </div>
        </div>
      </section>
    );
  }

  const totalPhotos = myFolders.reduce((sum, f) => sum + f.photoCount, 0);
  const totalBytes = myFolders.reduce((sum, f) => sum + (f.totalBytes || 0), 0);
  const privateCount = myFolders.filter((f) => !f.isPublic).length;

  const handleConfirmDelete = async (folder: FolderItem) => {
    setDeletingId(folder.id);
    try {
      await onDeleteFolder(folder);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <section className="max-w-7xl mx-auto px-6 py-10 space-y-8">
      {/* Header & Account Identity */}
      <div className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-zinc-200">
        <div className="space-y-1.5">
          <p className="text-xs font-mono text-zinc-500">
            Akun Aktif: {user.name} · {user.email}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-950">
            Manajemen Folder Saya
          </h1>
          <p className="text-sm text-zinc-600 max-w-2xl">
            Hanya akun Anda yang dapat mengelola, mengubah PIN, mengunggah, atau menghapus folder di daftar ini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onCreateFolder}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            Buat Folder Baru
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar Akun
          </button>
        </div>
      </div>

      {/* Account Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 py-4 px-6 bg-white border border-zinc-200 rounded-2xl">
        <div>
          <p className="text-xs text-zinc-500">Folder Milik Saya</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-zinc-950 mt-1">
            {myFolders.length}
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Folder Terkunci PIN</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-zinc-950 mt-1">
            {privateCount}
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Total Foto Tersimpan</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-zinc-950 mt-1">
            {totalPhotos}
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Total Ukuran Arsip</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-zinc-950 mt-1">
            {formatBytes(totalBytes)}
          </p>
        </div>
      </div>

      {/* Owned Folders List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-zinc-200/70 animate-pulse" />
          ))}
        </div>
      ) : myFolders.length === 0 ? (
        <div className="py-16 px-6 text-center bg-white border border-zinc-200 rounded-2xl space-y-4">
          <p className="text-sm text-zinc-600">
            Akun Anda belum memiliki folder berbagi. Buat folder pertama untuk mulai membagikan foto publik atau berkode PIN.
          </p>
          <button
            type="button"
            onClick={onCreateFolder}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            Buat Folder Pertama
          </button>
        </div>
      ) : (
        <div className="divide-y divide-zinc-200 bg-white border border-zinc-200 rounded-2xl overflow-hidden">
          {myFolders.map((folder) => {
            const sharePath = `/?folder=${folder.slug}`;
            const isConfirming = confirmDeleteId === folder.id;

            return (
              <div
                key={folder.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div
                    onClick={() => onOpenFolder(folder)}
                    className="w-24 h-16 rounded-xl bg-zinc-100 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
                  >
                    {folder.coverPhotoId || folder.coverTelegramFileId ? (
                      <ProtectedImage
                        photoId={folder.coverPhotoId || folder.id}
                        telegramFileId={folder.coverTelegramFileId || folder.coverPhotoId}
                        alt={folder.name}
                        token={userToken}
                        requiresAuth={false}
                        className="w-full h-full object-cover"
                      />
                    ) : folder.isPublic ? (
                      <FolderOpen className="w-5 h-5 text-zinc-400" />
                    ) : (
                      <FolderLock className="w-5 h-5 text-zinc-600" />
                    )}
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2
                        onClick={() => onOpenFolder(folder)}
                        className="text-base font-semibold text-zinc-950 truncate cursor-pointer hover:underline"
                      >
                        {folder.name}
                      </h2>
                    </div>

                    <p className="text-xs font-mono tabular-nums text-zinc-500">
                      {folder.isPublic ? 'Publik' : 'Privat (PIN)'}
                      {' · '}
                      {folder.photoCount} foto
                      {' · '}
                      {formatBytes(folder.totalBytes || 0)}
                      {(folder.rawCount || 0) > 0 ? ` · ${folder.rawCount} dari RAW` : ''}
                    </p>

                    <p className="text-xs font-mono text-zinc-400 truncate">
                      Tautan: {sharePath}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUploadToFolder(folder)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Unggah
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenFolder(folder)}
                    className="px-3 py-2 text-xs font-medium text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Kelola Foto
                  </button>

                  <button
                    type="button"
                    onClick={() => onCopyShareLink(folder)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedFolderId === folder.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedFolderId === folder.id ? 'Disalin' : 'Salin Link'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditFolder(folder)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    {folder.isPublic ? 'Pengaturan' : 'Atur PIN'}
                  </button>

                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === folder.id}
                        onClick={() => handleConfirmDelete(folder)}
                        className="px-3 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {deletingId === folder.id ? 'Menghapus...' : 'Konfirmasi Hapus'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-2 text-xs text-zinc-600 hover:text-zinc-900 cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(folder.id)}
                      className="p-2 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      aria-label={`Hapus folder ${folder.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
