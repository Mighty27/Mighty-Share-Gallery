import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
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
  telegramStatus,
  onClose,
  onUploadComplete,
  onFolderCreated,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFolderId, setSelectedFolderId] = useState<string>(initialFolderId || folders[0]?.id || '');
  const [files, setFiles] = useState<File[]>([]);
  const [fileProgresses, setFileProgresses] = useState<UploadFileProgress[]>([]);
  const [overallPercent, setOverallPercent] = useState<number>(0);
  const [transferSpeedText, setTransferSpeedText] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [batchStatus, setBatchStatus] = useState<string | null>(null);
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
      if (e.key === 'Escape' && !isUploading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isUploading, onClose]);

  if (!isOpen) return null;

  const appendFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming);
    if (arr.length === 0) return;

    const exceeded = files.length + arr.length > 100;
    const combined = [...files, ...arr].slice(0, 100);

    setErrorMsg(
      exceeded ? 'Maksimal 100 foto per unggahan. Sebagian berkas di luar batas dilewati.' : null
    );
    setBatchStatus(null);
    setFiles(combined);
    setFileProgresses((prev) => {
      const next = combined.map((f, idx) => {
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
          message: 'Siap diunggah',
        };
      });
      return next;
    });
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
    setErrorMsg(null);
    setBatchStatus('Mempersiapkan antrean unggahan paralel...');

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
      progressByIdx.set(idx, fileProgresses[idx]?.stage === 'done' ? 100 : 0);
    }

    const recomputeOverall = () => {
      let sum = 0;
      progressByIdx.forEach((v) => {
        sum += v;
      });
      setOverallPercent(Math.round(sum / Math.max(1, totalAll)));
    };

    const startTimeBatch = Date.now();
    let totalBytesSent = 0;
    let successCount = 0;
    let failCount = 0;
    let lastError = '';
    let cursor = 0;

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
              ? `RAW (${ext.toUpperCase()}) — membaca EXIF...`
              : 'Mengekstrak EXIF...',
          });
          progressByIdx.set(i, 15);
          recomputeOverall();

          updateFileState(i, {
            stage: 'converting',
            percent: 35,
            message: isRaw
              ? `Konversi RAW ${ext.toUpperCase()} → JPG + EXIF...`
              : 'Mengonversi ke JPG Kualitas Penuh...',
          });
          progressByIdx.set(i, 35);
          recomputeOverall();

          const converted = await convertFileToFullQualityJpg(file);
          const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || file.name;
          const cleanJpgName = `${file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'photo'}.jpg`;
          const caption = `${title} · Folder: ${targetFolder.name} · Asal: ${converted.originalFormat}`;

          updateFileState(i, {
            stage: 'uploading_telegram',
            percent: 55,
            message: 'Mengirim ke Bot Telegram...',
          });

          const freshToken = (await auth.currentUser?.getIdToken()) || adminToken;
          const fd = new FormData();
          fd.append('photo', converted.blob, cleanJpgName);
          if (converted.thumbBlob) {
            fd.append('thumb', converted.thumbBlob, 'thumb.jpg');
          }
          fd.append('filename', cleanJpgName);
          fd.append('caption', caption);

          let prevLoaded = 0;
          const tgResult = await new Promise<{
            storageProvider: string;
            telegramFileId: string;
            thumbTelegramFileId?: string;
            fileSize: number;
          }>((resolve, reject) => {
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
                setTransferSpeedText(`${mbps.toFixed(1)} MB/s · ${UPLOAD_CONCURRENCY} paralel`);
              }
            };

            xhr.onload = () => {
              try {
                const parsed = JSON.parse(xhr.responseText || '{}') as {
                  storageProvider?: string;
                  telegramFileId?: string;
                  thumbTelegramFileId?: string;
                  fileSize?: number;
                  error?: string;
                  errorMessage?: string;
                  message?: string;
                };
                if (xhr.status >= 200 && xhr.status < 300 && parsed.telegramFileId) {
                  resolve({
                    storageProvider: parsed.storageProvider || 'telegram',
                    telegramFileId: parsed.telegramFileId,
                    thumbTelegramFileId: parsed.thumbTelegramFileId || undefined,
                    fileSize: parsed.fileSize || converted.blob.size,
                  });
                } else {
                  const detail = parsed.error || parsed.errorMessage || parsed.message;
                  reject(
                    new Error(detail || `Gagal menyimpan ke Telegram (HTTP ${xhr.status}).`)
                  );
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
            message:
              tgResult.storageProvider === 'telegram'
                ? 'Tersimpan di Bot Telegram (JPG + EXIF)'
                : 'Tersimpan di penyimpanan lokal',
          });
          setBatchStatus(
            `Selesai ${successCount}/${targetIndices.length} pada batch ini (${failCount} gagal)`
          );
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

    if (failCount > 0 && successCount === 0) {
      setErrorMsg(lastError || 'Seluruh berkas gagal diunggah.');
      setBatchStatus(`${failCount} berkas gagal. Anda dapat menekan "Ulangi yang Gagal".`);
    } else if (failCount > 0) {
      setErrorMsg(lastError);
      setBatchStatus(
        `${successCount} foto berhasil diarsipkan (${failCount} berkas gagal). Tekan "Ulangi yang Gagal" untuk mencoba kembali.`
      );
      onUploadComplete(targetFolder.id);
    } else {
      setOverallPercent(100);
      setBatchStatus(
        `${successCount} foto selesai dikonversi ke JPG kualitas penuh dengan metadata EXIF terjaga.`
      );
      onUploadComplete(targetFolder.id);
    }

    setIsUploading(false);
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

  const resetAndClose = () => {
    if (isUploading) return;
    setFiles([]);
    setFileProgresses([]);
    setOverallPercent(0);
    setTransferSpeedText('');
    setBatchStatus(null);
    setErrorMsg(null);
    onClose();
  };

  const totalSize = files.reduce((acc, f) => acc + f.size, 0);
  const failedCount = fileProgresses.filter((f) => f.stage === 'error').length;
  const doneCount = fileProgresses.filter((f) => f.stage === 'done').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 pt-4 pb-24 sm:p-6 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Modal Unggah Foto"
      onClick={resetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[calc(100dvh-7rem)] sm:max-h-[88dvh] flex flex-col bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-[#111827] dark:text-[#F4F4F5] tracking-tight truncate">
              Unggah Foto &amp; Konversi RAW
            </h2>
            <p className="text-[11px] sm:text-xs text-[#6B7280] dark:text-[#71717A] mt-0.5 truncate">
              {telegramStatus.configured
                ? `Bot Telegram aktif${telegramStatus.botUsername ? ` (@${telegramStatus.botUsername})` : ''} · ${UPLOAD_CONCURRENCY} paralel`
                : telegramStatus.error ||
                  'Pastikan TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID aktif di Environment Variables'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={isUploading}
            className="p-2 text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] hover:bg-[#F8F9FA] dark:hover:bg-white/5 rounded-lg transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            aria-label="Tutup modal unggah"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Folder Destination */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="upload-folder-select"
                className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
              >
                Folder Tujuan
              </label>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setCreatingFolder((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline disabled:opacity-50 cursor-pointer"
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
                disabled={isUploading}
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] rounded-lg focus:outline-none focus:border-[#4F46E5] dark:focus:border-[#6366F1] text-[#111827] dark:text-[#F4F4F5]"
              >
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.isPublic ? 'Publik' : f.visibility === 'private' ? 'Privat' : 'Kata Sandi'})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isUploading && fileInputRef.current?.click()}
            className={`border border-dashed rounded-xl transition-colors ${
              files.length > 0 ? 'px-3.5 py-2.5' : 'p-7 text-center'
            } ${
              isUploading
                ? 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] cursor-default'
                : isDragging
                ? 'border-[#4F46E5] bg-[#EEF2FF]/70 dark:bg-indigo-950/30 cursor-pointer'
                : 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:border-[#4F46E5]/60 cursor-pointer'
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
                    {isUploading
                      ? `Mengunggah ${files.length} foto...`
                      : `Tambah foto lagi (${files.length}/100 siap)`}
                  </span>
                </div>
                {!isUploading && (
                  <span className="px-2.5 py-1 text-[11px] font-medium text-[#111827] dark:text-[#F4F4F5] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-md shrink-0">
                    + Pilih File
                  </span>
                )}
              </div>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] mb-2.5" />
                <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
                  Seret beberapa foto ke sini atau klik untuk memilih berkas
                </p>
                <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-1.5 leading-relaxed">
                  Mendukung JPG, PNG, WebP, HEIC, TIFF, AVIF, serta format kamera RAW (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2) hingga 100 foto sekaligus.
                </p>
              </>
            )}
          </div>

          {/* Overall Progress Bar */}
          {(isUploading || overallPercent > 0) && (
            <div className="p-4 bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                  {batchStatus || 'Memproses unggahan...'}
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#4F46E5] dark:text-[#6366F1] shrink-0">
                  {overallPercent}%
                </span>
              </div>
              <div className="w-full h-2 bg-[#E6E8EC] dark:bg-[#232329] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#4F46E5] dark:bg-[#6366F1] transition-all duration-200"
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
              {transferSpeedText && (
                <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                  {transferSpeedText}
                </p>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Queue List */}
          {fileProgresses.length > 0 && (
            <div className="space-y-2.5">
              {fileProgresses.some((f) => f.isRaw) && (
                <div className="px-3.5 py-2.5 text-xs rounded-lg bg-[#EEF2FF] text-[#3730A3] dark:bg-indigo-950/50 dark:text-indigo-200 border border-indigo-200/80 dark:border-indigo-900/60">
                  <span className="font-semibold">
                    {fileProgresses.filter((f) => f.isRaw).length} berkas RAW terdeteksi
                  </span>{' '}
                  (
                  {Array.from(
                    new Set(fileProgresses.filter((f) => f.isRaw).map((f) => f.format))
                  ).join(', ')}
                  ) — dikonversi otomatis ke JPG kualitas penuh dengan metadata EXIF asli.
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-[#6B7280] dark:text-[#71717A]">
                <span className="font-mono tabular-nums">
                  {fileProgresses.length} berkas · {formatBytes(totalSize)}
                  {doneCount > 0 ? ` · ${doneCount} sukses` : ''}
                  {failedCount > 0 ? ` · ${failedCount} gagal` : ''}
                </span>
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setFileProgresses([]);
                      setOverallPercent(0);
                      setBatchStatus(null);
                      setErrorMsg(null);
                    }}
                    className="hover:text-[#111827] dark:hover:text-[#F4F4F5] underline cursor-pointer"
                  >
                    Kosongkan
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] border border-[#E6E8EC] dark:border-[#232329] rounded-xl overflow-hidden bg-white dark:bg-[#0A0A0B]">
                {fileProgresses.map((item, idx) => (
                  <div key={item.localId} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex items-center gap-2">
                        {item.stage === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                        ) : item.stage === 'error' ? (
                          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                        ) : item.stage !== 'queued' ? (
                          <Loader2 className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1] animate-spin shrink-0" />
                        ) : null}
                        <span className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5] truncate">
                          {item.filename}
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
                          {item.isRaw ? `RAW → JPG` : item.format} · {formatBytes(item.size)}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-medium text-[#111827] dark:text-[#F4F4F5] w-9 text-right">
                          {item.percent}%
                        </span>
                        {!isUploading && (
                          <button
                            type="button"
                            onClick={() => removeFileAt(idx)}
                            className="text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
                            aria-label={`Hapus ${item.filename}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-1.5 bg-[#F3F4F6] dark:bg-[#232329] rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            item.stage === 'error'
                              ? 'bg-rose-500'
                              : item.stage === 'done'
                              ? 'bg-emerald-500'
                              : 'bg-[#4F46E5] dark:bg-[#6366F1]'
                          }`}
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-[#6B7280] dark:text-[#71717A] truncate max-w-[180px] sm:max-w-[220px]">
                        {item.message}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer — compact & mobile-safe */}
        <div className="px-4 sm:px-6 py-3 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-between gap-2">
          <span className="hidden sm:inline text-[11px] text-[#6B7280] dark:text-[#71717A] truncate">
            Kualitas 100% · EXIF dipertahankan · Antrean paralel
          </span>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={resetAndClose}
              disabled={isUploading}
              className="px-3.5 py-2 text-xs font-medium text-[#111827] dark:text-[#F4F4F5] bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] hover:opacity-90 rounded-lg transition-opacity disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {doneCount > 0 && failedCount === 0 && doneCount === files.length && !isUploading
                ? 'Selesai'
                : 'Tutup'}
            </button>

            {failedCount > 0 && !isUploading && (
              <button
                type="button"
                onClick={retryFailed}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Ulangi ({failedCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={startUpload}
              disabled={isUploading || files.length === 0 || doneCount === files.length}
              className="px-4 py-2 text-xs font-medium text-white dark:text-[#111827] bg-[#111827] dark:bg-[#F4F4F5] hover:opacity-90 rounded-lg transition-opacity disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {isUploading
                ? 'Mengunggah...'
                : files.length > 1
                ? `Unggah (${files.length - doneCount})`
                : 'Unggah Foto'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
