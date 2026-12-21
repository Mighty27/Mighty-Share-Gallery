import { useEffect, useState, type FormEvent } from 'react';
import { Check, Save } from 'lucide-react';
import type { WorkspaceSettings } from '../types';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  onSaveSettings: (next: WorkspaceSettings) => void;
}

export function SettingsView({ settings, onSaveSettings }: SettingsViewProps) {
  const [draft, setDraft] = useState<WorkspaceSettings>(settings);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...draft,
      workspaceName: draft.workspaceName.trim() || 'Mighty Share Workspace',
      shareDomain: draft.shareDomain.trim() || window.location.host,
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2400);
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-3xl space-y-6">
      {/* Workspace Profile */}
      <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
            Profil Workspace &amp; Domain Berbagi
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
            Atur identitas workspace dan domain dasar untuk tautan galeri yang dibagikan ke klien.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="setting-workspace-name"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
            >
              Nama Workspace
            </label>
            <input
              id="setting-workspace-name"
              type="text"
              value={draft.workspaceName}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, workspaceName: e.target.value }))
              }
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="setting-share-domain"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
            >
              Custom Domain Berbagi
            </label>
            <input
              id="setting-share-domain"
              type="text"
              value={draft.shareDomain}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, shareDomain: e.target.value }))
              }
              placeholder="galeri.studionusa.id"
              className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            />
          </div>
        </div>
      </section>

      {/* Media Security & Defaults */}
      <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
            Keamanan Unduhan &amp; Retensi Sampah
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
            Kontrol resolusi unduhan klien, watermark pratinjau, dan masa simpan otomatis di Sampah.
          </p>
        </div>

        <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329]">
          <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
                Izinkan Unduhan Resolusi Asli
              </p>
              <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mt-0.5">
                Pengunjung tautan berbagi dapat mengunduh file JPG resolusi penuh beserta EXIF.
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.allowOriginalDownload}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  allowOriginalDownload: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-[#4F46E5] rounded"
            />
          </label>

          <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
                Watermark Otomatis pada Pratinjau
              </p>
              <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mt-0.5">
                Tampilkan label workspace halus di pratinjau tautan publik sebelum diunduh.
              </p>
            </div>
            <input
              type="checkbox"
              checked={draft.autoWatermark}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  autoWatermark: e.target.checked,
                }))
              }
              className="w-4 h-4 accent-[#4F46E5] rounded"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div className="space-y-1.5">
            <label
              htmlFor="setting-expiry-days"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
            >
              Masa Aktif Tautan Default
            </label>
            <select
              id="setting-expiry-days"
              value={draft.defaultExpiryDays}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  defaultExpiryDays: Number(e.target.value) as 0 | 7 | 30,
                }))
              }
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              <option value={0}>Tanpa batas kedaluwarsa</option>
              <option value={7}>7 Hari setelah dibuat</option>
              <option value={30}>30 Hari setelah dibuat</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="setting-retention-days"
              className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
            >
              Lama Retensi Sampah
            </label>
            <select
              id="setting-retention-days"
              value={draft.trashRetentionDays}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  trashRetentionDays: Number(e.target.value) as 7 | 14 | 30 | 60,
                }))
              }
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              <option value={7}>7 Hari (Hemat Kuota)</option>
              <option value={14}>14 Hari</option>
              <option value={30}>30 Hari (Default)</option>
              <option value={60}>60 Hari</option>
            </select>
          </div>
        </div>
      </section>

      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity cursor-pointer"
        >
          {savedFlag ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Save className="w-3.5 h-3.5" />}
          <span>{savedFlag ? 'Pengaturan Tersimpan' : 'Simpan Pengaturan'}</span>
        </button>
      </div>
    </form>
  );
}
