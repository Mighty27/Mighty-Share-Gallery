import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Check, Copy, Link2 } from 'lucide-react';
import type { ThemeMode } from '../services/workspaceService';
import type { Folder, WorkspaceSettings } from '../types';
import { StatusBadge } from './StatusBadge';

interface AnalyticsLinksViewProps {
  theme: ThemeMode;
  activeFolders: Folder[];
  settings: WorkspaceSettings;
  copiedFolderId: string | null;
  onCopyShareLink: (folder: Folder) => void;
  onOpenPublicPreview: (folder: Folder) => void;
}

export function AnalyticsLinksView({
  theme,
  activeFolders,
  settings,
  copiedFolderId,
  onCopyShareLink,
  onOpenPublicPreview,
}: AnalyticsLinksViewProps) {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#232329' : '#E6E8EC';
  const tickColor = isDark ? '#71717A' : '#6B7280';
  const visitBar = isDark ? '#71717A' : '#CBD5E1';
  const downloadBar = isDark ? '#6366F1' : '#4F46E5';

  const chartData = useMemo(
    () =>
      activeFolders.map((f) => ({
        name: f.name.length > 18 ? `${f.name.slice(0, 17)}…` : f.name,
        visits: f.visits,
        downloads: f.downloads,
      })),
    [activeFolders]
  );

  const summary = useMemo(() => {
    const publicLinks = activeFolders.filter((f) => f.status === 'public').length;
    const protectedLinks = activeFolders.filter((f) => f.status === 'protected').length;
    const totalVisits = activeFolders.reduce((s, f) => s + f.visits, 0);
    const totalDownloads = activeFolders.reduce((s, f) => s + f.downloads, 0);
    return { publicLinks, protectedLinks, totalVisits, totalDownloads };
  }, [activeFolders]);

  const domainBase = (settings.shareDomain || window.location.origin)
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">Tautan Publik Aktif</p>
          <p className="text-2xl font-semibold tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {summary.publicLinks}
          </p>
        </div>
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">Tautan Terproteksi Sandi</p>
          <p className="text-2xl font-semibold tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {summary.protectedLinks}
          </p>
        </div>
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">Total Kunjungan Tautan</p>
          <p className="text-2xl font-semibold tabular-nums text-[#111827] dark:text-[#F4F4F5]">
            {summary.totalVisits.toLocaleString('id-ID')}
          </p>
        </div>
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
          <p className="text-xs text-[#6B7280] dark:text-[#71717A]">Total Unduhan Tautan</p>
          <p className="text-2xl font-semibold tabular-nums text-[#4F46E5] dark:text-[#6366F1]">
            {summary.totalDownloads.toLocaleString('id-ID')}
          </p>
        </div>
      </div>

      {/* Bar Chart Comparison */}
      <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
            Perbandingan Kunjungan vs Unduhan per Folder
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
            Distribusi interaksi pengunjung pada setiap folder aktif
          </p>
        </div>

        {chartData.length === 0 ? (
          <div className="h-60 flex items-center justify-center text-xs text-[#6B7280] dark:text-[#71717A]">
            Belum ada folder aktif untuk ditampilkan pada grafik.
          </div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="name"
                  stroke={tickColor}
                  tick={{ fill: tickColor, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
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
                />
                <Legend
                  verticalAlign="top"
                  align="right"
                  height={28}
                  wrapperStyle={{ fontSize: '12px', color: tickColor }}
                />
                <Bar dataKey="visits" name="Kunjungan" fill={visitBar} radius={[6, 6, 0, 0]} />
                <Bar dataKey="downloads" name="Unduhan" fill={downloadBar} radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Share Link Log Table */}
      <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
            Log Tautan Berbagi
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
            Salin URL publik atau uji pratinjau halaman berbagi klien sekali klik
          </p>
        </div>

        {activeFolders.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6B7280] dark:text-[#71717A]">
            Belum ada tautan berbagi yang dibuat.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E6E8EC] dark:border-[#232329] text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                  <th className="py-3 pl-5 sm:pl-6 pr-3">Nama Folder</th>
                  <th className="py-3 px-3">URL Berbagi</th>
                  <th className="py-3 px-3">Akses</th>
                  <th className="py-3 px-3 text-right">Kunjungan</th>
                  <th className="py-3 px-3 text-right">Unduhan</th>
                  <th className="py-3 pl-3 pr-5 sm:pr-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-[#232329] text-xs">
                {activeFolders.map((folder) => (
                  <tr
                    key={folder.id}
                    className="hover:bg-[#F8F9FA] dark:hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="py-3.5 pl-5 sm:pl-6 pr-3 font-medium text-[#111827] dark:text-[#F4F4F5] whitespace-nowrap">
                      {folder.name}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#6B7280] dark:text-[#A1A1AA]">
                        <Link2 className="w-3 h-3 shrink-0" />
                        <span>
                          {domainBase}/f/{folder.slug}
                        </span>
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <StatusBadge status={folder.status} compact />
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#6B7280] dark:text-[#A1A1AA]">
                      {folder.visits.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-medium text-[#4F46E5] dark:text-[#6366F1]">
                      {folder.downloads.toLocaleString('id-ID')}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 sm:pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCopyShareLink(folder)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                        >
                          {copiedFolderId === folder.id ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedFolderId === folder.id ? 'Disalin' : 'Salin URL'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenPublicPreview(folder)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 cursor-pointer"
                        >
                          <span>Pratinjau</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
