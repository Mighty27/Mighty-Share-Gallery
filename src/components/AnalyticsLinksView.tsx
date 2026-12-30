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
import { ArrowUpRight, Check, Copy, Heart, Link2, QrCode, Trash2 } from 'lucide-react';
import { formatRelativeIndonesian, type ThemeMode } from '../services/workspaceService';
import type { Folder, ProofingSelection, WorkspaceSettings } from '../types';
import { StatusBadge } from './StatusBadge';

interface AnalyticsLinksViewProps {
  theme: ThemeMode;
  activeFolders: Folder[];
  proofingSelections: ProofingSelection[];
  settings: WorkspaceSettings;
  copiedFolderId: string | null;
  onCopyShareLink: (folder: Folder) => void;
  onOpenQrCode: (folder: Folder) => void;
  onOpenPublicPreview: (folder: Folder) => void;
  onDeleteProofingSelection: (selection: ProofingSelection) => void;
}

export function AnalyticsLinksView({
  theme,
  activeFolders,
  proofingSelections,
  settings,
  copiedFolderId,
  onCopyShareLink,
  onOpenQrCode,
  onOpenPublicPreview,
  onDeleteProofingSelection,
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

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of activeFolders) map.set(f.id, f.name);
    return map;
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
            Salin URL publik, tampilkan QR Code, atau uji pratinjau halaman berbagi klien sekali klik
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
                          onClick={() => onOpenQrCode(folder)}
                          className="p-1.5 rounded-md border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-white/5 text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
                          title="Tampilkan QR Code"
                          aria-label={`QR Code ${folder.name}`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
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

      {/* Client Proofing Selections Inbox */}
      <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div>
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] inline-flex items-center gap-2">
              <Heart className="w-4 h-4 text-rose-500" />
              <span>Pilihan Favorit Klien (Client Proofing)</span>
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
              Daftar foto yang ditandai klien melalui halaman berbagi publik untuk editing atau cetak
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {proofingSelections.length} kiriman
          </span>
        </div>

        {proofingSelections.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6B7280] dark:text-[#71717A]">
            Belum ada seleksi favorit yang dikirim klien.
          </div>
        ) : (
          <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329]">
            {proofingSelections.map((sel) => (
              <div key={sel.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5]">
                      {sel.clientName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[11px] bg-[#EEF2FF] text-[#4F46E5] dark:bg-indigo-950/60 dark:text-indigo-300 font-mono tabular-nums">
                      {sel.photoIds.length} foto
                    </span>
                    <span className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                      {folderNameMap.get(sel.folderId) || 'Folder'} · {formatRelativeIndonesian(sel.createdAt)}
                    </span>
                  </div>
                  {sel.note && (
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA]">{sel.note}</p>
                  )}
                  <p className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] break-words">
                    {sel.photoTitles.join(', ')}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(sel.photoTitles.join('\n'))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-[#E6E8EC] dark:border-[#232329] hover:bg-[#F8F9FA] dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin Daftar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProofingSelection(sel)}
                    className="p-1.5 rounded-md text-[#6B7280] hover:text-[#BE123C] hover:bg-[#FFF1F2] dark:hover:bg-[#4C0519]/40 cursor-pointer"
                    aria-label="Hapus kiriman seleksi"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
