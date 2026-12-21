import { useEffect, useState, type FormEvent } from 'react';
import { FolderPlus, ShieldCheck, X } from 'lucide-react';
import { slugifyWorkspaceName } from '../services/workspaceService';
import type { Folder, FolderStatus } from '../types';

interface FolderCreateEditModalProps {
  isOpen: boolean;
  editingFolder: Folder | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    slug: string;
    description: string;
    status: FolderStatus;
    password?: string;
  }) => Promise<void> | void;
}

export function FolderCreateEditModal({
  isOpen,
  editingFolder,
  onClose,
  onSubmit,
}: FolderCreateEditModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<FolderStatus>('protected');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (editingFolder) {
        setName(editingFolder.name);
        setSlug(editingFolder.slug);
        setSlugTouched(true);
        setDescription(editingFolder.description);
        setStatus(editingFolder.status);
        setPassword('');
      } else {
        setName('');
        setSlug('');
        setSlugTouched(false);
        setDescription('');
        setStatus('protected');
        setPassword('');
      }
      setError(null);
    }
  }, [isOpen, editingFolder]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slugTouched) {
      setSlug(val.trim() ? slugifyWorkspaceName(val) : '');
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Nama folder harus terdiri dari 2 hingga 80 karakter.');
      return;
    }

    const finalSlug = slugifyWorkspaceName(slug || cleanName);
    const needsNewPass =
      status === 'protected' && (!editingFolder || editingFolder.status !== 'protected');

    if (needsNewPass && (password.trim().length < 4 || password.trim().length > 16)) {
      setError('Kata sandi folder wajib diisi (4–16 karakter).');
      return;
    }
    if (status === 'protected' && password.trim().length > 0 && password.trim().length < 4) {
      setError('Kata sandi baru minimal 4 karakter.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name: cleanName,
        slug: finalSlug,
        description: description.trim().slice(0, 300),
        status,
        password: status === 'protected' ? password.trim() || undefined : undefined,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan folder.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editingFolder ? 'Edit Folder' : 'Buat Folder Baru'}
    >
      <div className="w-full max-w-md bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="flex items-center gap-2.5">
            <FolderPlus className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
              {editingFolder ? 'Edit Folder' : 'Buat Folder Baru'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6 space-y-4">
          <div>
            <label
              htmlFor="prd-folder-name"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
            >
              Nama Folder
            </label>
            <input
              id="prd-folder-name"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Mis. Dokumentasi Pernikahan Yogyakarta"
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
            />
          </div>

          <div>
            <label
              htmlFor="prd-folder-slug"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
            >
              Slug Tautan Publik (Otomatis)
            </label>
            <div className="flex items-center rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] overflow-hidden">
              <span className="px-3 text-xs font-mono text-[#6B7280] dark:text-[#71717A] border-r border-[#E6E8EC] dark:border-[#232329] py-2">
                /f/
              </span>
              <input
                id="prd-folder-slug"
                type="text"
                maxLength={100}
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="dokumentasi-pernikahan"
                className="flex-1 px-3 py-2 text-xs font-mono bg-transparent text-[#111827] dark:text-[#F4F4F5] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="prd-folder-desc"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
            >
              Deskripsi Singkat
            </label>
            <textarea
              id="prd-folder-desc"
              rows={2}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Catatan singkat untuk klien atau penerima tautan..."
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] resize-none focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
              Status Akses
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['public', 'Publik'],
                  ['protected', 'Kata Sandi'],
                  ['private', 'Privat'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatus(val)}
                  className={`py-2 px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    status === val
                      ? 'bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] border-[#111827] dark:border-[#F4F4F5]'
                      : 'bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#6B7280] dark:text-[#A1A1AA] border-[#E6E8EC] dark:border-[#232329]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {status === 'protected' && (
            <div>
              <label
                htmlFor="prd-folder-pass"
                className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
              >
                {editingFolder?.status === 'protected'
                  ? 'Kata Sandi Baru (kosongkan jika tetap)'
                  : 'Kata Sandi Akses (4–16 karakter)'}
              </label>
              <input
                id="prd-folder-pass"
                type="text"
                maxLength={16}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mis. senja2026"
                className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
            >
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Folder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
