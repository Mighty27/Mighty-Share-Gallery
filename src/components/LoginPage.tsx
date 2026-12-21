import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  ArrowRight,
  Eye,
  EyeOff,
  FolderKanban,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { DEMO_WORKSPACE_CREDENTIALS } from '../data/mockWorkspace';
import { auth, googleProvider, syncUserProfileToFirestore } from '../firebase';
import type { ThemeMode } from '../services/workspaceService';
import type { AuthSession } from '../types';

interface LoginPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onDemoLogin: (remember: boolean) => AuthSession;
  onFirebaseSuccess: (session: AuthSession) => void;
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
      return 'Email atau kata sandi tidak cocok.';
    case 'auth/email-already-in-use':
      return 'Email sudah terdaftar. Silakan masuk dengan kata sandi Anda.';
    case 'auth/weak-password':
      return 'Kata sandi minimal 6 karakter.';
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan gagal. Coba beberapa saat lagi.';
    case 'auth/operation-not-allowed':
      return 'Login Email/Password belum aktif di Firebase Console. Gunakan Akun Demo atau Masuk dengan Google.';
    case 'auth/popup-closed-by-user':
      return 'Jendela masuk Google ditutup sebelum selesai.';
    case 'auth/popup-blocked':
      return 'Pop-up login diblokir oleh browser. Izinkan pop-up untuk melanjutkan.';
    case 'auth/unauthorized-domain':
      return 'Domain ini belum terdaftar di Authorized Domains Firebase.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Gagal memverifikasi kredensial masuk.';
  }
}

export function LoginPage({
  theme,
  onToggleTheme,
  onDemoLogin,
  onFirebaseSuccess,
}: LoginPageProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = loading || googleLoading;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedId = identifier.trim();
    const trimmedPass = password.trim();

    if (!trimmedId) {
      setError('Masukkan email atau username Anda.');
      return;
    }
    if (!trimmedPass) {
      setError('Masukkan kata sandi Anda.');
      return;
    }

    // Direct Demo Workspace match
    const matchesDemoUser =
      trimmedId.toLowerCase() === DEMO_WORKSPACE_CREDENTIALS.email ||
      trimmedId.toLowerCase() === DEMO_WORKSPACE_CREDENTIALS.username;

    if (authTab === 'login' && matchesDemoUser) {
      if (trimmedPass !== DEMO_WORKSPACE_CREDENTIALS.password) {
        setError('Kata sandi akun demo salah. Gunakan password123.');
        return;
      }
      setLoading(true);
      window.setTimeout(() => {
        onDemoLogin(rememberMe);
        setLoading(false);
      }, 320);
      return;
    }

    // Real Firebase Auth flow
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedId.toLowerCase())) {
      setError(
        `Username "${trimmedId}" tidak dikenali. Gunakan alamat email valid atau akun demo (${DEMO_WORKSPACE_CREDENTIALS.email}).`
      );
      return;
    }
    if (trimmedPass.length < 6) {
      setError('Kata sandi minimal 6 karakter.');
      return;
    }

    setLoading(true);
    try {
      if (authTab === 'register') {
        const cleanName =
          displayName.trim().slice(0, 80) || trimmedId.split('@')[0] || 'Creator';
        const cred = await createUserWithEmailAndPassword(
          auth,
          trimmedId.toLowerCase(),
          trimmedPass
        );
        await updateProfile(cred.user, { displayName: cleanName });
        await syncUserProfileToFirestore(cred.user, cleanName);
        const token = await cred.user.getIdToken(true);
        onFirebaseSuccess({
          isAuthenticated: true,
          mode: 'firebase',
          user: {
            id: cred.user.uid,
            name: cleanName,
            email: (cred.user.email || trimmedId).toLowerCase(),
            role: 'admin',
          },
          token,
        });
      } else {
        const cred = await signInWithEmailAndPassword(
          auth,
          trimmedId.toLowerCase(),
          trimmedPass
        );
        await syncUserProfileToFirestore(cred.user);
        const token = await cred.user.getIdToken(true);
        const resolvedEmail = (cred.user.email || trimmedId).toLowerCase();
        const resolvedName =
          cred.user.displayName?.trim() || resolvedEmail.split('@')[0] || 'Creator';
        onFirebaseSuccess({
          isAuthenticated: true,
          mode: 'firebase',
          user: {
            id: cred.user.uid,
            name: resolvedName,
            email: resolvedEmail,
            role: 'admin',
          },
          token,
        });
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await syncUserProfileToFirestore(cred.user);
      const token = await cred.user.getIdToken(true);
      const resolvedEmail = (cred.user.email || '').toLowerCase();
      const resolvedName =
        cred.user.displayName?.trim() || resolvedEmail.split('@')[0] || 'Creator';
      onFirebaseSuccess({
        isAuthenticated: true,
        mode: 'firebase',
        user: {
          id: cred.user.uid,
          name: resolvedName,
          email: resolvedEmail,
          role: 'admin',
        },
        token,
      });
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleInstantDemo = () => {
    setError(null);
    setAuthTab('login');
    setIdentifier(DEMO_WORKSPACE_CREDENTIALS.email);
    setPassword(DEMO_WORKSPACE_CREDENTIALS.password);
    setLoading(true);
    window.setTimeout(() => {
      onDemoLogin(rememberMe);
      setLoading(false);
    }, 320);
  };

  return (
    <div className="min-h-screen flex flex-col lg:grid lg:grid-cols-12 bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5]">
      {/* Left Editorial Workspace Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-5 relative flex-col justify-between p-10 overflow-hidden border-r border-[#E6E8EC] dark:border-[#232329] bg-[#111827]">
        <img
          src="/src/assets/images/hero_bromo_dawn_1797514958027.jpg"
          alt="Pratinjau ruang kerja studio Mighty Share"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B]/95 via-[#0A0A0B]/65 to-[#0A0A0B]/50" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/20 backdrop-blur-xs flex items-center justify-center text-white">
            <FolderKanban className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">
              Mighty Share Workspace
            </p>
            <p className="text-xs text-zinc-300">Manajemen Galeri &amp; Tautan Klien</p>
          </div>
        </div>

        <div className="relative z-10 space-y-6 max-w-md">
          <div className="space-y-3">
            <h2 className="text-2xl font-semibold tracking-tight text-white [text-wrap:balance]">
              Kelola folder klien, analitik unduhan, dan arsip media dalam satu ruang kerja.
            </h2>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Pantau statistik kunjungan secara langsung, lindungi tautan berbagi dengan kata sandi, dan pulihkan berkas terhapus dari Sampah hingga 30 hari.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-5 border-t border-white/15">
            <div>
              <p className="text-xs text-zinc-400">Proteksi Akses</p>
              <p className="text-sm font-medium text-white mt-0.5">Publik &amp; Sandi</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400">Soft Delete</p>
              <p className="text-sm font-medium text-white mt-0.5 tabular-nums">Retensi 30 Hari</p>
            </div>
            <div>
              <p className="text-xs text-zinc-400">Kualitas Media</p>
              <p className="text-sm font-medium text-white mt-0.5">RAW &amp; EXIF Utuh</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Login Card Column */}
      <div className="flex-1 lg:col-span-7 flex flex-col justify-between p-5 sm:p-8 lg:p-12">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 lg:hidden">
            <div className="w-8 h-8 rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] flex items-center justify-center">
              <FolderKanban className="w-4 h-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">Mighty Share Workspace</span>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Mode Terang</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-zinc-600" />
                <span>Mode Gelap</span>
              </>
            )}
          </button>
        </div>

        <div className="w-full max-w-[420px] mx-auto my-8">
          <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs">
            <div className="space-y-1.5">
              <h1 className="text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                {authTab === 'login' ? 'Masuk ke Workspace' : 'Buat Akun Workspace'}
              </h1>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A] leading-relaxed">
                Gunakan akun demo untuk mencoba seluruh fitur dashboard atau masuk dengan Firebase Anda.
              </p>
            </div>

            {/* Auth Mode Switch */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329]">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setAuthTab('login');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authTab === 'login'
                    ? 'bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] shadow-xs'
                    : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setAuthTab('register');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  authTab === 'register'
                    ? 'bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] shadow-xs'
                    : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                }`}
              >
                Daftar Baru
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {authTab === 'register' && (
                <div>
                  <label
                    htmlFor="login-display-name"
                    className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
                  >
                    Nama Studio / Kreator
                  </label>
                  <input
                    id="login-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Mis. Studio Nusa Kreatif"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
                >
                  Email atau Username
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="demo@mightyshare.id"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5] mb-1.5"
                >
                  Kata Sandi
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authTab === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi..."
                    className="w-full px-3.5 py-2.5 pr-10 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/70 focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-[#E6E8EC] dark:border-[#232329] accent-[#4F46E5]"
                  />
                  <span>Ingat sesi saya</span>
                </label>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60 leading-relaxed"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity disabled:opacity-60 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memverifikasi...</span>
                  </>
                ) : (
                  <>
                    <span>{authTab === 'login' ? 'Masuk ke Dashboard' : 'Buat Akun & Masuk'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>

            {/* Quick Demo & Google Divider */}
            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-[#E6E8EC] dark:bg-[#232329]" />
                <span className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                  akses cepat &amp; cloud
                </span>
                <div className="flex-1 h-px bg-[#E6E8EC] dark:bg-[#232329]" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleInstantDemo}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-900/60 hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  Masuk Akun Demo
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-white dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] border border-[#E6E8EC] dark:border-[#232329] hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                  <span>{googleLoading ? 'Menghubungkan...' : 'Google Cloud'}</span>
                </button>
              </div>

              <div className="px-3.5 py-2.5 rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[11px] text-[#6B7280] dark:text-[#71717A] space-y-0.5">
                <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                  Kredensial Demo Opsional:
                </p>
                <p className="font-mono tabular-nums">
                  Email: {DEMO_WORKSPACE_CREDENTIALS.email} · Sandi:{' '}
                  {DEMO_WORKSPACE_CREDENTIALS.password}
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="text-center text-[11px] text-[#6B7280] dark:text-[#71717A]">
          Mighty Share Gallery Workspace · Tautan publik /f/:slug tetap dapat diakses klien tanpa login.
        </p>
      </div>
    </div>
  );
}
