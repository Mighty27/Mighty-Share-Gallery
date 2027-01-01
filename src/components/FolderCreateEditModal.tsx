import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, FolderPlus, ShieldCheck, X } from 'lucide-react';
import { slugifyWorkspaceName } from '../services/workspaceService';
import type { Folder, FolderStatus } from '../types';

interface FolderCreateEditModalProps {
  isOpen: boolean;
  mode: 'demo' | 'firebase';
  editingFolder: Folder | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    slug: string;
    description: string;
    status: FolderStatus;
    password?: string;
    expiresAt?: string | null;
  }) => Promise<void> | void;
}

function isoToDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function FolderCreateEditModal({
  isOpen,
  mode,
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
  const [showPassword, setShowPassword] = useState(false);
  const [expiryDate, setExpiryDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSlugLocked = Boolean(editingFolder && mode === 'firebase');

  useEffect(() => {
    if (isOpen) {
      if (editingFolder) {
        setName(editingFolder.name);
        setSlug(editingFolder.slug);
        setSlugTouched(true);
        setDescription(editingFolder.description);
        setStatus(editingFolder.status);
        setPassword('');
        setExpiryDate(isoToDateInput(editingFolder.expiresAt));
      } else {
        setName('');
        setSlug('');
        setSlugTouched(false);
        setDescription('');
        setStatus('protected');
        setPassword('');
        setExpiryDate('');
      }
      setError(null);
    }
  }, [isOpen, editingFolder]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slugTouched && !isSlugLocked) {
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

    const finalSlug = isSlugLocked
      ? editingFolder!.slug
      : slugifyWorkspaceName(slug || cleanName);
    const needsNewPass =
      status === 'protected' && (!editingFolder || editingFolder.status !== 'protected');

    if (needsNewPass && !/^\d{4,16}$/.test(password.trim())) {
      setError('PIN akses folder wajib berupa angka 4–16 digit.');
      return;
    }
    if (
      status === 'protected' &&
      password.trim().length > 0 &&
      !/^\d{4,16}$/.test(password.trim())
    ) {
      setError('PIN akses baru wajib berupa angka 4–16 digit.');
      return;
    }

    const expiresAt = expiryDate
      ? new Date(`${expiryDate}T23:59:59.999Z`).toISOString()
      : null;

    setSubmitting(true);
    try {
      await onSubmit({
        name: cleanName,
        slug: finalSlug,
        description: description.trim().slice(0, 300),
        status,
        password: status === 'protected' ? password.trim() || undefined : undefined,
        expiresAt,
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
      onClick={() => !submitting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden"
      >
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
            disabled={submitting}
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="p-6 space-y-4 overflow-y-auto">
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
              Slug Tautan Publik {isSlugLocked ? '(Tetap)' : '(Otomatis)'}
            </label>
            <div className="flex items-center rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] overflow-hidden">
              <span className="px-3 text-xs font-mono text-[#6B7280] dark:text-[#71717A] border-r border-[#E6E8EC] dark:border-[#232329] py-2">
                /f/
              </span>
              <input
                id="prd-folder-slug"
                type="text"
                maxLength={100}
                readOnly={isSlugLocked}
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
                placeholder="dokumentasi-pernikahan"
                className={`flex-1 px-3 py-2 text-xs font-mono bg-transparent text-[#111827] dark:text-[#F4F4F5] focus:outline-none ${
                  isSlugLocked ? 'opacity-60 cursor-not-allowed' : ''
                }`}
              />
            </div>
            {isSlugLocked && (
              <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mt-1">
                Slug tautan cloud dikunci agar link yang sudah dibagikan ke klien tidak rusak.
              </p>
            )}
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
                  ? 'PIN Angka Baru (kosongkan jika tetap)'
                  : 'Kata Sandi Angka / PIN (4–16 digit)'}
              </label>
              <div className="relative">
                <input
                  id="prd-folder-pass"
                  type={showPassword ? 'tel' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  maxLength={16}
                  value={password}
                  onChange={(e) => setPassword(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  placeholder="Mis. 202608"
                  className="w-full px-3.5 py-2 pr-10 text-sm font-mono tabular-nums rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#6B7280] hover:text-[#111827] dark:hover:text-[#F4F4F5] cursor-pointer"
                  aria-label={showPassword ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="prd-folder-expiry"
                className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
              >
                Batas Kedaluwarsa Tautan (Opsional)
              </label>
              {expiryDate && (
                <button
                  type="button"
                  onClick={() => setExpiryDate('')}
                  className="text-[11px] text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                >
                  Hapus batas
                </button>
              )}
            </div>
            <input
              id="prd-folder-expiry"
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
            />
          </div>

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
              disabled={submitting}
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
