import { Globe, KeyRound, Lock } from 'lucide-react';
import type { FolderStatus } from '../types';

interface StatusBadgeProps {
  status: FolderStatus;
  compact?: boolean;
}

export function StatusBadge({ status, compact = false }: StatusBadgeProps) {
  if (status === 'public') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap bg-[#ECFDF5] text-[#047857] dark:bg-[#022C22] dark:text-[#6EE7B7] border border-emerald-200/70 dark:border-emerald-900/60">
        <Globe className="w-3 h-3 shrink-0" />
        <span>Publik</span>
      </span>
    );
  }

  if (status === 'protected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03] dark:text-[#FCD34D] border border-amber-200/70 dark:border-amber-900/60">
        <KeyRound className="w-3 h-3 shrink-0" />
        <span>{compact ? 'Sandi' : 'Kata Sandi'}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap bg-[#F3F4F6] text-[#4B5563] dark:bg-[#27272A] dark:text-[#D4D4D8] border border-zinc-200/80 dark:border-zinc-700/70">
      <Lock className="w-3 h-3 shrink-0" />
      <span>Privat</span>
    </span>
  );
}
