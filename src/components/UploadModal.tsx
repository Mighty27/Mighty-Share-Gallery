import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderPlus,
  Loader2,
  UploadCloud,
  X,
} from 'lucide-react';
import { formatBytes, type AuthStatus, type FolderItem, type UploadFileProgress } from '../types';

const ACCEPT_ALL_IMAGES_AND_RAW =
  'image/*,.dng,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.orf,.rw2,.rwl,.pef,.srw,.3fr,.raw,.dcr,.kdc,.mrw,.erf,.mef,.x3f,.iiq,.heic,.heif,.avif,.tiff,.tif,.webp,.bmp,.exr,.png,.jpg,.jpeg';

const RAW_EXT_SET = new Set([
  'dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'raf', 'orf', 'rw2',
  'rwl', 'pef', 'srw', '3fr', 'raw', 'dcr', 'kdc', 'mrw', 'erf', 'mef', 'x3f', 'iiq',
]);

interface UploadModalProps {
  isOpen: boolean;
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

    setErrorMsg(null);
    setBatchStatus(null);
    setFiles((prev) => {
      const combined = [...prev, ...arr].slice(0, 30);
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
      return combined;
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

  const handleCreateQuickFolder = async () => {
    if (!newFolderName.trim()) {
      setErrorMsg('Nama folder baru tidak boleh kosong.');
      return;
    }
    if (!newFolderPublic && newFolderPin.trim().length < 4) {
      setErrorMsg('PIN folder privat minimal 4 karakter.');
      return;
    }
    setSavingFolder(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/folders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: newFolderName.trim(),
          isPublic: newFolderPublic,
          pin: newFolderPublic ? '' : newFolderPin.trim(),
        }),
      });
      const data = (await resp.json()) as { folder?: FolderItem; error?: string };
      if (!resp.ok || !data.folder) {
        setErrorMsg(data.error || 'Gagal membuat folder baru.');
        return;
      }
      onFolderCreated(data.folder);
      setSelectedFolderId(data.folder.id);
      setCreatingFolder(false);
      setNewFolderName('');
      setNewFolderPin('');
    } catch {
      setErrorMsg('Gagal menghubungi server saat membuat folder.');
    } finally {
      setSavingFolder(false);
    }
  };

  const startUpload = async () => {
    if (!selectedFolderId) {
      setErrorMsg('Pilih folder tujuan terlebih dahulu.');
      return;
    }
    if (files.length === 0) {
      setErrorMsg('Pilih minimal 1 foto untuk diunggah.');
      return;
    }

    setIsUploading(true);
    setErrorMsg(null);
    setBatchStatus('Mengunggah berkas ke server...');
    setOverallPercent(2);

    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `job_${Date.now()}`;

    // Connect authenticated SSE progress stream via fetch ReadableStream
    const sseAbort = new AbortController();
    const listenSse = async () => {
      try {
        const resp = await fetch(`/api/upload/progress/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${adminToken}` },
          signal: sseAbort.signal,
        });
        if (!resp.body) return;
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';

          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((l) => l.startsWith('data: '));
            if (!dataLine) continue;
            try {
              const evt = JSON.parse(dataLine.slice(6)) as {
                fileIndex?: number;
                totalFiles?: number;
                stage?: UploadFileProgress['stage'];
                percent?: number;
                message?: string;
                uploadedCount?: number;
                failedCount?: number;
              };
              if (typeof evt.fileIndex === 'number' && evt.stage) {
                const idx = evt.fileIndex;
                const total = evt.totalFiles || files.length;
                setFileProgresses((prev) =>
                  prev.map((item, i) =>
                    i === idx
                      ? {
                          ...item,
                          stage: evt.stage!,
                          percent: evt.percent ?? item.percent,
                          message: evt.message ?? item.message,
                        }
                      : item
                  )
                );
                // Map server processing (45% -> 100%)
                const completedWeight = idx + ((evt.percent ?? 50) / 100);
                const mapped = Math.min(100, Math.round(45 + (completedWeight / total) * 55));
                setOverallPercent((prev) => Math.max(prev, mapped));
                if (evt.message) {
                  setBatchStatus(`[${idx + 1}/${total}] ${evt.message}`);
                }
              }
            } catch {
              // Ignore partial JSON frame
            }
          }
        }
      } catch {
        // Stream closed cleanly on abort or completion
      }
    };

    listenSse();

    try {
      const formData = new FormData();
      formData.append('folderId', selectedFolderId);
      formData.append('jobId', jobId);
      for (const file of files) {
        formData.append('photos', file);
      }

      const startTime = Date.now();
      const uploadResult = await new Promise<{
        ok: boolean;
        status: number;
        body: { photos?: unknown[]; errors?: { filename: string; error: string }[]; error?: string };
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload');
        xhr.setRequestHeader('Authorization', `Bearer ${adminToken}`);

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const rawPct = ev.loaded / ev.total;
            const scaledPct = Math.max(4, Math.round(rawPct * 45));
            setOverallPercent((prev) => Math.max(prev, scaledPct));

            const elapsedSec = Math.max(0.2, (Date.now() - startTime) / 1000);
            const mbPerSec = (ev.loaded / (1024 * 1024)) / elapsedSec;
            setTransferSpeedText(
              `${formatBytes(ev.loaded)} / ${formatBytes(ev.total)} · ${mbPerSec.toFixed(1)} MB/s`
            );

            setFileProgresses((prev) =>
              prev.map((item) =>
                item.stage === 'queued' || item.stage === 'uploading'
                  ? {
                      ...item,
                      stage: 'uploading',
                      percent: Math.round(rawPct * 45),
                      message: 'Mengirim data ke server...',
                    }
                  : item
              )
            );

            if (rawPct >= 0.99) {
              setBatchStatus('Memproses konversi RAW → JPG 100% & mengirim ke Bot Telegram...');
            }
          }
        };

        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            resolve({
              ok: xhr.status >= 200 && xhr.status < 300,
              status: xhr.status,
              body: parsed,
            });
          } catch {
            resolve({
              ok: false,
              status: xhr.status,
              body: { error: 'Respons server tidak valid.' },
            });
          }
        };

        xhr.onerror = () => reject(new Error('Koneksi jaringan terputus saat mengunggah.'));
        xhr.send(formData);
      });

      if (!uploadResult.ok) {
        setErrorMsg(uploadResult.body.error || 'Sebagian atau seluruh berkas gagal diunggah.');
      } else {
        const count = uploadResult.body.photos?.length || files.length;
        const errCount = uploadResult.body.errors?.length || 0;
        setOverallPercent(100);
        setBatchStatus(
          errCount > 0
            ? `${count} foto berhasil disimpan (${errCount} berkas gagal).`
            : `${count} foto selesai dikonversi ke JPG 100% dengan metadata terjaga.`
        );
        onUploadComplete(selectedFolderId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah berkas.');
    } finally {
      setIsUploading(false);
      setTimeout(() => sseAbort.abort(), 600);
    }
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Modal Unggah Foto"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-zinc-200 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-zinc-200">
          <div>
            <h2 className="text-base font-semibold text-zinc-900 tracking-tight">
              Unggah Banyak Foto &amp; Konversi RAW
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {telegramStatus.configured
                ? `Penyimpanan Bot Telegram aktif${telegramStatus.botUsername ? ` (@${telegramStatus.botUsername})` : ''} · Konversi JPG 100% + EXIF Terjaga`
                : 'Mode Pratinjau Lokal (atur TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID di Secrets untuk arsip Bot Telegram)'}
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

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isUploading && fileInputRef.current?.click()}
            className={`border border-dashed rounded-xl p-7 text-center transition-colors ${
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
            <UploadCloud className="w-8 h-8 mx-auto text-zinc-500 mb-2.5" />
            <p className="text-sm font-medium text-zinc-900">
              Seret beberapa foto ke sini atau klik untuk memilih berkas
            </p>
            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
              Mendukung JPG, PNG, WebP, HEIC, TIFF, AVIF, serta format kamera RAW (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2) hingga 30 foto sekaligus.
            </p>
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
                  ) — akan dikonversi otomatis ke JPG kualitas 100% dengan metadata EXIF asli tetap utuh.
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

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-t border-zinc-200 bg-zinc-50">
          <span className="text-xs text-zinc-500">
            Kualitas 100% (4:4:4) · Metadata EXIF dipertahankan
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={resetAndClose}
              disabled={isUploading}
              className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {overallPercent === 100 && !isUploading ? 'Selesai' : 'Tutup'}
            </button>
            <button
              type="button"
              onClick={startUpload}
              disabled={isUploading || files.length === 0}
              className="px-5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isUploading
                ? 'Mengunggah...'
                : files.length > 1
                ? `Unggah ${files.length} Foto`
                : 'Unggah Foto'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
