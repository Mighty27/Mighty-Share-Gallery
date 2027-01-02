import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Copy,
  FolderInput,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Shield,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  getOwnerInviteConfig,
  joinTeamByInviteCodeClient,
  listWorkspaceMembers,
  migrateOwnedFoldersToWorkspace,
  removeOrLeaveWorkspaceMember,
  saveOwnerInviteConfig,
  updateWorkspaceMemberRoleOrStatus,
} from '../services/firestoreGallery';
import type {
  InviteExpiryPreset,
  TeamApprovalMode,
  WorkspaceInviteConfig,
  WorkspaceMember,
  WorkspaceMemberStatus,
  WorkspaceRecord,
  WorkspaceRole,
} from '../types';

interface TeamManagementViewProps {
  userId?: string;
  userName?: string;
  userEmail?: string;
  userRole?: WorkspaceRole;
  workspace?: WorkspaceRecord | null;
  initialJoinCode?: string | null;
  onConsumeInitialJoinCode?: () => void;
  onWorkspaceLeft?: () => Promise<void> | void;
  onWorkspaceJoined?: (result: {
    status: WorkspaceMemberStatus;
    workspaceId: string;
    workspaceName: string;
    movedFolderCount: number;
  }) => Promise<void> | void;
  onFoldersSynced?: () => Promise<void> | void;
  onNotify?: (msg: string) => void;
}

type ConfirmModalState =
  | { kind: 'regenerate' }
  | { kind: 'kick'; member: WorkspaceMember }
  | { kind: 'reject'; member: WorkspaceMember }
  | { kind: 'leave' }
  | { kind: 'join'; code: string };

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '-';
  return dt.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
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

function formatTeamError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : '';
  if (!raw) return fallback;
  let msg = raw;
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      // keep raw
    }
  }
  if (
    msg.toLowerCase().includes('missing or insufficient permissions') ||
    msg.toLowerCase().includes('permission-denied')
  ) {
    return 'Izin akses Firestore ditolak untuk operasi tim ini. Pastikan kode tim valid/aktif dan Anda memiliki hak akses yang sesuai.';
  }
  return msg;
}

export function TeamManagementView({
  userId,
  userName,
  userEmail,
  userRole = 'owner',
  workspace,
  initialJoinCode,
  onConsumeInitialJoinCode,
  onWorkspaceLeft,
  onWorkspaceJoined,
  onFoldersSynced,
  onNotify,
}: TeamManagementViewProps) {
  const isOwner = Boolean(userId && workspace?.ownerId === userId && userRole === 'owner');

  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [inviteConfig, setInviteConfig] = useState<WorkspaceInviteConfig | null>(null);
  const [approvalMode, setApprovalMode] = useState<TeamApprovalMode>('auto');
  const [expiryPreset, setExpiryPreset] = useState<InviteExpiryPreset>('30d');
  const [maxMembers, setMaxMembers] = useState<number>(0);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [memberBusyUid, setMemberBusyUid] = useState<string | null>(null);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState(() =>
    (initialJoinCode || '').trim().toUpperCase()
  );
  const [joiningTeam, setJoiningTeam] = useState(false);
  const [joinTeamError, setJoinTeamError] = useState<string | null>(null);
  const [syncingFolders, setSyncingFolders] = useState(false);

  useEffect(() => {
    const clean = (initialJoinCode || '').trim().toUpperCase();
    if (clean) {
      setJoinCodeInput(clean);
      setJoinTeamError(null);
      onConsumeInitialJoinCode?.();
    }
  }, [initialJoinCode, onConsumeInitialJoinCode]);

  const loadTeamState = useCallback(async () => {
    if (!workspace?.id) return;
    setTeamLoading(true);
    setTeamError(null);
    try {
      const [memberList, invCfg] = await Promise.all([
        listWorkspaceMembers(workspace.id),
        isOwner ? getOwnerInviteConfig(workspace.id) : Promise.resolve(null),
      ]);
      setMembers(memberList);
      setInviteConfig(invCfg);
      if (invCfg) {
        setApprovalMode(invCfg.approvalMode);
        setExpiryPreset(invCfg.expiryPreset);
        setMaxMembers(invCfg.maxMembers);
      }
    } catch (err) {
      setTeamError(formatTeamError(err, 'Gagal memuat daftar anggota tim.'));
    } finally {
      setTeamLoading(false);
    }
  }, [workspace?.id, isOwner]);

  useEffect(() => {
    void loadTeamState();
  }, [loadTeamState]);

  useEffect(() => {
    if (!confirmModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inviteBusy && !memberBusyUid && !joiningTeam) {
        setConfirmModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmModal, inviteBusy, memberBusyUid, joiningTeam]);

  const handleSyncOwnedFolders = async () => {
    if (!workspace?.id || !userId) return;
    setSyncingFolders(true);
    setTeamError(null);
    try {
      const movedCount = await migrateOwnedFoldersToWorkspace(userId, workspace.id);
      if (movedCount > 0) {
        await onFoldersSynced?.();
        onNotify?.(`${movedCount} folder milik Anda berhasil dipindahkan ke ${workspace.name}.`);
      } else {
        onNotify?.(`Semua folder yang Anda unggah sudah terhubung ke ${workspace.name}.`);
      }
    } catch (err) {
      setTeamError(formatTeamError(err, 'Gagal memindahkan folder ke workspace tim ini.'));
    } finally {
      setSyncingFolders(false);
    }
  };

  const handleRequestJoinTeam = () => {
    const normalized = joinCodeInput.trim().toUpperCase();
    if (!/^MSG-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(normalized)) {
      setJoinTeamError('Format kode tim tidak valid. Gunakan format contoh: MSG-XXXX-XXXX.');
      return;
    }
    setJoinTeamError(null);
    setConfirmModal({ kind: 'join', code: normalized });
  };

  const handleSaveInvite = async (opts?: { regenerate?: boolean; toggleActive?: boolean }) => {
    if (!workspace || !userId || !isOwner) return;
    setInviteBusy(true);
    setTeamError(null);
    try {
      const nextActive = opts?.toggleActive
        ? !(inviteConfig?.active ?? true)
        : inviteConfig?.active ?? true;
      const saved = await saveOwnerInviteConfig({
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        ownerId: userId,
        existing: inviteConfig,
        approvalMode,
        expiryPreset,
        maxMembers,
        active: opts?.regenerate ? true : nextActive,
        regenerateCode: opts?.regenerate,
      });
      setInviteConfig(saved);
      onNotify?.(
        opts?.regenerate
          ? 'Kode undangan tim baru berhasil dibuat.'
          : 'Pengaturan undangan tim disimpan.'
      );
    } catch (err) {
      setTeamError(formatTeamError(err, 'Gagal memperbarui kode undangan tim.'));
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCopyInvite = (type: 'code' | 'link') => {
    if (!inviteConfig?.activeCode) return;
    const text =
      type === 'code'
        ? inviteConfig.activeCode
        : `${window.location.origin}/?join=${encodeURIComponent(inviteConfig.activeCode)}`;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedType(type);
        onNotify?.(type === 'code' ? 'Kode tim disalin.' : 'Tautan undangan tim disalin.');
        window.setTimeout(() => setCopiedType((p) => (p === type ? null : p)), 2200);
      })
      .catch(() => {
        onNotify?.('Gagal menyalin ke papan klip.');
      });
  };

  const handleApproveMember = async (member: WorkspaceMember) => {
    if (!workspace?.id) return;
    setMemberBusyUid(member.uid);
    setTeamError(null);
    try {
      await updateWorkspaceMemberRoleOrStatus(workspace.id, member.uid, { status: 'active' });
      setMembers((prev) =>
        prev.map((m) => (m.uid === member.uid ? { ...m, status: 'active' } : m))
      );
      onNotify?.(`${member.name} disetujui bergabung ke tim.`);
    } catch (err) {
      setTeamError(formatTeamError(err, 'Gagal menyetujui anggota.'));
    } finally {
      setMemberBusyUid(null);
    }
  };

  const handleChangeMemberRole = async (member: WorkspaceMember, nextRole: 'editor' | 'viewer') => {
    if (!workspace?.id || member.role === nextRole) return;
    setMemberBusyUid(member.uid);
    setTeamError(null);
    try {
      await updateWorkspaceMemberRoleOrStatus(workspace.id, member.uid, { role: nextRole });
      setMembers((prev) =>
        prev.map((m) => (m.uid === member.uid ? { ...m, role: nextRole } : m))
      );
      onNotify?.(`Peran ${member.name} diubah menjadi ${getRoleLabel(nextRole)}.`);
    } catch (err) {
      setTeamError(formatTeamError(err, 'Gagal mengubah peran anggota.'));
    } finally {
      setMemberBusyUid(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmModal || !workspace?.id) return;
    if (confirmModal.kind === 'regenerate') {
      await handleSaveInvite({ regenerate: true });
      setConfirmModal(null);
      return;
    }

    if (confirmModal.kind === 'kick' || confirmModal.kind === 'reject') {
      const target = confirmModal.member;
      setMemberBusyUid(target.uid);
      setTeamError(null);
      try {
        await removeOrLeaveWorkspaceMember(workspace.id, target.uid, false);
        setMembers((prev) => prev.filter((m) => m.uid !== target.uid));
        onNotify?.(
          confirmModal.kind === 'reject'
            ? `Permintaan ${target.name} ditolak.`
            : `${target.name} dikeluarkan dari tim.`
        );
        setConfirmModal(null);
      } catch (err) {
        setTeamError(formatTeamError(err, 'Gagal memproses anggota.'));
      } finally {
        setMemberBusyUid(null);
      }
      return;
    }

    if (confirmModal.kind === 'leave' && userId) {
      setMemberBusyUid(userId);
      setTeamError(null);
      try {
        await removeOrLeaveWorkspaceMember(workspace.id, userId, true);
        setConfirmModal(null);
        await onWorkspaceLeft?.();
      } catch (err) {
        setTeamError(formatTeamError(err, 'Gagal keluar dari tim.'));
      } finally {
        setMemberBusyUid(null);
      }
      return;
    }

    if (confirmModal.kind === 'join' && userId) {
      setJoiningTeam(true);
      setJoinTeamError(null);
      try {
        const res = await joinTeamByInviteCodeClient({
          user: {
            uid: userId,
            name: userName || 'Anggota Tim',
            email: userEmail || '',
          },
          rawCode: confirmModal.code,
        });
        setJoinCodeInput('');
        setConfirmModal(null);
        await onWorkspaceJoined?.(res);
      } catch (err) {
        setJoinTeamError(formatTeamError(err, 'Gagal bergabung ke tim tujuan.'));
        setConfirmModal(null);
      } finally {
        setJoiningTeam(false);
      }
    }
  };

  if (!workspace) {
    return (
      <div className="max-w-3xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-8 text-center space-y-2">
        <div className="w-10 h-10 rounded-xl mx-auto bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] flex items-center justify-center text-[#6B7280] dark:text-[#71717A]">
          <Users className="w-5 h-5" />
        </div>
        <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
          Data Workspace Tim Belum Tersedia
        </p>
        <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
          Muat ulang halaman atau pastikan Anda terhubung ke workspace aktif.
        </p>
      </div>
    );
  }

  const inviteExpired = Boolean(
    inviteConfig?.expiresAtMs && inviteConfig.expiresAtMs <= Date.now()
  );
  const activeCount = members.filter((m) => m.status === 'active').length;
  const pendingCount = members.filter((m) => m.status === 'pending').length;

  return (
    <div className="max-w-4xl space-y-6">
      {!isOwner && (
        <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
          <Shield className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Anda masuk sebagai <strong>{getRoleLabel(userRole)}</strong> di workspace{' '}
            <strong>{workspace.name}</strong>. Kode undangan dan peran anggota dikelola oleh Ketua Tim.
          </span>
        </div>
      )}

      {/* Team Summary Header */}
      <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] inline-flex items-center gap-2">
              <Users className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
              <span>{workspace.name}</span>
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5">
              {isOwner
                ? 'Kelola kode undangan tim, persetujuan anggota, dan peran kolaborator studio.'
                : `Daftar anggota aktif pada workspace ${workspace.name}.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {userId && (
              <button
                type="button"
                disabled={syncingFolders || teamLoading}
                onClick={() => void handleSyncOwnedFolders()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {syncingFolders ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderInput className="w-3.5 h-3.5" />
                )}
                <span>Pindahkan Folder Saya ke Tim Ini</span>
              </button>
            )}

            <button
              type="button"
              disabled={teamLoading}
              onClick={() => void loadTeamState()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${teamLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>

            {!isOwner && userId && (
              <button
                type="button"
                disabled={memberBusyUid === userId}
                onClick={() => setConfirmModal({ kind: 'leave' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Keluar dari Tim</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Anggota Aktif</p>
            <p className="text-base font-semibold font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
              {activeCount}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Menunggu Persetujuan</p>
            <p className="text-base font-semibold font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
              {pendingCount}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Peran Anda</p>
            <p className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
              {getRoleLabel(userRole)}
            </p>
          </div>
        </div>

        {teamError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
          >
            {teamError}
          </div>
        )}

        {/* Owner Invite Controls */}
        {isOwner && (
          <div className="p-4 sm:p-5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  Kode Undangan Tim
                </p>
                <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] mt-0.5">
                  Bagikan kode atau tautan ini kepada rekan tim untuk bergabung ke workspace Anda.
                </p>
              </div>

              {inviteConfig?.activeCode ? (
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    !inviteConfig.active || inviteExpired
                      ? 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF]'
                      : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  }`}
                >
                  {!inviteConfig.active
                    ? 'Nonaktif'
                    : inviteExpired
                    ? 'Kedaluwarsa'
                    : 'Aktif'}
                </span>
              ) : null}
            </div>

            {inviteConfig?.activeCode ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-base font-mono font-semibold tracking-wider text-[#4F46E5] dark:text-[#818CF8]">
                      {inviteConfig.activeCode}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                      {inviteConfig.currentMemberCount} bergabung
                      {inviteConfig.maxMembers > 0 ? ` / maks ${inviteConfig.maxMembers}` : ''}
                      {inviteConfig.expiresAt
                        ? ` · Berlaku s.d. ${formatShortDate(inviteConfig.expiresAt)}`
                        : ' · Tanpa batas waktu'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyInvite('code')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 cursor-pointer"
                    >
                      {copiedType === 'code' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedType === 'code' ? 'Disalin' : 'Salin Kode'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyInvite('link')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 cursor-pointer"
                    >
                      {copiedType === 'link' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedType === 'link' ? 'Disalin' : 'Salin Tautan'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                      Masa Berlaku
                    </label>
                    <select
                      value={expiryPreset}
                      onChange={(e) => setExpiryPreset(e.target.value as InviteExpiryPreset)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
                    >
                      <option value="7d">7 Hari</option>
                      <option value="30d">30 Hari</option>
                      <option value="never">Tanpa Batas</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                      Mode Persetujuan
                    </label>
                    <select
                      value={approvalMode}
                      onChange={(e) => setApprovalMode(e.target.value as TeamApprovalMode)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
                    >
                      <option value="auto">Auto-Join (Langsung Masuk)</option>
                      <option value="manual">Persetujuan Manual</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                      Batas Anggota
                    </label>
                    <select
                      value={maxMembers}
                      onChange={(e) => setMaxMembers(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
                    >
                      <option value={0}>Tanpa Batas</option>
                      <option value={5}>Maks 5 Anggota</option>
                      <option value={10}>Maks 10 Anggota</option>
                      <option value={25}>Maks 25 Anggota</option>
                      <option value={50}>Maks 50 Anggota</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={inviteBusy}
                      onClick={() => void handleSaveInvite({ toggleActive: true })}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {inviteConfig.active ? 'Nonaktifkan Kode' : 'Aktifkan Kode'}
                    </button>
                    <button
                      type="button"
                      disabled={inviteBusy}
                      onClick={() => setConfirmModal({ kind: 'regenerate' })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Buat Ulang Kode</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={inviteBusy}
                    onClick={() => void handleSaveInvite()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {inviteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>Simpan Aturan Kode</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#6B7280] dark:text-[#71717A]">
                  Belum ada Kode Undangan Tim yang dibuat untuk workspace ini.
                </span>
                <button
                  type="button"
                  disabled={inviteBusy}
                  onClick={() => void handleSaveInvite({ regenerate: true })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {inviteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  <span>Buat Kode Undangan Tim</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Member Table */}
        <div className="overflow-x-auto border border-[#E6E8EC] dark:border-[#232329] rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[11px] font-medium text-[#6B7280] dark:text-[#71717A]">
                <th className="py-2.5 pl-4 pr-3">Anggota</th>
                <th className="py-2.5 px-3">Peran</th>
                <th className="py-2.5 px-3">Gabung</th>
                <th className="py-2.5 px-3">Status</th>
                {isOwner && <th className="py-2.5 pl-3 pr-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-[#232329] text-xs">
              {teamLoading ? (
                <tr>
                  <td
                    colSpan={isOwner ? 5 : 4}
                    className="py-6 text-center text-[#6B7280] dark:text-[#71717A]"
                  >
                    Memuat daftar anggota tim...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td
                    colSpan={isOwner ? 5 : 4}
                    className="py-6 text-center text-[#6B7280] dark:text-[#71717A]"
                  >
                    Belum ada anggota tercatat.
                  </td>
                </tr>
              ) : (
                members.map((m) => {
                  const isWorkspaceOwnerRow =
                    m.role === 'owner' || m.uid === workspace.ownerId;
                  const rowBusy = memberBusyUid === m.uid;
                  return (
                    <tr key={m.uid}>
                      <td className="py-3 pl-4 pr-3">
                        <p className="font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                          {m.name}
                          {m.uid === userId ? ' (Anda)' : ''}
                        </p>
                        <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
                          {m.email}
                        </p>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {isOwner && !isWorkspaceOwnerRow && m.status === 'active' ? (
                          <select
                            aria-label={`Ubah peran ${m.name}`}
                            disabled={rowBusy}
                            value={m.role}
                            onChange={(e) =>
                              void handleChangeMemberRole(
                                m,
                                e.target.value as 'editor' | 'viewer'
                              )
                            }
                            className="px-2 py-1 text-xs rounded-md bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329]"
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Peninjau (Viewer)</option>
                          </select>
                        ) : (
                          <span className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                            {getRoleLabel(m.role)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                        {formatShortDate(m.joinedAt)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium ${
                            m.status === 'pending'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          }`}
                        >
                          {m.status === 'pending' ? 'Menunggu' : 'Aktif'}
                        </span>
                      </td>
                      {isOwner && (
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          {isWorkspaceOwnerRow ? (
                            <span className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                              Pemilik
                            </span>
                          ) : m.status === 'pending' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleApproveMember(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                <UserCheck className="w-3 h-3" />
                                <span>Setujui</span>
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => setConfirmModal({ kind: 'reject', member: m })}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] disabled:opacity-50 cursor-pointer"
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() => setConfirmModal({ kind: 'kick', member: m })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                            >
                              <UserMinus className="w-3 h-3" />
                              <span>Keluarkan</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Join / Switch Team Section */}
      {userId && (
        <section className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-900/60 flex items-center justify-center text-[#4F46E5] dark:text-[#818CF8] shrink-0">
              <ArrowRightLeft className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                Gabung / Pindah ke Tim Lain
              </h3>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5 leading-relaxed">
                Masukkan Kode Undangan Tim dari Ketua Tim lain (contoh:{' '}
                <span className="font-mono">MSG-XXXX-XXXX</span>). Seluruh folder galeri yang Anda
                unggah akan otomatis dipindahkan ke workspace tim tujuan.
              </p>
            </div>
          </div>

          {joinTeamError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
            >
              {joinTeamError}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                  if (joinTeamError) setJoinTeamError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleRequestJoinTeam();
                  }
                }}
                placeholder="MSG-XXXX-XXXX"
                className="w-full pl-9 pr-3.5 py-2.5 text-xs font-mono tracking-wider uppercase rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
              />
            </div>
            <button
              type="button"
              disabled={joiningTeam || !joinCodeInput.trim()}
              onClick={handleRequestJoinTeam}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {joiningTeam ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowRightLeft className="w-3.5 h-3.5" />
              )}
              <span>Gabung &amp; Pindahkan Folder</span>
            </button>
          </div>
        </section>
      )}

      {/* Custom In-Page Confirmation Modal */}
      {confirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => !inviteBusy && !memberBusyUid && !joiningTeam && setConfirmModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmModal.kind === 'join'
                    ? 'bg-indigo-50 text-[#4F46E5] dark:bg-indigo-950/50 dark:text-[#818CF8]'
                    : 'bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF]'
                }`}
              >
                {confirmModal.kind === 'join' ? (
                  <ArrowRightLeft className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  {confirmModal.kind === 'regenerate'
                    ? 'Buat ulang Kode Undangan Tim?'
                    : confirmModal.kind === 'leave'
                    ? 'Keluar dari Tim Workspace?'
                    : confirmModal.kind === 'join'
                    ? `Gabung ke Tim (${confirmModal.code})?`
                    : confirmModal.kind === 'reject'
                    ? `Tolak permintaan ${confirmModal.member.name}?`
                    : `Keluarkan ${confirmModal.member.name} dari tim?`}
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  {confirmModal.kind === 'regenerate'
                    ? 'Kode undangan yang lama akan langsung dicabut dan tidak dapat digunakan lagi.'
                    : confirmModal.kind === 'leave'
                    ? 'Anda akan kehilangan akses ke folder tim ini dan diarahkan ke halaman pemilihan workspace.'
                    : confirmModal.kind === 'join'
                    ? `${
                        isOwner
                          ? `Anda saat ini adalah Ketua Tim di ${workspace.name}. `
                          : ''
                      }Akun Anda akan berpindah ke tim tujuan dan seluruh folder galeri yang Anda unggah otomatis dipindahkan ke workspace tim tersebut.`
                    : confirmModal.kind === 'reject'
                    ? 'Permintaan bergabung anggota ini akan dihapus dari daftar menunggu.'
                    : 'Anggota yang dikeluarkan tidak lagi memiliki akses ke folder dan media workspace ini.'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={inviteBusy || Boolean(memberBusyUid) || joiningTeam}
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#F3F4F6] dark:bg-[#232329] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={inviteBusy || Boolean(memberBusyUid) || joiningTeam}
                onClick={() => void executeConfirmedAction()}
                className={`px-4 py-2 text-xs font-medium rounded-lg text-white hover:opacity-90 disabled:opacity-50 cursor-pointer ${
                  confirmModal.kind === 'join' ? 'bg-[#4F46E5]' : 'bg-[#BE123C]'
                }`}
              >
                {inviteBusy || memberBusyUid || joiningTeam ? 'Memproses...' : 'Ya, Lanjutkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
