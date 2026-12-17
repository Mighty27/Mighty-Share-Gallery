import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Eye, EyeOff, Mail, ShieldCheck, X } from 'lucide-react';
import { auth, googleProvider, syncUserProfileToFirestore } from '../firebase';
import type { UserAccount } from '../types';

interface AdminAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (userToken: string, user: UserAccount) => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau password salah.';
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk atau gunakan Google.';
    case 'auth/weak-password':
      return 'Password terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan gagal. Coba beberapa saat lagi.';
    case 'auth/operation-not-allowed':
      return 'Metode Email/Password belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password). Gunakan tombol Masuk dengan Google atau aktifkan di Firebase Console.';
    case 'auth/popup-closed-by-user':
      return 'Jendela masuk Google ditutup sebelum selesai.';
    case 'auth/popup-blocked':
      return 'Pop-up login diblokir oleh browser. Izinkan pop-up untuk melanjutkan.';
    case 'auth/unauthorized-domain':
      return 'Domain ini belum terdaftar di Authorized Domains pada Firebase Authentication.';
    default:
      if (err instanceof Error && err.message) {
        return err.message;
      }
      return 'Gagal melakukan autentikasi dengan Firebase.';
  }
}

export function AdminAccessModal({
  isOpen,
  onClose,
  onSuccess,
}: AdminAccessModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const busy = submitting || googleSubmitting;

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await syncUserProfileToFirestore(cred.user);
      const token = await cred.user.getIdToken(true);
      const resolvedEmail = (cred.user.email || '').toLowerCase();
      const resolvedName =
        cred.user.displayName?.trim() || resolvedEmail.split('@')[0] || 'Pengguna';

      onSuccess(token, {
        id: cred.user.uid,
        email: resolvedEmail,
        name: resolvedName,
      });
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = name.trim().slice(0, 80);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Masukkan alamat email yang valid.');
      return;
    }
    if (mode === 'register' && cleanName.length > 0 && cleanName.length < 2) {
      setError('Nama minimal 2 karakter.');
      return;
    }
    if (password.trim().length < 6) {
      setError('Password minimal 6 karakter.');
      return;
    }
    if (mode === 'register' && password.trim() !== confirmPassword.trim()) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password.trim());
        const resolvedName = cleanName || normalizedEmail.split('@')[0] || 'Pengguna';
        await updateProfile(cred.user, { displayName: resolvedName });
        await syncUserProfileToFirestore(cred.user, resolvedName);
        const token = await cred.user.getIdToken(true);

        setPassword('');
        setConfirmPassword('');
        onSuccess(token, {
          id: cred.user.uid,
          email: normalizedEmail,
          name: resolvedName,
        });
      } else {
        const cred = await signInWithEmailAndPassword(auth, normalizedEmail, password.trim());
        await syncUserProfileToFirestore(cred.user);
        const token = await cred.user.getIdToken(true);
        const resolvedName =
          cred.user.displayName?.trim() || normalizedEmail.split('@')[0] || 'Pengguna';

        setPassword('');
        setConfirmPassword('');
        onSuccess(token, {
          id: cred.user.uid,
          email: normalizedEmail,
          name: resolvedName,
        });
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-20 sm:pb-16 overflow-y-auto bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Masuk atau Daftar Akun Uploader"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-6.25rem)] overflow-y-auto bg-white border border-zinc-200 rounded-2xl shadow-xl">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-zinc-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-900 shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
                {mode === 'login' ? 'Masuk Akun Uploader' : 'Daftar Akun Baru'}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Autentikasi Firebase untuk mengelola folder berbagi dan unggahan foto Anda.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-2 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-5 space-y-4">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-50 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            {googleSubmitting ? 'Menghubungkan Google...' : 'Lanjutkan dengan Google'}
          </button>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-zinc-200" />
            <span className="text-[11px] text-zinc-400">atau gunakan email</span>
            <div className="flex-1 h-px bg-zinc-200" />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-lg">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-zinc-950 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Daftar Akun Baru
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 pt-4 space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="uploader-name-input" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Nama / Studio
              </label>
              <input
                id="uploader-name-input"
                type="text"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Mis. Studio Raka"
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          )}

          <div>
            <label htmlFor="uploader-email-input" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Email
            </label>
            <input
              id="uploader-email-input"
              type="email"
              maxLength={160}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
              autoComplete="email"
              placeholder="nama@email.com"
              className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label htmlFor="uploader-password-input" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="uploader-password-input"
                type={showPassword ? 'text' : 'password'}
                maxLength={64}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                placeholder="Minimal 6 karakter..."
                className="w-full px-3.5 py-2.5 pr-10 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <div>
              <label htmlFor="uploader-password-confirm" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Konfirmasi Password
              </label>
              <input
                id="uploader-password-confirm"
                type={showPassword ? 'text' : 'password'}
                maxLength={64}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Ulangi password..."
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3.5 py-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg leading-relaxed"
            >
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting
                ? 'Memproses...'
                : mode === 'register'
                ? 'Buat Akun'
                : 'Masuk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
