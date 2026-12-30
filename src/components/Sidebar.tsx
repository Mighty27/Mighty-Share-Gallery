import {
  BarChart3,
  FileImage,
  FolderKanban,
  FolderOpen,
  Images,
  LayoutDashboard,
  LogOut,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { AuthSession, DashboardModule, WorkspaceSettings } from '../types';

interface SidebarProps {
  activeModule: DashboardModule;
  onSelectModule: (mod: DashboardModule) => void;
  session: AuthSession;
  settings: WorkspaceSettings;
  activeFolderCount: number;
  activeMediaCount: number;
  trashCount: number;
  usedStorageMb: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}

export function Sidebar({
  activeModule,
  onSelectModule,
  session,
  settings,
  activeFolderCount,
  activeMediaCount,
  trashCount,
  usedStorageMb,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: SidebarProps) {
  const limitMb = Math.max(100, settings.storageLimitMb || 5120);
  const pct = Math.min(100, Math.round((usedStorageMb / limitMb) * 100));

  const mainNav: {
    id: DashboardModule;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'folders', label: 'Manajemen Folder', icon: FolderOpen, count: activeFolderCount },
    { id: 'media', label: 'Galeri Media', icon: Images, count: activeMediaCount },
    { id: 'converter', label: 'Konverter RAW', icon: FileImage },
  ];

  const systemNav: {
    id: DashboardModule;
    label: string;
    icon: typeof BarChart3;
    badge?: number;
    badgeTone?: 'rose';
  }[] = [
    { id: 'analytics', label: 'Analitik & Tautan', icon: BarChart3 },
    {
      id: 'trash',
      label: 'Sampah',
      icon: Trash2,
      badge: trashCount,
      badgeTone: trashCount > 0 ? 'rose' : undefined,
    },
    { id: 'settings', label: 'Pengaturan', icon: Settings },
  ];

  const handleNavClick = (mod: DashboardModule) => {
    onSelectModule(mod);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#121215] border-r border-[#E6E8EC] dark:border-[#232329]">
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between gap-3 border-b border-[#E6E8EC] dark:border-[#232329] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] flex items-center justify-center shrink-0">
            <FolderKanban className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] truncate">
              Mighty Share
            </p>
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
              Workspace
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
          aria-label="Tutup navigasi"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Groups */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
            Utama
          </p>
          {mainNav.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'text-[#6B7280] dark:text-[#A1A1AA] hover:bg-[#F8F9FA] dark:hover:bg-white/5 hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
            Sistem
          </p>
          {systemNav.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'text-[#6B7280] dark:text-[#A1A1AA] hover:bg-[#F8F9FA] dark:hover:bg-white/5 hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums ${
                      item.badgeTone === 'rose'
                        ? 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF]'
                        : 'text-[#6B7280] dark:text-[#71717A]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer Storage Quota + Workspace Profile + Logout */}
      <div className="p-4 border-t border-[#E6E8EC] dark:border-[#232329] space-y-4 shrink-0">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#6B7280] dark:text-[#71717A]">Kuota Penyimpanan</span>
            <span className="font-mono tabular-nums font-medium text-[#111827] dark:text-[#F4F4F5]">
              {pct}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#F3F4F6] dark:bg-[#232329] overflow-hidden">
            <div
              className="h-full bg-[#4F46E5] dark:bg-[#6366F1] transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {usedStorageMb.toFixed(1)} MB / {(limitMb / 1024).toFixed(1)} GB
          </p>
        </div>

        <div className="pt-3 border-t border-[#E6E8EC] dark:border-[#232329] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
              {settings.workspaceName || session.user?.name || 'Workspace'}
            </p>
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
              {session.user?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Keluar dari Dashboard"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Collapsible Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
