import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChevronRight,
  Download,
  Eye,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Percent,
} from 'lucide-react';
import {
  buildRealAnalyticsSeries,
  computePeriodDelta,
  formatRelativeIndonesian,
  type ThemeMode,
} from '../services/workspaceService';
import {
  formatBytes,
  type ActivityLog,
  type AnalyticsEventRecord,
  type AnalyticsRange,
  type Folder,
  type MediaItem,
} from '../types';
import { ProtectedImage } from './ProtectedImage';

interface DashboardOverviewProps {
  theme: ThemeMode;
  activeFolders: Folder[];
  activeMedia: MediaItem[];
  activities: ActivityLog[];
  analyticsEvents: AnalyticsEventRecord[];
  workspaceReadSeal?: string | null;
  sourceReadSeals?: Record<string, string | null>;
  readOnly?: boolean;
  copiedFolderId?: string | null;
  onCopyShareLink?: (folder: Folder) => void;
  onOpenFolderInMedia: (folderId: string) => void;
  onCreateFolder: () => void;
}

function formatShortIndonesianDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function DashboardOverview({
  theme,
  activeFolders,
  activeMedia,
  activities,
  analyticsEvents,
  workspaceReadSeal,
  sourceReadSeals,
  readOnly = false,
  onOpenFolderInMedia,
  onCreateFolder,
}: DashboardOverviewProps) {
  const [range, setRange] = useState<AnalyticsRange>('7d');

  const kpi = useMemo(() => {
    const totalVisits = activeFolders.reduce((acc, f) => acc + f.visits, 0);
    const totalDownloads = activeFolders.reduce((acc, f) => acc + f.downloads, 0);
    const publicCount = activeFolders.filter((f) => f.status === 'public').length;
    const restrictedCount = activeFolders.length - publicCount;
    const ratio = totalVisits > 0 ? ((totalDownloads / totalVisits) * 100).toFixed(1) : '0.0';
    return {
      totalVisits,
      totalDownloads,
      totalFolders: activeFolders.length,
      publicCount,
      restrictedCount,
      ratio,
    };
  }, [activeFolders]);

  const visitDelta = useMemo(
    () => computePeriodDelta(analyticsEvents, 'visit', 7),
    [analyticsEvents]
  );
  const downloadDelta = useMemo(
    () => computePeriodDelta(analyticsEvents, 'download', 7),
    [analyticsEvents]
  );

  const chartData = useMemo(
    () => buildRealAnalyticsSeries(range, analyticsEvents),
    [range, analyticsEvents]
  );

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#232329' : '#E6E8EC';
  const tickColor = isDark ? '#71717A' : '#6B7280';
  const visitStroke = isDark ? '#A1A1AA' : '#6B7280';
  const downloadStroke = isDark ? '#6366F1' : '#4F46E5';

  const folderMediaCounts = useMemo(() => {
    const counts = new Map<
      string,
      { count: number; totalBytes: number; cover?: string; coverItem?: MediaItem }
    >();
    for (const m of activeMedia) {
      const prev = counts.get(m.folderId) || { count: 0, totalBytes: 0 };
      counts.set(m.folderId, {
        count: prev.count + 1,
        totalBytes: prev.totalBytes + Math.round((m.sizeMb || 0) * 1024 * 1024),
        cover: prev.cover || m.thumbnailUrl || m.url,
        coverItem: prev.coverItem || m,
      });
    }
    return counts;
  }, [activeMedia]);

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards (Active items only, excluding Trash) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#71717A]">
            <span>Total Kunjungan</span>
            <Eye className="w-4 h-4" />
          </div>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {kpi.totalVisits.toLocaleString('id-ID')}
          </p>
          <p className="text-xs tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {visitDelta?.percentText || 'Menunggu kunjungan tautan publik'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#71717A]">
            <span>Total Unduhan</span>
            <Download className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
          </div>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-[#4F46E5] dark:text-[#6366F1]">
            {kpi.totalDownloads.toLocaleString('id-ID')}
          </p>
          <p className="text-xs tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {downloadDelta?.percentText || 'Menunggu unduhan resolusi penuh'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#71717A]">
            <span>Total Folder Aktif</span>
            <FolderOpen className="w-4 h-4" />
          </div>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {kpi.totalFolders}
          </p>
          <p className="text-xs tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {kpi.publicCount} publik · {kpi.restrictedCount} privat/sandi
          </p>
        </div>

        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#71717A]">
            <span>Rasio Unduh</span>
            <Percent className="w-4 h-4" />
          </div>
          <p className="text-2xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {kpi.ratio}%
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
            Konversi pengunjung ke unduhan
          </p>
        </div>
      </div>

      {/* Main Chart + Recent Activity Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Interactive AreaChart */}
        <div className="xl:col-span-8 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5">
            <div>
              <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                Total Unduhan &amp; Kunjungan
              </h2>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
                Data nyata dari seluruh tautan berbagi folder aktif
              </p>
            </div>

            <div
              role="group"
              aria-label="Rentang waktu grafik"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329]"
            >
              {(
                [
                  ['7d', '7 Hari'],
                  ['30d', '30 Hari'],
                  ['12m', '12 Bulan'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRange(id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    range === id
                      ? 'bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] shadow-xs'
                      : 'text-[#6B7280] dark:text-[#71717A] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dlGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={downloadStroke} stopOpacity={0.28} />
                    <stop offset="95%" stopColor={downloadStroke} stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="visitGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={visitStroke} stopOpacity={0.14} />
                    <stop offset="95%" stopColor={visitStroke} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke={tickColor}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  stroke={tickColor}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? '#121215' : '#FFFFFF',
                    borderColor: isDark ? '#232329' : '#E6E8EC',
                    borderRadius: '10px',
                    color: isDark ? '#F4F4F5' : '#111827',
                    fontSize: '12px',
                  }}
                  itemStyle={{ fontVariantNumeric: 'tabular-nums' }}
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  height={28}
                  wrapperStyle={{ fontSize: '12px', color: tickColor }}
                />
                <Area
                  type="monotone"
                  dataKey="visits"
                  name="Kunjungan"
                  stroke={visitStroke}
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#visitGradient)"
                />
                <Area
                  type="monotone"
                  dataKey="downloads"
                  name="Unduhan"
                  stroke={downloadStroke}
                  strokeWidth={2.25}
                  fillOpacity={1}
                  fill="url(#dlGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Activity Feed */}
        <div className="xl:col-span-4 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#E6E8EC] dark:border-[#232329]">
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
              Aktivitas Terbaru
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
              {Math.min(activities.length, 6)} kejadian
            </span>
          </div>

          {activities.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-center">
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Belum ada aktivitas tercatat di workspace ini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] mt-1">
              {activities.slice(0, 6).map((act) => (
                <div key={act.id} className="py-3 space-y-1">
                  <p className="text-xs text-[#111827] dark:text-[#F4F4F5] leading-relaxed">
                    {act.message}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                    {formatRelativeIndonesian(act.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Minimalist Interactive Folder List */}
      <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 flex items-center justify-between gap-3 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] truncate">
                Daftar Folder
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] shrink-0">
                · {activeFolders.length}
              </span>
            </div>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5 truncate">
              Ketuk folder untuk langsung membuka isi fotonya
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={onCreateFolder}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folder Baru</span>
            </button>
          )}
        </div>

        {activeFolders.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
              {readOnly
                ? 'Belum ada folder aktif di workspace ini.'
                : 'Belum ada folder aktif. Buat folder pertama untuk mulai membagikan galeri media.'}
            </p>
            {!readOnly && (
              <button
                type="button"
                onClick={onCreateFolder}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Folder Baru</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329]">
            {activeFolders.map((folder) => {
              const mediaStats = folderMediaCounts.get(folder.id);
              const fileCount = mediaStats?.count ?? folder.firestorePhotoCount ?? 0;
              const folderBytes =
                mediaStats && mediaStats.totalBytes > 0
                  ? mediaStats.totalBytes
                  : folder.firestoreBytes ?? 0;
              const coverItem = mediaStats?.coverItem;
              const thumbUrl = folder.coverUrl || mediaStats?.cover;

              const statusMeta =
                folder.status === 'public'
                  ? {
                      label: 'Publik',
                      icon: Globe,
                      className: 'text-emerald-600 dark:text-emerald-400',
                    }
                  : folder.status === 'protected'
                  ? {
                      label: 'Sandi',
                      icon: KeyRound,
                      className: 'text-amber-600 dark:text-amber-400',
                    }
                  : {
                      label: 'Privat',
                      icon: Lock,
                      className: 'text-[#6B7280] dark:text-[#A1A1AA]',
                    };
              const StatusIcon = statusMeta.icon;

              const createdDateText = formatShortIndonesianDate(folder.createdAt);

              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => onOpenFolderInMedia(folder.id)}
                  aria-label={`Buka folder ${folder.name}`}
                  className="w-full flex items-center gap-3 px-4 sm:px-6 py-3.5 text-left hover:bg-[#F8F9FA] dark:hover:bg-white/[0.025] transition-colors cursor-pointer group"
                >
                  {/* Thumbnail */}
                  <div className="w-11 h-11 rounded-xl bg-[#F3F4F6] dark:bg-[#1E1E24] border border-[#E6E8EC] dark:border-[#232329] overflow-hidden shrink-0 flex items-center justify-center">
                    {folder.coverTelegramFileId ||
                    coverItem?.telegramFileId ||
                    coverItem?.thumbTelegramFileId ? (
                      <ProtectedImage
                        photoId={coverItem?.id || folder.id}
                        telegramFileId={
                          coverItem?.telegramFileId || folder.coverTelegramFileId
                        }
                        thumbTelegramFileId={
                          coverItem?.thumbTelegramFileId || folder.coverTelegramFileId
                        }
                        readSeal={
                          coverItem
                            ? coverItem.readSeal ?? null
                            : folder.sourceWorkspaceId &&
                              sourceReadSeals &&
                              Object.prototype.hasOwnProperty.call(
                                sourceReadSeals,
                                folder.sourceWorkspaceId
                              )
                            ? sourceReadSeals[folder.sourceWorkspaceId]
                            : workspaceReadSeal
                        }
                        thumbMode
                        alt={folder.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={folder.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : folder.status === 'public' ? (
                      <ImageIcon className="w-4 h-4 text-[#6B7280]" />
                    ) : (
                      <FolderLock className="w-4 h-4 text-[#6B7280]" />
                    )}
                  </div>

                  {/* Title + Status + Metrics + Created Date */}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] group-hover:text-[#4F46E5] dark:group-hover:text-[#818CF8] truncate transition-colors">
                        {folder.name}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${statusMeta.className}`}
                      >
                        <StatusIcon className="w-3 h-3 shrink-0" />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>

                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                      {fileCount} file
                      {folderBytes > 0 ? ` · ${formatBytes(folderBytes)}` : ''}
                      {` · ${folder.visits.toLocaleString('id-ID')} lihat`}
                      {` · ${folder.downloads.toLocaleString('id-ID')} unduh`}
                    </p>

                    {createdDateText && (
                      <p className="text-[11px] font-mono tabular-nums text-[#6B7280]/80 dark:text-[#71717A]/80 truncate">
                        Dibuat {createdDateText}
                      </p>
                    )}
                  </div>

                  <ChevronRight className="w-4 h-4 shrink-0 text-[#6B7280] dark:text-[#71717A] opacity-45 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
