import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Database,
  RefreshCw,
  Save,
  Send,
  Shield,
  XCircle,
} from 'lucide-react';
import { checkFirestoreHealth, firebaseProjectInfo } from '../firebase';
import type {
  AuthStatus,
  WorkspaceBotRuntime,
  WorkspaceRole,
  WorkspaceSettings,
} from '../types';

interface SettingsViewProps {
  settings: WorkspaceSettings;
  telegramStatus: AuthStatus['telegram'];
  serverRuntime?: 'node' | 'netlify' | 'vercel';
  userRole?: WorkspaceRole;
  botRuntime?: WorkspaceBotRuntime | null;
  onSaveSettings: (next: WorkspaceSettings) => void;
}

function getRoleLabel(role: WorkspaceRole): string {
  switch (role) {
    case 'owner':
      return 'Ketua Tim';
    case 'editor':
      return 'Editor';
    default:
      return 'Peninjau';
  }
}

export function SettingsView({
  settings,
  telegramStatus,
  serverRuntime,
  userRole = 'owner',
  botRuntime,
  onSaveSettings,
}: SettingsViewProps) {
  const isOwner = userRole === 'owner';

  const [draft, setDraft] = useState<WorkspaceSettings>(settings);
  const [savedFlag, setSavedFlag] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fbHealth, setFbHealth] = useState<{ ok: boolean; latencyMs: number; error?: string } | null>(null);
  const [tgLive, setTgLive] = useState<AuthStatus['telegram']>(telegramStatus);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setTgLive(telegramStatus);
  }, [telegramStatus]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    onSaveSettings({
      ...draft,
      workspaceName: draft.workspaceName.trim() || 'Mighty Share Workspace',
      shareDomain: draft.shareDomain.trim() || window.location.host,
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2400);
  };

  const runDiagnostics = async () => {
    setTesting(true);
    try {
      const [fbRes, apiRes] = await Promise.all([
        checkFirestoreHealth(),
        fetch('/api/auth/status')
          .then(async (r) => {
            const contentType = r.headers.get('content-type') || '';
            if (!r.ok || !contentType.includes('application/json')) {
              return {
                telegram: {
                  configured: false,
                  botUsername: null,
                  error: !r.ok
                    ? `API /api/auth/status gagal (HTTP ${r.status}).`
                    : 'API /api/auth/status mengembalikan HTML (cek vercel.json / routing).',
                },
              } as Partial<AuthStatus>;
            }
            return (await r.json()) as AuthStatus;
          })
          .catch((err) => ({
            telegram: {
              configured: false,
              botUsername: null,
              error: err instanceof Error ? err.message : 'Gagal menghubungi server API.',
            },
          })),
      ]);
      setFbHealth(fbRes);
      if (apiRes?.telegram) setTgLive(apiRes.telegram);
    } finally {
      setTesting(false);
    }
  };

  const effectiveBotConfigured = Boolean(botRuntime?.configured || (tgLive.configured && !tgLive.error));
  const effectiveBotLabel = botRuntime?.configured
    ? `@${botRuntime.botUsername}${botRuntime.destinationLabel ? ` · ${botRuntime.destinationLabel}` : ''}`
    : tgLive.configured && !tgLive.error
    ? tgLive.botUsername
      ? `@${tgLive.botUsername}`
      : 'Aktif (Default Server)'
    : tgLive.error || 'Belum Dikonfigurasi';

  return (
    <div className="max-w-3xl space-y-6">
      <form onSubmit={handleSubmit} className="space-y-6">
        {!isOwner && (
          <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
            <Shield className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Anda masuk sebagai <strong>{getRoleLabel(userRole)}</strong>. Pengaturan workspace dikelola oleh Ketua Tim.
            </span>
          </div>
        )}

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
                disabled={!isOwner}
                value={draft.workspaceName}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, workspaceName: e.target.value }))
                }
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] disabled:opacity-60"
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
                disabled={!isOwner}
                value={draft.shareDomain}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, shareDomain: e.target.value }))
                }
                placeholder="galeri.studionusa.id"
                className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] disabled:opacity-60"
              />
            </div>
          </div>
        </section>

        {/* Media Security & Defaults */}
        <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
              Keamanan Unduhan, Proofing &amp; Retensi Sampah
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
              Tersinkron ke akun Cloud Firestore Anda sehingga berlaku untuk tautan berbagi lintas perangkat.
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
                disabled={!isOwner}
                checked={draft.allowOriginalDownload}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    allowOriginalDownload: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-[#4F46E5] rounded disabled:opacity-60"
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
                disabled={!isOwner}
                checked={draft.autoWatermark}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    autoWatermark: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-[#4F46E5] rounded disabled:opacity-60"
              />
            </label>

            <label className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
                  Aktifkan Seleksi Favorit Klien (Proofing)
                </p>
                <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mt-0.5">
                  Izinkan pengunjung menandai foto favorit dan mengirimkan daftar pilihan ke dashboard.
                </p>
              </div>
              <input
                type="checkbox"
                disabled={!isOwner}
                checked={draft.allowClientProofing ?? true}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    allowClientProofing: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-[#4F46E5] rounded disabled:opacity-60"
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
                disabled={!isOwner}
                value={draft.defaultExpiryDays}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    defaultExpiryDays: Number(e.target.value) as 0 | 7 | 30,
                  }))
                }
                className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] disabled:opacity-60"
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
                disabled={!isOwner}
                value={draft.trashRetentionDays}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    trashRetentionDays: Number(e.target.value) as 7 | 14 | 30 | 60,
                  }))
                }
                className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5] disabled:opacity-60"
              >
                <option value={7}>7 Hari (Hemat Kuota)</option>
                <option value={14}>14 Hari</option>
                <option value={30}>30 Hari (Default)</option>
                <option value={60}>60 Hari</option>
              </select>
            </div>
          </div>
        </section>

        {isOwner && (
          <div className="flex items-center justify-end gap-3">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity cursor-pointer"
            >
              {savedFlag ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{savedFlag ? 'Pengaturan Tersimpan' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        )}
      </form>

      {/* System Diagnostics Panel */}
      <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
              <span>Diagnostik Sistem &amp; Koneksi</span>
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
              Pantau status runtime server, penyimpanan Bot Telegram, dan database Cloud Firestore.
            </p>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={runDiagnostics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>{testing ? 'Memeriksa...' : 'Uji Koneksi'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Runtime Backend</p>
            <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">
              {serverRuntime === 'vercel'
                ? 'Vercel Serverless'
                : serverRuntime === 'netlify'
                ? 'Netlify Serverless'
                : serverRuntime === 'node'
                ? 'Node.js Express'
                : 'Client / Auto'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] inline-flex items-center gap-1">
              <Send className="w-3 h-3" />
              <span>Bot Telegram</span>
            </p>
            <p className="font-medium inline-flex items-center gap-1.5 text-[#111827] dark:text-[#F4F4F5] truncate max-w-full">
              {effectiveBotConfigured ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">{effectiveBotLabel}</span>
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span className="truncate">{effectiveBotLabel}</span>
                </>
              )}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] inline-flex items-center gap-1">
              <Database className="w-3 h-3" />
              <span>Firestore</span>
            </p>
            <p className="font-medium inline-flex items-center gap-1.5 text-[#111827] dark:text-[#F4F4F5] truncate">
              {firebaseProjectInfo.configured ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="truncate">
                    {fbHealth ? `${fbHealth.ok ? 'OK' : 'Error'} · ${fbHealth.latencyMs}ms` : firebaseProjectInfo.projectId}
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>Belum Terkonfigurasi</span>
                </>
              )}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
