import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import type { FolderItem } from '../types';

interface PinGateModalProps {
  folder: FolderItem | null;
  onClose: () => void;
  onUnlocked: (folderId: string, token: string) => void;
}

export function PinGateModal({ folder, onClose, onUnlocked }: PinGateModalProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!folder) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError('Masukkan kode PIN folder terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const resp = await fetch(`/api/folders/${encodeURIComponent(folder.id)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pin.trim() }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setError(data.error || 'PIN folder tidak cocok.');
        return;
      }
      setPin('');
      onUnlocked(folder.id, data.token);
    } catch {
      setError('Gagal menghubungi server untuk memverifikasi PIN.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Buka folder ${folder.name}`}
    >
      <div className="w-full max-w-md bg-white border border-zinc-200 rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-zinc-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-800 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
                {folder.name}
              </h2>
              <p className="text-xs text-zinc-500 font-mono tabular-nums mt-0.5">
                Folder Privat · {folder.photoCount} foto
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Tutup dialog PIN"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <p className="text-sm text-zinc-600 leading-relaxed">
            Masukkan kode PIN khusus yang dibagikan fotografer. Sesi akses ini hanya berlaku untuk foto di dalam folder{' '}
            <span className="font-medium text-zinc-900">{folder.name}</span>.
          </p>

          <div>
            <label htmlFor="folder-pin-input" className="block text-xs font-medium text-zinc-700 mb-2">
              Kode PIN Folder
            </label>
            <div className="relative">
              <input
                id="folder-pin-input"
                type={showPin ? 'text' : 'password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                autoFocus
                placeholder="Masukkan PIN..."
                className="w-full px-3.5 py-2.5 pr-10 text-sm font-mono tracking-widest bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 text-zinc-900"
              />
              <button
                type="button"
                onClick={() => setShowPin((s) => !s)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                aria-label={showPin ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
              >
                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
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
              {submitting ? 'Memverifikasi...' : 'Buka Folder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
