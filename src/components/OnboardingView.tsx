import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FolderKanban,
  KeyRound,
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  cancelPendingJoinClient,
  createPersonalWorkspaceClient,
  joinTeamByInviteCodeClient,
} from '../services/firestoreGallery';
import type { ThemeMode } from '../services/workspaceService';
import type { WorkspaceDestinationType, WorkspaceRole } from '../types';

interface OnboardingViewProps {
  user: { uid: string; name: string; email: string };
  theme: ThemeMode;
  onToggleTheme: () => void;
  onLogout: () => void;
  initialJoinCode?: string | null;
  pendingJoin?: {
    workspaceId: string;
    workspaceName: string;
    role: WorkspaceRole;
  } | null;
  removedNotice?: string | null;
  managerBotStatus?: { configured: boolean; username: string | null };
  onCompletedWorkspace: () => Promise<void> | void;
}

type OnboardingMode = 'choice' | 'join' | 'wizard';
type WizardStep = 1 | 2 | 3 | 4;

const WIZARD_STEPS: Array<{ step: WizardStep; title: string }> = [
  { step: 1, title: 'Identitas Bot' },
  { step: 2, title: 'Buat Bot' },
  { step: 3, title: 'Tujuan Arsip' },
  { step: 4, title: 'Uji & Selesai' },
];

function generateShortSuffix(uid?: string): string {
  const uidPart = (uid || '').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 2);
  const randLen = Math.max(2, 4 - uidPart.length);
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let rand = '';
  for (let i = 0; i < randLen; i++) {
    rand += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${uidPart}${rand}`.slice(0, 4);
}

function buildClientBotUsernameFallback(
  workspaceName: string,
  uid?: string,
  fixedSuffix?: string
): string {
  const stopWords = new Set([
    'arsip',
    'mighty',
    'share',
    'workspace',
    'studio',
    'studios',
    'galeri',
    'gallery',
    'bot',
  ]);
  const words = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !stopWords.has(w));
  const rawStem = (meaningful[0] || words[0] || 'studio').replace(/[^a-z0-9]/g, '');
  let stem = rawStem.slice(0, 10);
  if (!stem || !/^[a-z]/.test(stem)) {
    stem = stem ? `s${stem}`.slice(0, 10) : 'studio';
  }
  const suffix = fixedSuffix || generateShortSuffix(uid);
  return `ms_${stem}_${suffix}_bot`;
}

export function OnboardingView({
  user,
  theme,
  onToggleTheme,
  onLogout,
  initialJoinCode,
  pendingJoin,
  removedNotice,
  managerBotStatus,
  onCompletedWorkspace,
}: OnboardingViewProps) {
  const [mode, setMode] = useState<OnboardingMode>(() =>
    initialJoinCode ? 'join' : 'choice'
  );
  const [bannerError, setBannerError] = useState<string | null>(removedNotice || null);

  // Pending Join Controls
  const [checkingPending, setCheckingPending] = useState(false);
  const [cancelingPending, setCancelingPending] = useState(false);

  // Option A: Join Team
  const [teamCode, setTeamCode] = useState(() => (initialJoinCode || '').trim().toUpperCase());
  const [joiningTeam, setJoiningTeam] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Option B: 4-Step Personal Telegram Bot Wizard
  const [wizardStep, setWizardStep] = useState<WizardStep>(1);
  const [workspaceName, setWorkspaceName] = useState(
    () => (user.name ? `Arsip ${user.name}` : 'Mighty Share Studio').slice(0, 100)
  );
  const [botDisplayName, setBotDisplayName] = useState(
    () => (user.name ? `Arsip ${user.name}` : 'Mighty Share Bot').slice(0, 64)
  );
  const usernameSuffixRef = useRef<string>(generateShortSuffix(user.uid));
  const [botDisplayEdited, setBotDisplayEdited] = useState(false);
  const [botUsernameEdited, setBotUsernameEdited] = useState(false);
  const [botUsername, setBotUsername] = useState(() =>
    buildClientBotUsernameFallback(
      user.name || 'studio',
      user.uid,
      usernameSuffixRef.current
    )
  );
  const [preparedWorkspaceId, setPreparedWorkspaceId] = useState<string | null>(null);
  const [step1Busy, setStep1Busy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Step 2: Managed Bots + QR + Manual Fallback
  const [pairInitBusy, setPairInitBusy] = useState(false);
  const [managerConfigured, setManagerConfigured] = useState<boolean>(
    Boolean(managerBotStatus?.configured)
  );
  const [managerMessage, setManagerMessage] = useState<string | null>(null);
  const [pairingTicket, setPairingTicket] = useState<string | null>(null);
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pairedBotUsername, setPairedBotUsername] = useState<string | null>(null);
  const [botSeal, setBotSeal] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  // Step 3: Archive Destination (chat_id)
  const [destChoice, setDestChoice] = useState<'private' | 'channel'>('private');
  const [channelIdentifier, setChannelIdentifier] = useState('');
  const [detectBusy, setDetectBusy] = useState(false);
  const [detectNotice, setDetectNotice] = useState<string | null>(null);
  const [uploadSeal, setUploadSeal] = useState<string | null>(null);
  const [readSeal, setReadSeal] = useState<string | null>(null);
  const [destinationType, setDestinationType] = useState<WorkspaceDestinationType>('private_chat');
  const [destinationLabel, setDestinationLabel] = useState<string | null>(null);

  // Step 4: Verify & Finish
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifiedOk, setVerifiedOk] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (removedNotice) {
      setBannerError(removedNotice);
    }
  }, [removedNotice]);

  useEffect(() => {
    if (initialJoinCode && !pendingJoin) {
      setTeamCode(initialJoinCode.trim().toUpperCase());
      setMode('join');
    }
  }, [initialJoinCode, pendingJoin]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  // Render QR Code whenever deepLink changes
  useEffect(() => {
    if (!deepLink) {
      setQrDataUrl(null);
      return;
    }
    let active = true;
    QRCode.toDataURL(deepLink, {
      width: 220,
      margin: 1,
      color: {
        dark: '#111827',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [deepLink]);

  const getFreshToken = async (): Promise<string> => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new Error('Sesi masuk tidak valid. Silakan muat ulang atau login kembali.');
    }
    return token;
  };

  const handleCheckPendingStatus = async () => {
    setCheckingPending(true);
    setBannerError(null);
    try {
      await onCompletedWorkspace();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Gagal memeriksa status keanggotaan tim.'
      );
    } finally {
      setCheckingPending(false);
    }
  };

  const handleCancelPending = async () => {
    if (!pendingJoin) return;
    setCancelingPending(true);
    setBannerError(null);
    try {
      await cancelPendingJoinClient(user.uid, pendingJoin.workspaceId);
      setMode('choice');
      await onCompletedWorkspace();
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Gagal membatalkan permintaan bergabung.'
      );
    } finally {
      setCancelingPending(false);
    }
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = teamCode.trim().toUpperCase();
    setTeamCode(cleaned);
    if (!cleaned) {
      setJoinError('Masukkan Kode Tim undangan terlebih dahulu.');
      return;
    }
    setJoiningTeam(true);
    setJoinError(null);
    try {
      await joinTeamByInviteCodeClient({ user, rawCode: cleaned });
      await onCompletedWorkspace();
    } catch (err) {
      let raw = err instanceof Error ? err.message : '';
      if (raw.startsWith('{') && raw.includes('"operationType"')) {
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed.error) raw = parsed.error;
        } catch {
          // keep raw
        }
      }
      if (
        raw.toLowerCase().includes('missing or insufficient permissions') ||
        raw.toLowerCase().includes('permission-denied')
      ) {
        setJoinError(
          'Gagal bergabung ke tim karena izin akses ditolak Firestore. Pastikan kode undangan masih aktif, belum kedaluwarsa, dan akun Anda sudah masuk dengan benar.'
        );
      } else {
        setJoinError(raw || 'Gagal bergabung ke tim dengan kode tersebut.');
      }
    } finally {
      setJoiningTeam(false);
    }
  };

  const initBotPairing = useCallback(
    async (wsId: string, wsName: string, bName: string, usernameDraft: string) => {
      setPairInitBusy(true);
      setWizardError(null);
      setManagerMessage(null);
      try {
        const token = await getFreshToken();
        const resp = await fetch('/api/telegram/pair-init', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId: wsId,
            workspaceName: wsName,
            botDisplayName: bName,
            suggestedUsername: usernameDraft,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          managerConfigured?: boolean;
          pairingTicket?: string;
          suggestedUsername?: string;
          deepLink?: string | null;
          message?: string;
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || 'Gagal menginisialisasi pembuatan bot Telegram.');
        }

        const isMgrReady = Boolean(data.managerConfigured && data.deepLink);
        setManagerConfigured(isMgrReady);
        setPairingTicket(data.pairingTicket || null);
        setDeepLink(data.deepLink || null);
        if (data.suggestedUsername) {
          setBotUsername(data.suggestedUsername);
        }
        if (!isMgrReady) {
          setManualOpen(true);
          setManagerMessage(
            data.message ||
              'Manager Bot Telegram belum aktif di server. Anda tetap dapat memasukkan token bot dari @BotFather secara manual.'
          );
        }
      } catch (err) {
        setManagerConfigured(false);
        setManualOpen(true);
        setWizardError(
          err instanceof Error ? err.message : 'Gagal menghubungi server pairing Telegram.'
        );
      } finally {
        setPairInitBusy(false);
      }
    },
    []
  );

  // Poll /api/telegram/pair-status while on Step 2 waiting for Managed Bot creation
  useEffect(() => {
    stopPolling();
    if (
      mode !== 'wizard' ||
      wizardStep !== 2 ||
      !managerConfigured ||
      !pairingTicket ||
      Boolean(botSeal)
    ) {
      return;
    }

    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const resp = await fetch(
          `/api/telegram/pair-status?ticket=${encodeURIComponent(pairingTicket)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!resp.ok) return;
        const data = (await resp.json().catch(() => ({}))) as {
          paired?: boolean;
          botUsername?: string;
          botSeal?: string;
        };
        if (data.paired && data.botSeal && data.botUsername) {
          setBotSeal(data.botSeal);
          setPairedBotUsername(data.botUsername);
          setWizardError(null);
          stopPolling();
        }
      } catch {
        // ignore transient polling errors
      } finally {
        inFlight = false;
      }
    };

    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, 2500);

    return () => stopPolling();
  }, [mode, wizardStep, managerConfigured, pairingTicket, botSeal, stopPolling]);

  const handleStep1Submit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanWsName = workspaceName.trim();
    const cleanBotName = botDisplayName.trim() || cleanWsName;
    let cleanUsername = botUsername
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/__+/g, '_')
      .replace(/^_+|_+$/g, '');

    if (cleanWsName.length < 2) {
      setWizardError('Nama workspace minimal 2 karakter.');
      return;
    }
    if (!cleanUsername.toLowerCase().endsWith('_bot')) {
      const base = cleanUsername.replace(/_+$/g, '').slice(0, 28);
      cleanUsername = `${base}_bot`;
    }
    if (cleanUsername.length > 32) {
      const base = cleanUsername.slice(0, -4).replace(/_+$/g, '').slice(0, 28);
      cleanUsername = `${base}_bot`;
    }
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,27}_bot$/.test(cleanUsername) || cleanUsername.length < 5) {
      setWizardError(
        'Username bot harus diawali huruf, panjang 5–32 karakter, dan diakhiri "_bot".'
      );
      return;
    }

    setStep1Busy(true);
    setWizardError(null);
    try {
      const token = await getFreshToken();
      const resp = await fetch('/api/onboarding/create-workspace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceName: cleanWsName,
          botDisplayName: cleanBotName,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        workspaceId?: string;
        suggestedBotUsername?: string;
        error?: string;
      };
      if (!resp.ok || !data.workspaceId) {
        throw new Error(data.error || 'Gagal menyiapkan identitas workspace.');
      }

      const wsId = data.workspaceId;
      setPreparedWorkspaceId(wsId);
      setBotDisplayName(cleanBotName);
      setBotUsername(cleanUsername);
      setBotSeal(null);
      setPairedBotUsername(null);
      setUploadSeal(null);
      setReadSeal(null);
      setVerifiedOk(false);
      setWizardStep(2);

      await initBotPairing(wsId, cleanWsName, cleanBotName, cleanUsername);
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Gagal melanjutkan ke langkah 2.');
    } finally {
      setStep1Busy(false);
    }
  };

  const handleManualTokenConnect = async () => {
    const cleaned = manualToken.trim();
    if (!cleaned) {
      setWizardError('Masukkan token bot dari @BotFather terlebih dahulu.');
      return;
    }
    if (!preparedWorkspaceId) {
      setWizardError('Identitas workspace belum siap. Kembali ke Langkah 1.');
      return;
    }
    setManualBusy(true);
    setWizardError(null);
    try {
      const token = await getFreshToken();
      const resp = await fetch('/api/telegram/manual-connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: preparedWorkspaceId,
          botToken: cleaned,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        botUsername?: string;
        botSeal?: string;
        error?: string;
      };
      if (!resp.ok || !data.botSeal || !data.botUsername) {
        throw new Error(data.error || 'Token Bot Telegram ditolak.');
      }
      stopPolling();
      setBotSeal(data.botSeal);
      setPairedBotUsername(data.botUsername);
      setManualToken('');
      setUploadSeal(null);
      setReadSeal(null);
      setVerifiedOk(false);
      setWizardStep(3);
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Gagal menghubungkan token bot.');
    } finally {
      setManualBusy(false);
    }
  };

  const handleDetectDestination = async () => {
    if (!preparedWorkspaceId || !botSeal) {
      setWizardError('Bot belum terhubung. Selesaikan Langkah 2 terlebih dahulu.');
      return;
    }
    setDetectBusy(true);
    setWizardError(null);
    setDetectNotice(null);
    try {
      const token = await getFreshToken();
      const resp = await fetch('/api/telegram/detect-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: preparedWorkspaceId,
          botSeal,
          mode: destChoice,
          channelIdentifier: destChoice === 'channel' ? channelIdentifier.trim() : undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        found?: boolean;
        chatTitle?: string;
        destinationType?: WorkspaceDestinationType;
        uploadSeal?: string;
        readSeal?: string;
        message?: string;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || data.message || 'Gagal memeriksa tujuan arsip Telegram.');
      }
      if (!data.found || !data.uploadSeal || !data.readSeal) {
        setDetectNotice(
          data.message ||
            (destChoice === 'private'
              ? 'Belum ada pesan /start ke bot Anda. Buka bot di Telegram dan tekan Start terlebih dahulu.'
              : 'Channel belum terdeteksi. Pastikan bot dijadikan Admin dan kirim 1 pesan atau masukkan ID/username channel.')
        );
        return;
      }

      setUploadSeal(data.uploadSeal);
      setReadSeal(data.readSeal);
      setDestinationType(data.destinationType || (destChoice === 'channel' ? 'channel' : 'private_chat'));
      setDestinationLabel(data.chatTitle || (destChoice === 'channel' ? 'Private Channel' : 'Chat Pribadi'));
      setVerifiedOk(false);
      setWizardStep(4);
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Gagal mendeteksi tujuan arsip.');
    } finally {
      setDetectBusy(false);
    }
  };

  const handleVerifyConnection = async () => {
    if (!preparedWorkspaceId || !uploadSeal) return;
    setVerifyBusy(true);
    setWizardError(null);
    try {
      const token = await getFreshToken();
      const resp = await fetch('/api/telegram/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId: preparedWorkspaceId,
          uploadSeal,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        botUsername?: string;
        chatTitle?: string;
        uploadSeal?: string;
        readSeal?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Uji koneksi Bot Telegram gagal.');
      }
      if (data.uploadSeal) setUploadSeal(data.uploadSeal);
      if (data.readSeal) setReadSeal(data.readSeal);
      if (data.chatTitle) setDestinationLabel(data.chatTitle);
      if (data.botUsername) setPairedBotUsername(data.botUsername);
      setVerifiedOk(true);
    } catch (err) {
      setVerifiedOk(false);
      setWizardError(err instanceof Error ? err.message : 'Uji koneksi gagal.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleFinishWizard = async () => {
    if (!preparedWorkspaceId || !uploadSeal || !readSeal || !pairedBotUsername) {
      setWizardError('Data koneksi bot belum lengkap.');
      return;
    }
    setSavingWorkspace(true);
    setWizardError(null);
    try {
      await createPersonalWorkspaceClient({
        user,
        workspaceId: preparedWorkspaceId,
        workspaceName: workspaceName.trim() || 'Mighty Share Studio',
        botUsername: pairedBotUsername,
        destinationType,
        destinationLabel,
        uploadSeal,
        readSeal,
      });
      await onCompletedWorkspace();
    } catch (err) {
      setWizardError(
        err instanceof Error ? err.message : 'Gagal menyimpan workspace baru ke Firestore.'
      );
    } finally {
      setSavingWorkspace(false);
    }
  };

  const activeBotUsername = pairedBotUsername || botUsername;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5]">
      {/* Top Bar */}
      <header className="h-16 px-4 sm:px-8 border-b border-[#E6E8EC] dark:border-[#232329] bg-white/90 dark:bg-[#121215]/90 backdrop-blur-sm flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] flex items-center justify-center shrink-0">
            <FolderKanban className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold tracking-tight truncate">Mighty Share</p>
            <p className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
              {user.email}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-2 rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer"
            aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#BE123C] dark:hover:text-[#FDA4AF] transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-3xl space-y-6">
          {bannerError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 px-4 py-3 text-xs rounded-xl bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{bannerError}</span>
            </div>
          )}

          {/* Pending Approval State */}
          {pendingJoin ? (
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-xs">
              <div className="w-12 h-12 rounded-2xl mx-auto bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-2 max-w-md mx-auto">
                <h1 className="text-xl font-semibold tracking-tight">
                  Menunggu persetujuan Ketua Tim
                </h1>
                <p className="text-xs sm:text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Permintaan Anda untuk bergabung ke workspace{' '}
                  <span className="font-semibold text-[#111827] dark:text-[#F4F4F5]">
                    {pendingJoin.workspaceName}
                  </span>{' '}
                  telah dikirim. Ketua Tim harus menyetujui permintaan Anda terlebih dahulu sebelum dashboard terbuka.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={checkingPending || cancelingPending}
                  onClick={handleCheckPendingStatus}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingPending ? 'animate-spin' : ''}`} />
                  <span>{checkingPending ? 'Memeriksa...' : 'Periksa Status'}</span>
                </button>
                <button
                  type="button"
                  disabled={checkingPending || cancelingPending}
                  onClick={handleCancelPending}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <span>
                    {cancelingPending ? 'Membatalkan...' : 'Batalkan & Pilih Ulang'}
                  </span>
                </button>
              </div>
            </div>
          ) : mode === 'choice' ? (
            /* Choice Screen */
            <div className="space-y-6">
              <div className="text-center space-y-2 max-w-xl mx-auto">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight [text-wrap:balance]">
                  Selamat datang di Mighty Share, {user.name}
                </h1>
                <p className="text-xs sm:text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Pilih cara menyiapkan ruang kerja Anda: bergabung ke studio/tim yang sudah ada atau siapkan Bot Database Telegram pribadi.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                <button
                  type="button"
                  onClick={() => {
                    setJoinError(null);
                    setMode('join');
                  }}
                  className="group text-left bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] hover:border-[#4F46E5] dark:hover:border-[#6366F1] rounded-2xl p-6 space-y-4 transition-all cursor-pointer shadow-xs"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-[#818CF8] flex items-center justify-center">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold text-[#111827] dark:text-[#F4F4F5] group-hover:text-[#4F46E5] dark:group-hover:text-[#818CF8] transition-colors">
                      Gabung ke Tim Lain
                    </h2>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                      Bergabung ke workspace fotografer atau studio yang sudah ada menggunakan Kode Tim (contoh: <span className="font-mono">MSG-XXXX-XXXX</span>).
                    </p>
                  </div>
                  <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] dark:text-[#818CF8]">
                    <span>Masukkan Kode Tim</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWizardError(null);
                    setMode('wizard');
                    setWizardStep(1);
                  }}
                  className="group text-left bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] hover:border-[#4F46E5] dark:hover:border-[#6366F1] rounded-2xl p-6 space-y-4 transition-all cursor-pointer shadow-xs"
                >
                  <div className="w-11 h-11 rounded-xl bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] flex items-center justify-center">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold text-[#111827] dark:text-[#F4F4F5] group-hover:text-[#4F46E5] dark:group-hover:text-[#818CF8] transition-colors">
                      Untuk Diri Sendiri
                    </h2>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                      Buat workspace baru milik Anda sendiri dan hubungkan Bot Database Telegram pribadi untuk menyimpan seluruh arsip foto.
                    </p>
                  </div>
                  <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
                    <span>Siapkan Workspace Pribadi</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>
              </div>
            </div>
          ) : mode === 'join' ? (
            /* Option A: Join Team by Code */
            <div className="max-w-lg mx-auto bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-5 shadow-xs">
              <button
                type="button"
                onClick={() => {
                  setJoinError(null);
                  setMode('choice');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Pilihan</span>
              </button>

              <div className="space-y-1.5">
                <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] dark:bg-indigo-950/60 text-[#4F46E5] dark:text-[#818CF8] flex items-center justify-center mb-3">
                  <UserPlus className="w-5 h-5" />
                </div>
                <h1 className="text-xl font-semibold tracking-tight">Gabung ke Workspace Tim</h1>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Masukkan Kode Tim yang dibagikan oleh Ketua Tim Anda. Anda otomatis memakai konfigurasi penyimpanan tim tanpa perlu setup bot baru.
                </p>
              </div>

              {joinError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{joinError}</span>
                </div>
              )}

              <form onSubmit={handleJoinSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="team-invite-code"
                    className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                  >
                    Kode Tim Undangan
                  </label>
                  <input
                    id="team-invite-code"
                    type="text"
                    autoComplete="off"
                    value={teamCode}
                    onChange={(e) => {
                      setTeamCode(e.target.value.toUpperCase());
                      if (joinError) setJoinError(null);
                    }}
                    onBlur={() => setTeamCode((v) => v.trim().toUpperCase())}
                    placeholder="MSG-XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] placeholder:text-[#6B7280]/60 focus:outline-none focus:border-[#4F46E5]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={joiningTeam || !teamCode.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {joiningTeam ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Memeriksa Kode Tim...</span>
                    </>
                  ) : (
                    <>
                      <span>Gabung ke Tim</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </form>
            </div>
          ) : (
            /* Option B: 4-Step Personal Telegram Bot Setup Wizard */
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-6 shadow-xs">
              {/* Wizard Top Navigation & Progress Bar */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setWizardError(null);
                      if (wizardStep === 1) {
                        setMode('choice');
                      } else {
                        setWizardStep((s) => (s > 1 ? ((s - 1) as WizardStep) : 1));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{wizardStep === 1 ? 'Pilih Mode Lain' : 'Langkah Sebelumnya'}</span>
                  </button>

                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                    Langkah {wizardStep} dari 4
                  </span>
                </div>

                {/* Progress Stepper */}
                <div className="grid grid-cols-4 gap-2">
                  {WIZARD_STEPS.map((item) => {
                    const completed = wizardStep > item.step;
                    const active = wizardStep === item.step;
                    return (
                      <div key={item.step} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            completed
                              ? 'bg-emerald-500'
                              : active
                              ? 'bg-[#4F46E5]'
                              : 'bg-[#E6E8EC] dark:bg-[#232329]'
                          }`}
                        />
                        <p
                          className={`text-[11px] font-medium truncate ${
                            active
                              ? 'text-[#111827] dark:text-[#F4F4F5]'
                              : completed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#6B7280] dark:text-[#71717A]'
                          }`}
                        >
                          {item.step}. {item.title}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {wizardError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{wizardError}</span>
                </div>
              )}

              {/* Step 1: Identity */}
              {wizardStep === 1 && (
                <form onSubmit={handleStep1Submit} className="space-y-5">
                  <div className="space-y-1">
                    <h1 className="text-lg font-semibold tracking-tight">
                      Identitas Database &amp; Bot Telegram
                    </h1>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA]">
                      Beri nama workspace Anda dan siapkan nama serta username untuk Bot Database Telegram pribadi Anda.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="wiz-workspace-name"
                        className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                      >
                        Nama Workspace / Database
                      </label>
                      <input
                        id="wiz-workspace-name"
                        type="text"
                        maxLength={100}
                        value={workspaceName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setWorkspaceName(val);
                          if (!botDisplayEdited) {
                            setBotDisplayName(val.slice(0, 64));
                          }
                          if (!botUsernameEdited) {
                            setBotUsername(
                              buildClientBotUsernameFallback(
                                val || user.name || 'studio',
                                user.uid,
                                usernameSuffixRef.current
                              )
                            );
                          }
                        }}
                        placeholder="Mis. Arsip Studio A"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="wiz-bot-display"
                          className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                        >
                          Nama Tampilan Bot
                        </label>
                        <input
                          id="wiz-bot-display"
                          type="text"
                          maxLength={64}
                          value={botDisplayName}
                          onChange={(e) => {
                            setBotDisplayEdited(true);
                            setBotDisplayName(e.target.value);
                          }}
                          placeholder="Arsip Studio A"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="wiz-bot-username"
                          className="block text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                        >
                          Username Bot (akhiran _bot)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="wiz-bot-username"
                            type="text"
                            maxLength={32}
                            value={botUsername}
                            onChange={(e) => {
                              setBotUsernameEdited(true);
                              setBotUsername(
                                e.target.value.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '_')
                              );
                            }}
                            placeholder="ms_studio_a4k9_bot"
                            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                          />
                          <button
                            type="button"
                            title="Acak ulang username bot"
                            onClick={() => {
                              const nextSuffix = generateShortSuffix();
                              usernameSuffixRef.current = nextSuffix;
                              setBotUsernameEdited(false);
                              setBotUsername(
                                buildClientBotUsernameFallback(
                                  workspaceName || user.name || 'studio',
                                  user.uid,
                                  nextSuffix
                                )
                              );
                            }}
                            className="p-2.5 rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors shrink-0 cursor-pointer"
                            aria-label="Acak ulang username bot"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                    <span className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                      Username bot dapat disesuaikan sebelum dibuat di Telegram.
                    </span>

                    <button
                      type="submit"
                      disabled={step1Busy || savingWorkspace}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {step1Busy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Menyiapkan...</span>
                        </>
                      ) : (
                        <>
                          <span>Lanjut: Buat Bot Telegram</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* Step 2: Managed Bots Creation + QR + Collapsible Manual Token */}
              {wizardStep === 2 && (
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h1 className="text-lg font-semibold tracking-tight">
                      Buat Bot via Telegram Managed Bots
                    </h1>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                      Wajib memiliki akun Telegram. Buka tautan resmi atau pindai QR Code di bawah lalu cukup tekan{' '}
                      <span className="font-semibold text-[#111827] dark:text-[#F4F4F5]">
                        1x konfirmasi
                      </span>{' '}
                      di aplikasi Telegram Anda.
                    </p>
                  </div>

                  {botSeal && pairedBotUsername ? (
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                            Bot @{pairedBotUsername} berhasil terhubung!
                          </p>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-300/80">
                            Kredensial bot terenkripsi aman di server.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWizardStep(3)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:opacity-90 cursor-pointer"
                      >
                        <span>Lanjut Pilih Tujuan Arsip</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : pairInitBusy ? (
                    <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-[#6B7280]">
                      <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
                      <span>Menyiapkan tautan &amp; QR Code Telegram...</span>
                    </div>
                  ) : (
                    <>
                      {managerConfigured && deepLink ? (
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center p-5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329]">
                          <div className="md:col-span-5 flex flex-col items-center justify-center gap-2">
                            {qrDataUrl ? (
                              <div className="p-2.5 rounded-xl bg-white border border-[#E6E8EC]">
                                <img
                                  src={qrDataUrl}
                                  alt="QR Code Buat Bot Telegram"
                                  className="w-40 h-40 object-contain"
                                />
                              </div>
                            ) : (
                              <div className="w-44 h-44 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] flex items-center justify-center">
                                <QrCode className="w-8 h-8 text-[#6B7280]" />
                              </div>
                            )}
                            <span className="text-[11px] text-[#6B7280] dark:text-[#71717A] text-center">
                              Pindai kamera HP untuk buka Telegram
                            </span>
                          </div>

                          <div className="md:col-span-7 space-y-4">
                            <div className="space-y-1">
                              <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]">
                                Username disarankan:{' '}
                                <span className="font-mono text-[#4F46E5] dark:text-[#818CF8]">
                                  @{activeBotUsername}
                                </span>
                              </p>
                              <p className="text-[11px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                                Setelah menekan tombol di bawah dan mengonfirmasi pembuatan bot di Telegram, halaman ini akan mendeteksi bot Anda secara otomatis.
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2.5">
                              <a
                                href={deepLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90"
                              >
                                <span>Buat Bot di Telegram</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>

                              <button
                                type="button"
                                onClick={() =>
                                  preparedWorkspaceId &&
                                  initBotPairing(
                                    preparedWorkspaceId,
                                    workspaceName.trim(),
                                    botDisplayName.trim(),
                                    activeBotUsername
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] hover:opacity-90 cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Buat Ulang Link</span>
                              </button>
                            </div>

                            <div className="inline-flex items-center gap-2 text-[11px] text-[#6B7280] dark:text-[#A1A1AA]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4F46E5]" />
                              <span>Menunggu konfirmasi Managed Bot dari Telegram...</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                          {managerMessage ||
                            'Telegram Manager Bot belum dikonfigurasi pada environment server. Silakan masukkan Token Bot secara manual melalui panel di bawah.'}
                        </div>
                      )}

                      {/* Collapsible Manual Bot Token Fallback */}
                      <div className="border border-[#E6E8EC] dark:border-[#232329] rounded-xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setManualOpen((v) => !v)}
                          className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs font-medium bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <KeyRound className="w-3.5 h-3.5 text-[#6B7280]" />
                            <span>Input Token Manual (Opsional)</span>
                          </span>
                          {manualOpen ? (
                            <ChevronUp className="w-4 h-4 text-[#6B7280]" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#6B7280]" />
                          )}
                        </button>

                        {manualOpen && (
                          <div className="p-4 space-y-3 border-t border-[#E6E8EC] dark:border-[#232329]">
                            <p className="text-[11px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                              Buat bot melalui <span className="font-mono">@BotFather</span> di Telegram, lalu tempel token HTTP API di sini. Token hanya dikirim ke server untuk dienkripsi dan tidak pernah disimpan dalam bentuk polos di browser.
                            </p>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="password"
                                autoComplete="off"
                                value={manualToken}
                                onChange={(e) => setManualToken(e.target.value)}
                                placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxx"
                                className="flex-1 px-3.5 py-2 text-xs font-mono rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                              />
                              <button
                                type="button"
                                disabled={manualBusy || !manualToken.trim()}
                                onClick={handleManualTokenConnect}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                              >
                                {manualBusy ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Memverifikasi...</span>
                                  </>
                                ) : (
                                  <span>Hubungkan Token Bot</span>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Step 3: Archive Destination */}
              {wizardStep === 3 && (
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h1 className="text-lg font-semibold tracking-tight">
                      Tentukan Tujuan Arsip (<span className="font-mono">chat_id</span>)
                    </h1>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA]">
                      Pilih tempat bot <span className="font-mono">@{activeBotUsername}</span> akan menyimpan seluruh foto arsip workspace Anda.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDestChoice('private');
                        setDetectNotice(null);
                      }}
                      className={`text-left p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                        destChoice === 'private'
                          ? 'border-[#4F46E5] bg-[#EEF2FF]/60 dark:bg-indigo-950/30'
                          : 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <MessageSquare className="w-4 h-4 text-[#4F46E5] dark:text-[#818CF8]" />
                        {destChoice === 'private' && (
                          <Check className="w-4 h-4 text-[#4F46E5] dark:text-[#818CF8]" />
                        )}
                      </div>
                      <p className="text-xs font-semibold">Chat Pribadi (Cepat)</p>
                      <p className="text-[11px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                        Tekan Start di bot baru Anda, lalu server langsung menggunakannya sebagai tujuan arsip.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDestChoice('channel');
                        setDetectNotice(null);
                      }}
                      className={`text-left p-4 rounded-xl border transition-all cursor-pointer space-y-2 ${
                        destChoice === 'channel'
                          ? 'border-[#4F46E5] bg-[#EEF2FF]/60 dark:bg-indigo-950/30'
                          : 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Radio className="w-4 h-4 text-[#4F46E5] dark:text-[#818CF8]" />
                        {destChoice === 'channel' && (
                          <Check className="w-4 h-4 text-[#4F46E5] dark:text-[#818CF8]" />
                        )}
                      </div>
                      <p className="text-xs font-semibold">Private Channel (Rapi)</p>
                      <p className="text-[11px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                        Buat Private Channel khusus agar arsip studio terpisah dari chat pribadi Anda.
                      </p>
                    </button>
                  </div>

                  {destChoice === 'private' ? (
                    <div className="p-4 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-3">
                      <p className="text-xs text-[#111827] dark:text-[#F4F4F5] leading-relaxed">
                        1. Buka bot{' '}
                        <span className="font-mono font-semibold">@{activeBotUsername}</span> di
                        Telegram lalu tekan tombol <span className="font-semibold">Start</span>.
                        <br />
                        2. Kembali ke sini dan klik tombol deteksi di bawah.
                      </p>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <a
                          href={`https://t.me/${encodeURIComponent(activeBotUsername)}?start=setup`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] hover:opacity-90"
                        >
                          <span>Buka @{activeBotUsername}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          disabled={detectBusy}
                          onClick={handleDetectDestination}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                        >
                          {detectBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {detectBusy ? 'Memeriksa...' : 'Deteksi Chat Pribadi (/start)'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-3">
                      <ol className="text-xs text-[#111827] dark:text-[#F4F4F5] space-y-1 list-decimal list-inside leading-relaxed">
                        <li>Buat <strong>Private Channel</strong> baru di Telegram.</li>
                        <li>
                          Tambahkan <span className="font-mono">@{activeBotUsername}</span> sebagai{' '}
                          <strong>Administrator</strong> (izin kirim pesan).
                        </li>
                        <li>
                          Kirim 1 pesan percobaan di channel tersebut, atau isi ID/username channel di bawah.
                        </li>
                      </ol>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={channelIdentifier}
                          onChange={(e) => setChannelIdentifier(e.target.value)}
                          placeholder="Opsional: @channel atau -1001234567890"
                          className="flex-1 px-3.5 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                        />
                        <button
                          type="button"
                          disabled={detectBusy}
                          onClick={handleDetectDestination}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {detectBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {detectBusy ? 'Memeriksa...' : 'Deteksi / Verifikasi Channel'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {detectNotice && (
                    <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
                      {detectNotice}
                    </div>
                  )}
                </div>
              )}

              {/* Step 4: Verify & Save */}
              {wizardStep === 4 && (
                <div className="space-y-5">
                  <div className="space-y-1">
                    <h1 className="text-lg font-semibold tracking-tight">
                      Uji Koneksi &amp; Selesai
                    </h1>
                    <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA]">
                      Pastikan bot dapat mengirim pesan ke tujuan arsip sebelum menyimpan workspace baru Anda.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
                      <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Workspace</p>
                      <p className="font-semibold truncate">{workspaceName}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
                      <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Bot Telegram</p>
                      <p className="font-mono font-semibold text-[#4F46E5] dark:text-[#818CF8] truncate">
                        @{activeBotUsername}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] space-y-1">
                      <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Tujuan Arsip</p>
                      <p className="font-semibold truncate">
                        {destinationLabel ||
                          (destinationType === 'channel' ? 'Private Channel' : 'Chat Pribadi')}
                      </p>
                    </div>
                  </div>

                  {verifiedOk && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>
                        Uji koneksi berhasil! Bot mengirim konfirmasi langsung ke tujuan arsip Anda.
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E6E8EC] dark:border-[#232329]">
                    <button
                      type="button"
                      disabled={verifyBusy || savingWorkspace}
                      onClick={handleVerifyConnection}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {verifyBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{verifyBusy ? 'Menguji...' : 'Uji Koneksi Bot'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={savingWorkspace || verifyBusy}
                      onClick={handleFinishWizard}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {savingWorkspace ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Menyimpan Workspace...</span>
                        </>
                      ) : (
                        <>
                          <span>Simpan &amp; Masuk ke Dashboard</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
