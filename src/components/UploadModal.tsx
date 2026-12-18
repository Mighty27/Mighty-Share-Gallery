import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderPlus,
  Loader2,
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

  useEffect(() => {
    if (isOpen) {
      if (initialFolderId && folders.some((f) => f.id === initialFolderId)) {
        setSelectedFolderId(initialFolderId);
        setCreatingFolder(false);
      } else if (folders.length > 0) {
        if (!selectedFolderId || !folders.some((f) => f.id === selectedFolderId)) {
          setSelectedFolderId(folders[0].id);
        }
      } else {
        setSelectedFolderId('');
        setCreatingFolder(true);
      }
    }
  }, [isOpen, initialFolderId, folders, selectedFolderId]);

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
    setFileProgresses(
      combined.map((f, idx) => {
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        return {
          localId: `${f.name}-${idx}-${f.size}`,
          filename: f.name,
          size: f.size,
          format: (ext || 'IMG').toUpperCase(),
          isRaw: RAW_EXT_SET.has(ext),
          stage: 'queued',
          percent: 0,
          message: 'Siap diunggah',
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
    if (!newFolderPublic && (newFolderPin.trim().length < 4 || newFolderPin.trim().length > 12)) {
      setErrorMsg('PIN folder privat harus 4 hingga 12 karakter.');
      return;
    }
    setSavingFolder(true);
    setErrorMsg(null);
    try {
      const created = await createFolderRecord({
        name: newFolderName.trim(),
        description: '',
        isPublic: newFolderPublic,
        pin: newFolderPublic ? '' : newFolderPin.trim(),
        ownerId: user.id,
        ownerName: user.name || user.email.split('@')[0] || 'Fotografer',
      });
      onFolderCreated(created);
      setSelectedFolderId(created.id);
      setCreatingFolder(false);
      setNewFolderName('');
      setNewFolderPin('');
    } catch {
      setErrorMsg('Gagal membuat folder baru di Firestore.');
    } finally {
      setSavingFolder(false);
    }
  };

  const startUpload = async () => {
    const targetFolder = folders.find((f) => f.id === selectedFolderId);
    if (!targetFolder) {
      setErrorMsg('Pilih folder tujuan terlebih dahulu.');
      return;
    }
    if (files.length === 0) {
      setErrorMsg('Pilih minimal 1 foto untuk diunggah.');
      return;
    }

    setIsUploading(true);
    setErrorMsg(null);
    setBatchStatus('Mempersiapkan unggahan & memeriksa kunci folder...');
    setOverallPercent(2);

    let galleryKey = targetFolder.isPublic ? 'public' : 'public';
    try {
      galleryKey = targetFolder.isPublic
        ? 'public'
        : await getOwnerGalleryKey(targetFolder.id);
    } catch {
      setErrorMsg('Gagal membaca konfigurasi folder.');
      setIsUploading(false);
      return;
    }

    const total = files.length;
    let successCount = 0;
    let failCount = 0;
    let lastError = '';

    for (let i = 0; i < total; i++) {
      const file = files[i];
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      const isRaw = RAW_EXT_SET.has(ext);
      const baseWeight = (i / total) * 100;
      const slice = 100 / total;

      try {
        updateFileState(i, {
          stage: 'metadata',
          percent: 15,
          message: isRaw
            ? `RAW (${ext.toUpperCase()}) terdeteksi — membaca EXIF...`
            : 'Mengekstrak metadata EXIF...',
        });
        setBatchStatus(`[${i + 1}/${total}] Membaca metadata ${file.name}...`);
        setOverallPercent(Math.max(2, Math.round(baseWeight + slice * 0.15)));

        updateFileState(i, {
          stage: 'converting',
          percent: 38,
          message: isRaw
            ? `Auto-konversi RAW ${ext.toUpperCase()} → JPG + EXIF...`
            : 'Mengonversi ke JPG Kualitas Penuh + EXIF...',
        });
        setBatchStatus(`[${i + 1}/${total}] Mengonversi ${file.name} ke JPG + EXIF...`);
        setOverallPercent(Math.round(baseWeight + slice * 0.38));

        const converted = await convertFileToFullQualityJpg(file);
        const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || file.name;
        const cleanJpgName = `${file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'photo'}.jpg`;
        const caption = `${title} · Folder: ${targetFolder.name} · Asal: ${converted.originalFormat}`;

        updateFileState(i, {
          stage: 'uploading_telegram',
          percent: 55,
          message: 'Mengarsipkan ke Bot Telegram...',
        });
        setBatchStatus(`[${i + 1}/${total}] Mengirim ${cleanJpgName} ke Bot Telegram...`);

        const freshToken = (await auth.currentUser?.getIdToken()) || adminToken;
        const fd = new FormData();
        fd.append('photo', converted.blob, cleanJpgName);
        if (converted.thumbBlob) {
          fd.append('thumb', converted.thumbBlob, 'thumb.jpg');
        }
        fd.append('filename', cleanJpgName);
        fd.append('caption', caption);

        const startTime = Date.now();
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
              const ratio = ev.loaded / ev.total;
              const filePct = Math.round(55 + ratio * 38);
              updateFileState(i, {
                stage: 'uploading_telegram',
                percent: filePct,
                message: 'Mengirim ke Bot Telegram...',
              });
              setOverallPercent(Math.round(baseWeight + slice * (0.55 + ratio * 0.38)));
              const elapsed = Math.max(0.2, (Date.now() - startTime) / 1000);
              const mbps = ev.loaded / (1024 * 1024) / elapsed;
              setTransferSpeedText(
                `${formatBytes(ev.loaded)} / ${formatBytes(ev.total)} · ${mbps.toFixed(1)} MB/s`
              );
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
                  new Error(
                    detail ||
                      `Gagal menyimpan ke Telegram (HTTP ${xhr.status}).`
                  )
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
        updateFileState(i, {
          stage: 'done',
          percent: 100,
          message:
            tgResult.storageProvider === 'telegram'
              ? 'Tersimpan di Bot Telegram (JPG + EXIF)'
              : 'Tersimpan di penyimpanan lokal (JPG + EXIF)',
        });
        setOverallPercent(Math.round(((i + 1) / total) * 100));
      } catch (err) {
        failCount++;
        const msg = err instanceof Error ? err.message : 'Gagal memproses berkas.';
        lastError = msg;
        updateFileState(i, {
          stage: 'error',
          percent: 100,
          message: msg,
        });
      }
    }

    if (failCount > 0 && successCount === 0) {
      setErrorMsg(lastError || 'Seluruh berkas gagal diunggah.');
      setBatchStatus(null);
    } else if (failCount > 0) {
      setErrorMsg(lastError);
      setBatchStatus(`${successCount} foto berhasil diarsipkan (${failCount} berkas gagal).`);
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 pt-4 pb-20 sm:p-6 sm:pb-20 bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Modal Unggah Foto"
    >
      <div className="w-full max-w-2xl max-h-[calc(100dvh-6.25rem)] sm:max-h-[calc(100dvh-7rem)] flex flex-col bg-white border border-zinc-200 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-zinc-200">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
              Unggah Banyak Foto &amp; Konversi RAW
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {telegramStatus.configured
                ? `Penyimpanan Bot Telegram aktif${telegramStatus.botUsername ? ` (@${telegramStatus.botUsername})` : ''} · Konversi JPG + EXIF Terjaga`
                : 'Pastikan TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID aktif pada Environment Variables'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={isUploading}
            className="p-2 text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
            aria-label="Tutup modal unggah"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Folder Destination */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="upload-folder-select" className="text-xs font-medium text-zinc-700">
                Folder Tujuan
              </label>
              <button
                type="button"
                disabled={isUploading}
                onClick={() => setCreatingFolder((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                {creatingFolder ? 'Batal Buat Folder' : 'Buat Folder Baru'}
              </button>
            </div>

            {creatingFolder ? (
              <div className="p-4 bg-zinc-50 border border-zinc-200 rounded-xl space-y-3">
                <input
                  type="text"
                  maxLength={80}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Nama folder (mis. Pernikahan Raka & Tari)"
                  className="w-full px-3 py-2 text-sm bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600"
                />
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="radio"
                      checked={!newFolderPublic}
                      onChange={() => setNewFolderPublic(false)}
                    />
                    Privat (Terkunci PIN)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="radio"
                      checked={newFolderPublic}
                      onChange={() => setNewFolderPublic(true)}
                    />
                    Galeri Publik
                  </label>
                </div>
                {!newFolderPublic && (
                  <input
                    type="text"
                    maxLength={12}
                    value={newFolderPin}
                    onChange={(e) => setNewFolderPin(e.target.value)}
                    placeholder="Kode PIN folder (4-12 karakter)"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleCreateQuickFolder}
                    disabled={savingFolder}
                    className="px-4 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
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
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-300 rounded-lg focus:outline-none focus:border-blue-600 text-zinc-900"
              >
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.isPublic ? 'Publik' : 'Terkunci PIN'})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Dropzone (compact bar when photo list is ready) */}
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
                ? 'border-zinc-200 bg-zinc-50 cursor-default'
                : isDragging
                ? 'border-blue-600 bg-blue-50/60 cursor-pointer'
                : 'border-zinc-300 bg-zinc-50/70 hover:bg-zinc-100/70 cursor-pointer'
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
                  <UploadCloud className="w-4 h-4 text-zinc-500 shrink-0" />
                  <span className="text-xs font-medium text-zinc-700 truncate">
                    {isUploading
                      ? `Mengunggah ${files.length} foto...`
                      : `Tambah foto lagi (${files.length}/100 siap)`}
                  </span>
                </div>
                {!isUploading && (
                  <span className="px-2.5 py-1 text-[11px] font-medium text-zinc-700 bg-white border border-zinc-300 rounded-md shrink-0">
                    + Pilih File
                  </span>
                )}
              </div>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 mx-auto text-zinc-500 mb-2.5" />
                <p className="text-sm font-medium text-zinc-900">
                  Seret beberapa foto ke sini atau klik untuk memilih berkas
                </p>
                <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                  Mendukung JPG, PNG, WebP, HEIC, TIFF, AVIF, serta format kamera RAW (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2) hingga 100 foto sekaligus.
                </p>
              </>
            )}
          </div>

          {/* Real-Time Overall Progress Bar */}
          {(isUploading || overallPercent > 0) && (
            <div className="p-4 bg-zinc-50 border border-zinc-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className="font-medium text-zinc-900 truncate">
                  {batchStatus || 'Memproses unggahan...'}
                </span>
                <span className="font-mono tabular-nums font-semibold text-blue-600 shrink-0">
                  {overallPercent}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-zinc-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
              {transferSpeedText && (
                <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                  {transferSpeedText}
                </p>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Per-File Queue & Real-Time Stage List */}
          {fileProgresses.length > 0 && (
            <div className="space-y-2.5">
              {fileProgresses.some((f) => f.isRaw) && (
                <div className="px-3.5 py-2.5 text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg">
                  <span className="font-semibold">
                    {fileProgresses.filter((f) => f.isRaw).length} berkas RAW terdeteksi
                  </span>{' '}
                  (
                  {Array.from(
                    new Set(fileProgresses.filter((f) => f.isRaw).map((f) => f.format))
                  ).join(', ')}
                  ) — akan dikonversi otomatis ke JPG kualitas penuh dengan metadata EXIF asli tetap utuh.
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span className="font-mono tabular-nums">
                  {fileProgresses.length} berkas dipilih · Total {formatBytes(totalSize)}
                </span>
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setFileProgresses([]);
                      setOverallPercent(0);
                      setBatchStatus(null);
                    }}
                    className="text-zinc-500 hover:text-zinc-900 underline cursor-pointer"
                  >
                    Kosongkan daftar
                  </button>
                )}
              </div>

              <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-xl overflow-hidden bg-white">
                {fileProgresses.map((item, idx) => (
                  <div key={item.localId} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex items-center gap-2">
                        {item.stage === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : item.stage === 'error' ? (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : item.stage !== 'queued' ? (
                          <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                        ) : null}
                        <span className="text-xs font-medium text-zinc-900 truncate">
                          {item.filename}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {item.isRaw ? `RAW ${item.format} → JPG` : item.format} · {formatBytes(item.size)}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-medium text-zinc-800 w-9 text-right">
                          {item.percent}%
                        </span>
                        {!isUploading && (
                          <button
                            type="button"
                            onClick={() => removeFileAt(idx)}
                            className="text-zinc-400 hover:text-zinc-800 cursor-pointer"
                            aria-label={`Hapus ${item.filename}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${
                            item.stage === 'error'
                              ? 'bg-rose-500'
                              : item.stage === 'done'
                              ? 'bg-emerald-600'
                              : 'bg-blue-600'
                          }`}
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                      <span className="text-[11px] text-zinc-500 truncate max-w-[220px]">
                        {item.message}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer (compact when photo list is ready) */}
        <div
          className={`flex items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 ${
            files.length > 0
              ? 'px-4 sm:px-5 py-2.5'
              : 'flex-col-reverse sm:flex-row px-5 sm:px-6 py-3.5 sm:py-4'
          }`}
        >
          <span
            className={`text-[11px] sm:text-xs text-zinc-500 truncate ${
              files.length > 0 ? 'hidden sm:inline' : 'text-center sm:text-left'
            }`}
          >
            Kualitas 100% (4:4:4) · Metadata EXIF dipertahankan
          </span>
          <div
            className={`flex items-center gap-2 shrink-0 ${
              files.length > 0 ? 'w-full sm:w-auto justify-end' : 'w-full sm:w-auto'
            }`}
          >
            <button
              type="button"
              onClick={resetAndClose}
              disabled={isUploading}
              className={`text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer ${
                files.length > 0 ? 'px-3 py-1.5' : 'flex-1 sm:flex-initial px-4 py-2.5 sm:py-2'
              }`}
            >
              {overallPercent === 100 && !isUploading ? 'Selesai' : 'Tutup'}
            </button>
            <button
              type="button"
              onClick={startUpload}
              disabled={isUploading || files.length === 0}
              className={`text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer ${
                files.length > 0 ? 'px-3.5 py-1.5' : 'flex-[1.5] sm:flex-initial px-5 py-2.5 sm:py-2'
              }`}
            >
              {isUploading
                ? 'Mengunggah...'
                : files.length > 1
                ? `Unggah (${files.length})`
                : 'Unggah Foto'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
