import { FolderKanban } from 'lucide-react';

export function LandingLoadingScreen() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="min-h-screen w-full bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] flex flex-col items-center justify-center px-6 py-12"
    >
      <div className="w-full max-w-xs flex flex-col items-center text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] shadow-xs flex items-center justify-center text-[#111827] dark:text-[#F4F4F5]">
          <FolderKanban className="w-5 h-5" />
        </div>

        <div className="space-y-1">
          <p className="text-sm font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
            Mighty Share
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
            Memuat halaman galeri...
          </p>
        </div>

        <div className="w-36 h-1 rounded-full bg-[#E6E8EC] dark:bg-[#232329] overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-[#111827] dark:bg-[#F4F4F5] animate-[pulse_1.2s_ease-in-out_infinite] mx-auto" />
        </div>
      </div>
    </div>
  );
}
