import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileImage,
  FolderPlus,
  Loader2,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  addPhotoToFolder,
  createFolderRecord,
  getOwnerGalleryKey,
} from '../services/firestoreGallery';
import { convertFileToFullQualityJpg, RAW_EXT_SET } from '../utils/clientConverter';
import {
  formatBytes,
  type AuthStatus,
  type FolderItem,
  type UploadFileProgress,
  type UserAccount,
} from '../types';

const ACCEPT_ALL_IMAGES_AND_RAW =
  'image/*,.dng,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.orf,.rw2,.rwl,.pef,.srw,.3fr,.raw,.dcr,.kdc,.mrw,.erf,.mef,.x3f,.iiq,.heic,.heif,.avif,.tiff,.tif,.webp,.bmp,.exr,.png,.jpg,.jpeg';

const UPLOAD_CONCURRENCY = 3;

interface UploadModalProps {
  isOpen: boolean;
  user: UserAccount;
  adminToken: string;
  folders: FolderItem[];
  initialFolderId?: string;
  workspaceId?: string | null;
  botUploadSeal?: string | null;
  telegramStatus: AuthStatus['telegram'];
  onClose: () => void;
  onUploadComplete: (folderId: string) => void;
  onFolderCreated: (folder: FolderItem) => void;
}

export function UploadModal({
  isOpen,
  user,
  adminToken,
  folders,
  initialFolderId,
  workspaceId,
  botUploadSeal,
  telegramStatus,
  onClose,
  onUploadComplete,
  onFolderCreated,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFolderId, setSelectedFolderId] = useState<string>(
    initialFolderId || folders[0]?.id || ''
  );
  const [files, setFiles] = useState<File[]>([]);
  const [fileProgresses, setFileProgresses] = useState<UploadFileProgress[]>([]);
  const [overallPercent, setOverallPercent] = useState<number>(0);
  const [transferSpeedText, setTransferSpeedText] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick inline folder creation
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderPublic, setNewFolderPublic] = useState(false);
  const [newFolderPin, setNewFolderPin] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);

  // Initialize folder selection when modal opens without resetting user's manual change
  useEffect(() => {
    if (!isOpen) return;
    if (initialFolderId && folders.some((f) => f.id === initialFolderId)) {
      setSelectedFolderId(initialFolderId);
      setCreatingFolder(false);
    } else if (folders.length > 0) {
      setSelectedFolderId((prev) =>
        prev && folders.some((f) => f.id === prev) ? prev : folders[0].id
      );
    } else {
      setSelectedFolderId('');
      setCreatingFolder(true);
    }
  }, [isOpen, initialFolderId, folders]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isUploading && !isCompleting) {
        forceResetAndClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isUploading, isCompleting]);

  if (!isOpen) return null;

  const forceResetAndClose = () => {
    setFiles([]);
    setFileProgresses([]);
    setOverallPercent(0);
    setTransferSpeedText('');
    setErrorMsg(null);
    setIsUploading(false);
    setIsCompleting(false);
    onClose();
  };

  const handleUserClose = () => {
    if (isUploading || isCompleting) return;
    forceResetAndClose();
  };

  const appendFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming);
    if (arr.length === 0) return;

    const exceeded = files.length + arr.length > 100;
    const combined = [...files, ...arr].slice(0, 100);

    setErrorMsg(
      exceeded ? 'Maksimal 100 foto per unggahan. Sebagian berkas di luar batas dilewati.' : null
    );
    setFiles(combined);
    setFileProgresses((prev) =>
      combined.map((f, idx) => {
        if (idx < prev.length && prev[idx].filename === f.name && prev[idx].size === f.size) {
          return prev[idx];
        }
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        return {
          localId: `${f.name}-${idx}-${f.size}-${Math.random().toString(16).slice(2, 6)}`,
          filename: f.name,
          size: f.size,
          format: (ext || 'IMG').toUpperCase(),
          isRaw: RAW_EXT_SET.has(ext),
          stage: 'queued' as const,
          percent: 0,
          message: 'Menunggu antrean',
        };
      })
    );
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      appendFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isUploading && e.dataTransfer.files) {
      appendFiles(e.dataTransfer.files);
    }
  };

  const removeFileAt = (index: number) => {
    if (isUploading) return;
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setFileProgresses((prev) => prev.filter((_, i) => i !== index));
  };

  const updateFileState = (
    idx: number,
    patch: Partial<Pick<UploadFileProgress, 'stage' | 'percent' | 'message'>>
  ) => {
    setFileProgresses((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleCreateQuickFolder = async () => {
    if (newFolderName.trim().length < 2) {
      setErrorMsg('Nama folder baru minimal 2 karakter.');
      return;
    }
    if (!newFolderPublic && !/^\d{4,16}$/.test(newFolderPin.trim())) {
      setErrorMsg('PIN folder wajib berupa angka 4 hingga 16 digit.');
      return;
    }
    setSavingFolder(true);
    setErrorMsg(null);
    try {
      const created = await createFolderRecord({
        name: newFolderName.trim(),
        description: '',
        isPublic: newFolderPublic,
        visibility: newFolderPublic ? 'public' : 'protected',
        pin: newFolderPublic ? '' : newFolderPin.trim(),
        ownerId: user.id,
        ownerName: user.name || user.email.split('@')[0] || 'Fotografer',
        workspaceId: workspaceId || null,
      });
      onFolderCreated(created);
      setSelectedFolderId(created.id);
      setCreatingFolder(false);
      setNewFolderName('');
      setNewFolderPin('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat folder baru di Firestore.');
    } finally {
      setSavingFolder(false);
    }
  };

  const runUploadIndices = async (targetIndices: number[]) => {
    const targetFolder = folders.find((f) => f.id === selectedFolderId);
    if (!targetFolder) {
      setErrorMsg('Pilih folder tujuan terlebih dahulu.');
      return;
    }
    if (targetIndices.length === 0) {
      setErrorMsg('Tidak ada berkas yang perlu diunggah.');
      return;
    }

    setIsUploading(true);
    setIsCompleting(false);
    setErrorMsg(null);
    setTransferSpeedText('');

    let galleryKey = 'public';
    try {
      galleryKey = targetFolder.isPublic
        ? 'public'
        : await getOwnerGalleryKey(targetFolder.id);
    } catch {
      setErrorMsg('Gagal membaca konfigurasi kunci folder.');
      setIsUploading(false);
      return;
    }

    const totalAll = files.length;
    const progressByIdx = new Map<number, number>();
    for (let idx = 0; idx < totalAll; idx++) {
      const wasDone = fileProgresses[idx]?.stage === 'done';
      progressByIdx.set(idx, wasDone ? 100 : 0);
      if (!wasDone) {
        updateFileState(idx, {
          stage: 'queued',
          percent: 0,
          message: 'Menunggu giliran...',
        });
      }
    }

    const recomputeOverall = () => {
      let sum = 0;
      progressByIdx.forEach((v) => {
        sum += v;
      });
      setOverallPercent(Math.round(sum / Math.max(1, totalAll)));
    };
    recomputeOverall();

    const startTimeBatch = Date.now();
    let totalBytesSent = 0;
    let successCount = 0;
    let failCount = 0;
    let lastError = '';
    let cursor = 0;

    // Serialize heavy RAW decode/canvas steps so mobile browsers don't spike RAM across 3 concurrent 35MB+ buffers
    let conversionTail: Promise<void> = Promise.resolve();
    const runSerializedConversion = async <T,>(fn: () => Promise<T>): Promise<T> => {
      const prev = conversionTail;
      let release!: () => void;
      conversionTail = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    };

    const uploadSingleAttempt = (
      i: number,
      freshToken: string,
      blob: Blob,
      thumbBlob: Blob | undefined,
      cleanJpgName: string,
      caption: string
    ) =>
      new Promise<{
        storageProvider: string;
        telegramFileId: string;
        thumbTelegramFileId?: string;
        fileSize: number;
      }>((resolve, reject) => {
        const fd = new FormData();
        fd.append('photo', blob, cleanJpgName);
        if (thumbBlob) {
          fd.append('thumb', thumbBlob, 'thumb.jpg');
        }
        fd.append('filename', cleanJpgName);
        fd.append('caption', caption);
        if (workspaceId) {
          fd.append('workspaceId', workspaceId);
        }
        if (botUploadSeal) {
          fd.append('uploadSeal', botUploadSeal);
        }

        let prevLoaded = 0;
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/telegram/upload');
        xhr.setRequestHeader('Authorization', `Bearer ${freshToken}`);

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const delta = Math.max(0, ev.loaded - prevLoaded);
            prevLoaded = ev.loaded;
            totalBytesSent += delta;

            const ratio = ev.loaded / ev.total;
            const filePct = Math.round(55 + ratio * 38);
            updateFileState(i, {
              stage: 'uploading_telegram',
              percent: filePct,
              message: 'Mengirim ke Bot Telegram...',
            });
            progressByIdx.set(i, filePct);
            recomputeOverall();

            const elapsed = Math.max(0.25, (Date.now() - startTimeBatch) / 1000);
            const mbps = totalBytesSent / (1024 * 1024) / elapsed;
            setTransferSpeedText(`${mbps.toFixed(1)} MB/s`);
          }
        };

        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as {
              storageProvider?: string;
              telegramFileId?: string;
              thumbTelegramFileId?: string;
              fileSize?: number;
              retryAfter?: number;
              error?: string;
              errorMessage?: string;
              message?: string;
            };
            if (xhr.status >= 200 && xhr.status < 300 && parsed.telegramFileId) {
              resolve({
                storageProvider: parsed.storageProvider || 'telegram',
                telegramFileId: parsed.telegramFileId,
                thumbTelegramFileId: parsed.thumbTelegramFileId || undefined,
                fileSize: parsed.fileSize || blob.size,
              });
            } else {
              const detail = parsed.error || parsed.errorMessage || parsed.message;
              const err = new Error(
                detail || `Gagal menyimpan ke Telegram (HTTP ${xhr.status}).`
              ) as Error & { retryAfter?: number };
              if (xhr.status === 429 || typeof parsed.retryAfter === 'number') {
                const match = detail?.match(/retry after (\d+)/i);
                err.retryAfter = Math.max(
                  1,
                  parsed.retryAfter || (match ? Number(match[1]) : 5)
                );
              }
              reject(err);
            }
          } catch {
            reject(
              new Error(
                `Endpoint /api/telegram/upload merespons HTTP ${xhr.status} (bukan JSON valid).`
              )
            );
          }
        };

        xhr.onerror = () => reject(new Error('Koneksi jaringan terputus saat mengunggah.'));
        xhr.send(fd);
      });

    const worker = async () => {
      while (cursor < targetIndices.length) {
        const i = targetIndices[cursor++];
        const file = files[i];
        if (!file) continue;
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        const isRaw = RAW_EXT_SET.has(ext);

        try {
          updateFileState(i, {
            stage: 'metadata',
            percent: 15,
            message: isRaw
              ? `Menyiapkan RAW ${ext.toUpperCase()}...`
              : 'Membaca metadata EXIF...',
          });
          progressByIdx.set(i, 15);
          recomputeOverall();

          const converted = isRaw
            ? await runSerializedConversion(async () => {
                updateFileState(i, {
                  stage: 'converting',
                  percent: 35,
                  message: `Konversi RAW ${ext.toUpperCase()} → JPG + EXIF...`,
                });
                progressByIdx.set(i, 35);
                recomputeOverall();
                return convertFileToFullQualityJpg(file);
              })
            : await (async () => {
                updateFileState(i, {
                  stage: 'converting',
                  percent: 35,
                  message: 'Mengoptimalkan JPG + EXIF...',
                });
                progressByIdx.set(i, 35);
                recomputeOverall();
                return convertFileToFullQualityJpg(file);
              })();

          const title =
            file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || file.name;
          const cleanJpgName = `${
            file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'photo'
          }.jpg`;
          const caption = `${title} · Folder: ${targetFolder.name} · Asal: ${converted.originalFormat}`;

          updateFileState(i, {
            stage: 'uploading_telegram',
            percent: 55,
            message: 'Mengirim ke Bot Telegram...',
          });

          let tgResult: {
            storageProvider: string;
            telegramFileId: string;
            thumbTelegramFileId?: string;
            fileSize: number;
          } | null = null;

          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const freshToken = (await auth.currentUser?.getIdToken()) || adminToken;
              tgResult = await uploadSingleAttempt(
                i,
                freshToken,
                converted.blob,
                converted.thumbBlob,
                cleanJpgName,
                caption
              );
              break;
            } catch (uploadErr) {
              const retryAfter = (uploadErr as { retryAfter?: number }).retryAfter;
              if (retryAfter && attempt < 2) {
                const waitSec = Math.min(30, retryAfter + 1);
                updateFileState(i, {
                  stage: 'uploading_telegram',
                  percent: 55,
                  message: `Antre batas Telegram (${waitSec} dtk)...`,
                });
                await new Promise((r) => setTimeout(r, waitSec * 1000));
                continue;
              }
              throw uploadErr;
            }
          }

          if (!tgResult) {
            throw new Error('Gagal mengirim ke Bot Telegram.');
          }

          updateFileState(i, {
            stage: 'uploading',
            percent: 96,
            message: 'Menyimpan metadata ke galeri...',
          });
          progressByIdx.set(i, 96);
          recomputeOverall();

          await addPhotoToFolder({
            folder: targetFolder,
            galleryKey,
            ownerId: user.id,
            title,
            originalFilename: file.name,
            originalFormat: converted.originalFormat,
            wasRaw: converted.wasRaw,
            fileSize: tgResult.fileSize,
            width: converted.width,
            height: converted.height,
            telegramFileId: tgResult.telegramFileId,
            thumbTelegramFileId: tgResult.thumbTelegramFileId,
            metadataPreserved: converted.metadataPreserved,
            exif: converted.exif,
          });

          successCount++;
          progressByIdx.set(i, 100);
          updateFileState(i, {
            stage: 'done',
            percent: 100,
            message: 'Selesai',
          });
          recomputeOverall();
        } catch (err) {
          failCount++;
          const msg = err instanceof Error ? err.message : 'Gagal memproses berkas.';
          lastError = msg;
          progressByIdx.set(i, 100);
          updateFileState(i, {
            stage: 'error',
            percent: 100,
            message: msg,
          });
          recomputeOverall();
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(UPLOAD_CONCURRENCY, targetIndices.length) },
      () => worker()
    );
    await Promise.all(workers);

    if (failCount === 0) {
      setOverallPercent(100);
      setIsCompleting(true);
      onUploadComplete(targetFolder.id);
      await new Promise((r) => setTimeout(r, 420));
      forceResetAndClose();
      return;
    }

    setIsUploading(false);
    setErrorMsg(lastError || `${failCount} berkas gagal diunggah.`);
    if (successCount > 0) {
      onUploadComplete(targetFolder.id);
    }
  };

  const startUpload = () => {
    const pendingIndices = fileProgresses
      .map((item, idx) => (item.stage !== 'done' ? idx : -1))
      .filter((idx) => idx >= 0);
    void runUploadIndices(pendingIndices);
  };

  const retryFailed = () => {
    const failedIndices = fileProgresses
      .map((item, idx) => (item.stage === 'error' ? idx : -1))
      .filter((idx) => idx >= 0);
    void runUploadIndices(failedIndices);
  };

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);
  const rawCount = fileProgresses.filter((f) => f.isRaw).length;
  const failedItems = fileProgresses.filter((f) => f.stage === 'error');
  const failedCount = failedItems.length;
  const doneCount = fileProgresses.filter((f) => f.stage === 'done').length;
  const activeItems = fileProgresses.filter(
    (f) => f.stage !== 'queued' && f.stage !== 'done' && f.stage !== 'error'
  );
  const activePrimary = activeItems[0];

  const showLoadingScreen = isUploading || isCompleting;
  const showErrorScreen = !showLoadingScreen && failedCount > 0;

  // Circular SVG progress ring math
  const ringSize = 112;
  const strokeWidth = 6;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, overallPercent));
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Modal Unggah Foto"
      onClick={handleUserClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[88dvh] flex flex-col bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-[#111827] dark:text-[#F4F4F5] tracking-tight truncate">
              {showLoadingScreen
                ? isCompleting
                  ? 'Unggahan Selesai'
                  : 'Mengunggah Foto'
                : showErrorScreen
                ? 'Sebagian Unggahan Gagal'
                : 'Unggah Foto'}
            </h2>
            <p className="text-[11px] sm:text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5 truncate">
              {telegramStatus.configured
                ? `Bot Telegram aktif${telegramStatus.botUsername ? ` (@${telegramStatus.botUsername})` : ''}`
                : telegramStatus.error ||
                  'Pastikan TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID aktif di Environment Variables'}
            </p>
          </div>
          {!showLoadingScreen && (
            <button
              type="button"
              onClick={handleUserClose}
              className="p-2 text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] hover:bg-[#F8F9FA] dark:hover:bg-white/5 rounded-lg transition-colors cursor-pointer shrink-0"
              aria-label="Tutup modal unggah"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        {showLoadingScreen ? (
          <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 sm:py-12 text-center space-y-6">
            {/* Circular Progress Ring */}
            <div className="relative flex items-center justify-center">
              <svg
                width={ringSize}
                height={ringSize}
                viewBox={`0 0 ${ringSize} ${ringSize}`}
                className="-rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={strokeWidth}
                  className="text-[#E6E8EC] dark:text-[#232329]"
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className={`transition-all duration-300 ease-out ${
                    isCompleting
                      ? 'text-emerald-500'
                      : 'text-[#4F46E5] dark:text-[#6366F1]'
                  }`}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {isCompleting ? (
                  <Check className="w-8 h-8 text-emerald-500" />
                ) : (
                  <span className="text-2xl font-semibold font-mono tabular-nums tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                    {clampedPct}%
                  </span>
                )}
              </div>
            </div>

            {/* Loading Copy & Unified Bar */}
            <div className="w-full max-w-sm space-y-3">
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  {isCompleting
                    ? `${files.length} foto berhasil diunggah`
                    : activePrimary
                    ? activePrimary.message
                    : 'Mempersiapkan antrean unggahan...'}
                </p>
                <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                  {isCompleting
                    ? 'Menutup jendela dan menyinkronkan galeri...'
                    : `${doneCount} dari ${files.length} selesai${
                        transferSpeedText ? ` · ${transferSpeedText}` : ''
                      }`}
                </p>
              </div>

              <div className="w-full h-1.5 bg-[#E6E8EC] dark:bg-[#232329] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ease-out ${
                    isCompleting
                      ? 'bg-emerald-500'
                      : 'bg-[#4F46E5] dark:bg-[#6366F1]'
                  }`}
                  style={{ width: `${clampedPct}%` }}
                />
              </div>

              {!isCompleting && activeItems.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  {activeItems.slice(0, 3).map((item) => (
                    <div
                      key={item.localId}
                      className="flex items-center justify-center gap-2 text-xs text-[#6B7280] dark:text-[#A1A1AA]"
                    >
                      <Loader2 className="w-3.5 h-3.5 text-[#4F46E5] dark:text-[#6366F1] animate-spin shrink-0" />
                      <span className="truncate max-w-[220px] font-medium text-[#111827] dark:text-[#F4F4F5]">
                        {item.filename}
                      </span>
                      <span className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] shrink-0">
                        · {item.format}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : showErrorScreen ? (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <div
              role="alert"
              className="flex items-start gap-2.5 px-4 py-3 text-xs rounded-xl bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">
                  {doneCount > 0
                    ? `${doneCount} foto berhasil tersimpan, tetapi ${failedCount} berkas gagal diproses.`
                    : `${failedCount} berkas gagal diproses.`}
                </p>
                {errorMsg && <p className="opacity-90">{errorMsg}</p>}
              </div>
            </div>

            <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] border-t border-b border-[#E6E8EC] dark:border-[#232329]">
              {failedItems.map((item) => (
                <div key={item.localId} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                      {item.filename}
                    </p>
                    <p className="text-[11px] text-[#BE123C] dark:text-[#FDA4AF]">
                      {item.message}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] shrink-0">
                    {item.format} · {formatBytes(item.size)}
                  </span>
                </div>
              ))}
            </div>

            {doneCount > 0 && (
              <p className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{doneCount} foto lainnya sudah masuk ke folder tujuan.</span>
              </p>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {/* Folder Destination */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="upload-folder-select"
                  className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
                >
                  Folder Tujuan
                </label>
                <button
                  type="button"
                  onClick={() => setCreatingFolder((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{creatingFolder ? 'Batal Buat Folder' : 'Buat Folder Baru'}</span>
                </button>
              </div>

              {creatingFolder ? (
                <div className="p-4 bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] rounded-xl space-y-3">
                  <input
                    type="text"
                    maxLength={80}
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Nama folder (mis. Pernikahan Raka & Tari)"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] rounded-lg focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                  />
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-[#111827] dark:text-[#F4F4F5] cursor-pointer">
                      <input
                        type="radio"
                        className="accent-[#4F46E5]"
                        checked={!newFolderPublic}
                        onChange={() => setNewFolderPublic(false)}
                      />
                      <span>Dilindungi Kata Sandi</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-[#111827] dark:text-[#F4F4F5] cursor-pointer">
                      <input
                        type="radio"
                        className="accent-[#4F46E5]"
                        checked={newFolderPublic}
                        onChange={() => setNewFolderPublic(true)}
                      />
                      <span>Galeri Publik</span>
                    </label>
                  </div>
                  {!newFolderPublic && (
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete="off"
                      maxLength={16}
                      value={newFolderPin}
                      onChange={(e) =>
                        setNewFolderPin(e.target.value.replace(/\D/g, '').slice(0, 16))
                      }
                      placeholder="PIN angka folder (4–16 digit)"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] rounded-lg focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1]"
                    />
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleCreateQuickFolder}
                      disabled={savingFolder}
                      className="px-4 py-1.5 text-xs font-medium text-white dark:text-[#111827] bg-[#111827] dark:bg-[#F4F4F5] hover:opacity-90 rounded-lg transition-opacity disabled:opacity-60 cursor-pointer"
                    >
                      {savingFolder ? 'Menyimpan...' : 'Simpan Folder'}
                    </button>
                  </div>
                </div>
              ) : (
                <select
                  id="upload-folder-select"
                  value={selectedFolderId}
                  onChange={(e) => setSelectedFolderId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] rounded-lg focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1] text-[#111827] dark:text-[#F4F4F5]"
                >
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (
                      {f.isPublic
                        ? 'Publik'
                        : f.visibility === 'private'
                        ? 'Privat'
                        : 'Kata Sandi'}
                      )
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-xl transition-colors cursor-pointer ${
                files.length > 0 ? 'px-4 py-3' : 'p-8 text-center'
              } ${
                isDragging
                  ? 'border-[#4F46E5] bg-[#EEF2FF]/70 dark:bg-indigo-950/30'
                  : 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:border-[#4F46E5]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_ALL_IMAGES_AND_RAW}
                onChange={handleFileInput}
                className="hidden"
              />
              {files.length > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <UploadCloud className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1] shrink-0" />
                    <span className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                      Tambah foto lain ({files.length}/100 dipilih)
                    </span>
                  </div>
                  <span className="px-2.5 py-1 text-[11px] font-medium text-[#111827] dark:text-[#F4F4F5] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-md shrink-0">
                    + Pilih File
                  </span>
                </div>
              ) : (
                <>
                  <UploadCloud className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] mb-2.5" />
                  <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
                    Seret foto ke sini atau klik untuk memilih
                  </p>
                  <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-1.5 leading-relaxed">
                    Mendukung JPG, PNG, WebP, HEIC, serta RAW (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2) hingga 100 berkas dengan EXIF asli terjaga.
                  </p>
                </>
              )}
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Clean Staged Queue List (No progress bars, no percentages) */}
            {fileProgresses.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <span className="font-mono tabular-nums truncate">
                    {fileProgresses.length} berkas · {formatBytes(totalSize)}
                    {rawCount > 0 ? ` · ${rawCount} RAW → JPG EXIF` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setFileProgresses([]);
                      setErrorMsg(null);
                    }}
                    className="hover:text-[#111827] dark:hover:text-[#F4F4F5] underline shrink-0 cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>

                <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] border-t border-b border-[#E6E8EC] dark:border-[#232329] max-h-56 overflow-y-auto">
                  {fileProgresses.map((item, idx) => (
                    <div
                      key={item.localId}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex items-center gap-2.5">
                        <FileImage className="w-4 h-4 text-[#6B7280] dark:text-[#71717A] shrink-0" />
                        <span className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                          {item.filename}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                          {item.format} · {formatBytes(item.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeFileAt(idx)}
                          className="p-1 text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] rounded-md transition-colors cursor-pointer"
                          aria-label={`Hapus ${item.filename}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-between gap-3">
          {showLoadingScreen ? (
            <span className="w-full text-center text-[11px] text-[#6B7280] dark:text-[#71717A]">
              {isCompleting
                ? 'Semua foto tersimpan aman di galeri.'
                : 'Mohon tunggu, jendela akan tertutup otomatis setelah unggahan selesai.'}
            </span>
          ) : (
            <>
              <span className="hidden sm:inline text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
                Kualitas penuh · Metadata EXIF terjaga
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={handleUserClose}
                  className="px-4 py-2 text-xs font-medium text-[#111827] dark:text-[#F4F4F5] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
                >
                  Tutup
                </button>

                {showErrorScreen ? (
                  <button
                    type="button"
                    onClick={retryFailed}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ulangi ({failedCount})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startUpload}
                    disabled={files.length === 0 || doneCount === files.length}
                    className="px-4 py-2 text-xs font-medium text-white dark:text-[#111827] bg-[#111827] dark:bg-[#F4F4F5] hover:opacity-90 rounded-lg transition-opacity disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {files.length > 1
                      ? `Unggah (${files.length - doneCount})`
                      : 'Unggah Foto'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
