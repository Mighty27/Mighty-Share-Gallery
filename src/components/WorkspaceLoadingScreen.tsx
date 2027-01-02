import { AlertCircle, Check, FolderKanban, Loader2, LogOut, RefreshCw } from 'lucide-react';
import type { UserAccount } from '../types';

export type WorkspaceLoadStage = 'checking_session' | 'loading_workspace' | 'ready';

interface WorkspaceLoadingScreenProps {
  stage: WorkspaceLoadStage;
  user?: UserAccount | null;
  error?: string | null;
  onRetry?: () => void;
  onLogout?: () => void;
}

const STAGE_STEPS: { id: WorkspaceLoadStage; label: string }[] = [
  { id: 'checking_session', label: 'Memverifikasi sesi akun' },
  { id: 'loading_workspace', label: 'Memuat folder dan galeri' },
  { id: 'ready', label: 'Menyiapkan dashboard' },
];

function getStageIndex(stage: WorkspaceLoadStage): number {
  switch (stage) {
    case 'checking_session':
      return 0;
    case 'loading_workspace':
      return 1;
    case 'ready':
      return 2;
  }
}

function getStageCopy(stage: WorkspaceLoadStage): {
  title: string;
  subtitle: string;
  progress: number;
} {
  switch (stage) {
    case 'checking_session':
      return {
        title: 'Memeriksa sesi masuk',
        subtitle: 'Mengecek status autentikasi agar Anda langsung masuk ke dashboard.',
        progress: 0.34,
      };
    case 'loading_workspace':
      return {
        title: 'Memuat ruang kerja',
        subtitle: 'Menyinkronkan daftar folder, foto, dan analitik dari Cloud Firestore.',
        progress: 0.72,
      };
    case 'ready':
      return {
        title: 'Membuka dashboard',
        subtitle: 'Seluruh data siap ditampilkan.',
        progress: 1,
      };
  }
}

export function WorkspaceLoadingScreen({
  stage,
  user,
  error,
  onRetry,
  onLogout,
}: WorkspaceLoadingScreenProps) {
  const activeIdx = getStageIndex(stage);
  const { title, subtitle, progress } = getStageCopy(stage);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={!error}
      className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] flex flex-col items-center justify-center px-6 py-12"
    >
      <div className="w-full max-w-sm space-y-8">
        {/* Brand Identity + Subtle Progress Ring */}
        <div className="flex flex-col items-center text-center space-y-5">
          <div className="relative w-14 h-14 flex items-center justify-center">
            <svg
              className="absolute inset-0 w-14 h-14 -rotate-90 text-[#E6E8EC] dark:text-[#232329]"
              viewBox="0 0 56 56"
              aria-hidden="true"
            >
              <circle
                cx="28"
                cy="28"
                r="25"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
              />
              <circle
                cx="28"
                cy="28"
                r="25"
                fill="none"
                stroke={error ? '#E11D48' : '#4F46E5'}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={157.08}
                strokeDashoffset={157.08 * (1 - progress)}
                className="transition-[stroke-dashoffset] duration-300 ease-out dark:stroke-[#6366F1]"
              />
            </svg>
            <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] flex items-center justify-center text-[#111827] dark:text-[#F4F4F5]">
              {error ? (
                <AlertCircle className="w-4 h-4 text-[#BE123C] dark:text-[#FDA4AF]" />
              ) : (
                <FolderKanban className="w-4 h-4" />
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-[#6B7280] dark:text-[#71717A]">
              Mighty Share Workspace
            </p>
            <h1 className="text-lg font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
              {error
                ? 'Gagal memuat ruang kerja'
                : user?.name
                ? `Selamat datang kembali, ${user.name}`
                : title}
            </h1>
            <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
              {error ? (
                error
              ) : user?.email ? (
                <>
                  <span>{user.email}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{subtitle}</span>
                </>
              ) : (
                subtitle
              )}
            </p>
          </div>
        </div>

        {error ? (
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Coba Lagi</span>
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] hover:opacity-90 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar</span>
              </button>
            )}
          </div>
        ) : (
          /* Compositor-Only Linear Progress Track */
          <div className="space-y-4">
            <div className="h-1 w-full rounded-full bg-[#E6E8EC] dark:bg-[#232329] overflow-hidden">
              <div
                className="h-full w-full origin-left bg-[#4F46E5] dark:bg-[#6366F1] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ transform: `scaleX(${progress})` }}
              />
            </div>

            {/* Step Checklist */}
            <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] border-t border-b border-[#E6E8EC] dark:border-[#232329]">
              {STAGE_STEPS.map((step, idx) => {
                const isCompleted = idx < activeIdx || stage === 'ready';
                const isCurrent = idx === activeIdx && stage !== 'ready';

                return (
                  <div
                    key={step.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isCompleted ? (
                        <Check
                          className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#818CF8] shrink-0"
                          aria-hidden="true"
                        />
                      ) : isCurrent ? (
                        <Loader2
                          className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#818CF8] animate-spin shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          className="w-3.5 h-3.5 flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <span className="w-1 h-1 rounded-full bg-[#6B7280]/40 dark:bg-[#71717A]/50" />
                        </span>
                      )}
                      <span
                        className={`truncate ${
                          isCurrent || isCompleted
                            ? 'font-medium text-[#111827] dark:text-[#F4F4F5]'
                            : 'text-[#6B7280] dark:text-[#71717A]'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>

                    <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] shrink-0">
                      {isCompleted ? 'Selesai' : isCurrent ? 'Proses' : 'Menunggu'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
