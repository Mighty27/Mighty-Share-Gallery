import { useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, ShieldCheck, X } from 'lucide-react';
import { createFolderRecord, updateFolderRecord } from '../services/firestoreGallery';
import type { FolderItem, UserAccount } from '../types';

interface FolderFormModalProps {
  isOpen: boolean;
  user: UserAccount;
  editingFolder: FolderItem | null;
  onClose: () => void;
  onSaved: (folderId?: string) => void;
}

export function FolderFormModal({
  isOpen,
  user,
  editingFolder,
  onClose,
  onSaved,
}: FolderFormModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (editingFolder) {
        setName(editingFolder.name);
        setDescription(editingFolder.description);
        setIsPublic(editingFolder.isPublic);
        setPin('');
      } else {
        setName('');
        setDescription('');
        setIsPublic(false);
        setPin('');
      }
      setError(null);
    }
  }, [isOpen, editingFolder]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2 || name.trim().length > 80) {
      setError('Nama folder harus 2 hingga 80 karakter.');
      return;
    }

    const switchingToPrivate = editingFolder ? editingFolder.isPublic && !isPublic : !isPublic;
    if (!isPublic && (switchingToPrivate || !editingFolder) && (pin.trim().length < 4 || pin.trim().length > 12)) {
      setError('PIN folder privat harus 4 hingga 12 karakter.');
      return;
    }
    if (!isPublic && pin.trim().length > 0 && (pin.trim().length < 4 || pin.trim().length > 12)) {
      setError('PIN baru harus 4 hingga 12 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingFolder) {
        await updateFolderRecord({
          folder: editingFolder,
          name: name.trim(),
          description: description.trim(),
          isPublic,
          pin: isPublic ? '' : pin.trim(),
          ownerId: user.id,
        });
        onSaved(editingFolder.id);
      } else {
        const created = await createFolderRecord({
          name: name.trim(),
          description: description.trim(),
          isPublic,
          pin: isPublic ? '' : pin.trim(),
          ownerId: user.id,
          ownerName: user.name || user.email.split('@')[0] || 'Fotografer',
        });
        onSaved(created.id);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Gagal menyimpan folder. Pastikan Anda sudah masuk dan memiliki izin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-20 sm:pb-16 overflow-y-auto bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editingFolder ? 'Ubah Folder' : 'Buat Folder Baru'}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-6.25rem)] overflow-y-auto bg-white border border-zinc-200 rounded-2xl shadow-xl">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-zinc-100">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="w-5 h-5 text-zinc-800" />
            <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
              {editingFolder ? 'Pengaturan Folder' : 'Buat Folder Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label htmlFor="folder-name-input" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Nama Folder
            </label>
            <input
              id="folder-name-input"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Mis. Sesi Klien Bandung 2026"
              className="w-full px-3.5 py-2 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label htmlFor="folder-desc-input" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Catatan Singkat (Opsional)
            </label>
            <textarea
              id="folder-desc-input"
              rows={2}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Keterangan singkat untuk tamu atau klien..."
              className="w-full px-3.5 py-2 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600 resize-none"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-700">Akses Folder</span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                  !isPublic
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                Privat (PIN)
              </button>
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                  isPublic
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                Galeri Publik
              </button>
            </div>
          </div>

          {!isPublic && (
            <div>
              <label htmlFor="folder-pin-set" className="block text-xs font-medium text-zinc-700 mb-1.5">
                {editingFolder && !editingFolder.isPublic
                  ? 'PIN Baru (kosongkan jika tidak diubah)'
                  : 'Kode PIN Akses (4–12 karakter)'}
              </label>
              <input
                id="folder-pin-set"
                type="text"
                maxLength={12}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Contoh: 482910"
                className="w-full px-3.5 py-2 text-sm font-mono tracking-wider bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Folder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
