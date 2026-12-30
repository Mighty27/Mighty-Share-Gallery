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
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Eye,
  FolderLock,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Percent,
} from 'lucide-react';
import { buildAnalyticsSeries } from '../data/mockWorkspace';
import {
  buildRealAnalyticsSeries,
  computePeriodDelta,
  formatRelativeIndonesian,
  type ThemeMode,
} from '../services/workspaceService';
import type {
  ActivityLog,
  AnalyticsEventRecord,
  AnalyticsRange,
  Folder,
  MediaItem,
} from '../types';
import { ProtectedImage } from './ProtectedImage';
import { StatusBadge } from './StatusBadge';

interface DashboardOverviewProps {
  theme: ThemeMode;
  mode: 'demo' | 'firebase';
  activeFolders: Folder[];
  activeMedia: MediaItem[];
  activities: ActivityLog[];
  analyticsEvents: AnalyticsEventRecord[];
  copiedFolderId: string | null;
  onCopyShareLink: (folder: Folder) => void;
  onOpenFolderInMedia: (folderId: string) => void;
  onCreateFolder: () => void;
}

export function DashboardOverview({
  theme,
  mode,
  activeFolders,
  activeMedia,
  activities,
  analyticsEvents,
  copiedFolderId,
  onCopyShareLink,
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
    () => (mode === 'firebase' ? computePeriodDelta(analyticsEvents, 'visit', 7) : null),
    [mode, analyticsEvents]
  );
  const downloadDelta = useMemo(
    () => (mode === 'firebase' ? computePeriodDelta(analyticsEvents, 'download', 7) : null),
    [mode, analyticsEvents]
  );

  const chartData = useMemo(() => {
    if (mode === 'firebase') {
      return buildRealAnalyticsSeries(range, analyticsEvents);
    }
    return buildAnalyticsSeries(range, kpi.totalVisits, kpi.totalDownloads);
  }, [mode, range, analyticsEvents, kpi.totalVisits, kpi.totalDownloads]);

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#232329' : '#E6E8EC';
  const tickColor = isDark ? '#71717A' : '#6B7280';
  const visitStroke = isDark ? '#A1A1AA' : '#6B7280';
  const downloadStroke = isDark ? '#6366F1' : '#4F46E5';

  const folderMediaCounts = useMemo(() => {
    const counts = new Map<string, { count: number; cover?: string; coverItem?: MediaItem }>();
    for (const m of activeMedia) {
      const prev = counts.get(m.folderId) || { count: 0 };
      counts.set(m.folderId, {
        count: prev.count + 1,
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
            {mode === 'firebase'
              ? visitDelta?.percentText || 'Menunggu kunjungan tautan publik'
              : 'Data simulasi workspace demo'}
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
            {mode === 'firebase'
              ? downloadDelta?.percentText || 'Menunggu unduhan resolusi penuh'
              : 'Data simulasi workspace demo'}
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
                {mode === 'firebase'
                  ? 'Data nyata dari seluruh tautan berbagi folder aktif'
                  : 'Tren simulasi seluruh folder aktif (mode demo)'}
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

      {/* Created Folders Table */}
      <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div>
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
              Daftar Folder yang Dibuat
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
              Ringkasan folder aktif beserta tautan berbagi dan statistik unduhan
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateFolder}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Folder Baru</span>
          </button>
        </div>

        {activeFolders.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
              Belum ada folder aktif. Buat folder pertama untuk mulai membagikan galeri media.
            </p>
            <button
              type="button"
              onClick={onCreateFolder}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Folder Baru</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6E8EC] dark:border-[#232329] text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                  <th className="py-3 pl-5 sm:pl-6 pr-3">Folder</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">File</th>
                  <th className="py-3 px-3 text-right">Kunjungan</th>
                  <th className="py-3 px-3 text-right">Unduhan</th>
                  <th className="py-3 pl-3 pr-5 sm:pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-[#232329] text-xs">
                {activeFolders.map((folder) => {
                  const mediaStats = folderMediaCounts.get(folder.id);
                  const fileCount =
                    mediaStats?.count ?? folder.firestorePhotoCount ?? 0;
                  const coverItem = mediaStats?.coverItem;
                  const thumbUrl = folder.coverUrl || mediaStats?.cover;

                  return (
                    <tr
                      key={folder.id}
                      className="hover:bg-[#F8F9FA] dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 pl-5 sm:pl-6 pr-3">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-9 h-9 rounded-lg bg-[#F3F4F6] dark:bg-[#1E1E24] border border-[#E6E8EC] dark:border-[#232329] overflow-hidden shrink-0 flex items-center justify-center">
                            {folder.coverTelegramFileId || coverItem?.telegramFileId || coverItem?.thumbTelegramFileId ? (
                              <ProtectedImage
                                photoId={coverItem?.id || folder.id}
                                telegramFileId={coverItem?.telegramFileId || folder.coverTelegramFileId}
                                thumbTelegramFileId={coverItem?.thumbTelegramFileId || folder.coverTelegramFileId}
                                thumbMode
                                alt={folder.name}
                                className="w-full h-full object-cover"
                              />
                            ) : thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={folder.name}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : folder.status === 'public' ? (
                              <ImageIcon className="w-4 h-4 text-[#6B7280]" />
                            ) : (
                              <FolderLock className="w-4 h-4 text-[#6B7280]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenFolderInMedia(folder.id)}
                              className="font-medium text-[#111827] dark:text-[#F4F4F5] hover:underline truncate block text-left cursor-pointer"
                            >
                              {folder.name}
                            </button>
                            <p className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] truncate">
                              /f/{folder.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge status={folder.status} compact />
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                        {fileCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B7280] dark:text-[#A1A1AA]">
                        {folder.visits.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#4F46E5] dark:text-[#6366F1]">
                        {folder.downloads.toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 pl-3 pr-5 sm:pr-6 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onCopyShareLink(folder)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] whitespace-nowrap cursor-pointer"
                          >
                            {copiedFolderId === folder.id ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedFolderId === folder.id ? 'Disalin' : 'Salin'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenFolderInMedia(folder.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 whitespace-nowrap cursor-pointer"
                          >
                            <span>Buka</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
