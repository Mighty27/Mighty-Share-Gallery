import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Camera, FolderPlus, ImagePlus, Trash2, UploadCloud, X } from 'lucide-react';
import { formatExifLine, type ExifSummary, type Folder } from '../types';
import {
  convertFileToFullQualityJpg,
  extractExifFromBytes,
  injectExifBrowser,
  RAW_EXT_SET,
} from '../utils/clientConverter';

const ACCEPT_MEDIA_TYPES =
  'image/*,.dng,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.orf,.rw2,.rwl,.pef,.srw,.3fr,.raw,.heic,.heif,.webp,.png,.jpg,.jpeg';

export interface StagedDemoMediaFile {
  localId: string;
  file: File;
  title: string;
  previewUrl: string;
  dimensions: string;
  sizeMb: number;
  mimeType: string;
  originalFormat: string;
  wasRaw: boolean;
  exif: ExifSummary;
}

interface MediaUploadDropModalProps {
  isOpen: boolean;
  folders: Folder[];
  initialFolderId?: string;
  onClose: () => void;
  onCreateFolderRequested: () => void;
  onUploadFiles: (targetFolderId: string, items: StagedDemoMediaFile[]) => Promise<void> | void;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return btoa(chunks.join(''));
}

async function prepareDemoMediaFile(file: File, maxDim = 1600): Promise<{
  previewUrl: string;
  dimensions: string;
  exif: ExifSummary;
  originalFormat: string;
  wasRaw: boolean;
}> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const wasRaw = RAW_EXT_SET.has(ext);
  const originalFormat = (ext || 'IMG').toUpperCase();

  if (wasRaw) {
    const converted = await convertFileToFullQualityJpg(file, 2.2 * 1024 * 1024);
    const bytes = new Uint8Array(await converted.blob.arrayBuffer());
    return {
      previewUrl: `data:image/jpeg;base64,${uint8ToBase64(bytes)}`,
      dimensions:
        converted.width > 0 && converted.height > 0
          ? `${converted.width}×${converted.height}`
          : 'Resolusi Penuh',
      exif: converted.exif,
      originalFormat: converted.originalFormat,
      wasRaw: true,
    };
  }

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const { summary: exif, rawTags } = await extractExifFromBytes(rawBytes);

  const objectUrl = URL.createObjectURL(file);
  try {
    const bmp = await createImageBitmap(file);
    try {
      const origDims = `${bmp.width}×${bmp.height}`;
      const longest = Math.max(bmp.width, bmp.height, 1);
      const scale = Math.min(1, maxDim / longest);
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return {
            previewUrl: objectUrl,
            dimensions: origDims,
            exif,
            originalFormat,
            wasRaw,
          };
        }
        ctx.drawImage(bmp, 0, 0, w, h);
        const encodedBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
        );
        if (!encodedBlob) {
          return {
            previewUrl: canvas.toDataURL('image/jpeg', 0.86),
            dimensions: origDims,
            exif,
            originalFormat,
            wasRaw,
          };
        }
        const jpegBytes = new Uint8Array(await encodedBlob.arrayBuffer());
        const withExif = injectExifBrowser(jpegBytes, rawTags, bmp.width, bmp.height, {
          fallbackDateIso: file.lastModified ? new Date(file.lastModified).toISOString() : undefined,
          software: 'Mighty Share Gallery',
        });
        const previewUrl = `data:image/jpeg;base64,${uint8ToBase64(withExif.bytes)}`;
        return {
          previewUrl,
          dimensions: origDims,
          exif,
          originalFormat,
          wasRaw,
        };
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    } finally {
      bmp.close();
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    URL.revokeObjectURL(objectUrl);
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
    return {
      previewUrl: dataUrl,
      dimensions: 'Resolusi Penuh',
      exif,
      originalFormat,
      wasRaw,
    };
  }
}

export function MediaUploadDropModal({
  isOpen,
  folders,
  initialFolderId,
  onClose,
  onCreateFolderRequested,
  onUploadFiles,
}: MediaUploadDropModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string>(initialFolderId || folders[0]?.id || '');
  const [staged, setStaged] = useState<StagedDemoMediaFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialFolderId && folders.some((f) => f.id === initialFolderId)) {
      setTargetFolderId(initialFolderId);
    } else if (folders.length > 0) {
      setTargetFolderId((prev) =>
        prev && folders.some((f) => f.id === prev) ? prev : folders[0].id
      );
    }
    setError(null);
  }, [isOpen, initialFolderId, folders]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setStaged([]);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const processIncomingFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).slice(0, Math.max(0, 100 - staged.length));
    if (incoming.length === 0) return;

    const prepared: StagedDemoMediaFile[] = [];
    for (const file of incoming) {
      const info = await prepareDemoMediaFile(file);
      const cleanTitle =
        file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || file.name;
      prepared.push({
        localId: `${file.name}-${file.size}-${Math.random().toString(16).slice(2, 7)}`,
        file,
        title: cleanTitle,
        previewUrl: info.previewUrl,
        dimensions: info.dimensions,
        sizeMb: Number(Math.max(0.05, file.size / (1024 * 1024)).toFixed(2)),
        mimeType: 'image/jpeg',
        originalFormat: info.originalFormat,
        wasRaw: info.wasRaw,
        exif: info.exif,
      });
    }

    setStaged((prev) => [...prev, ...prepared].slice(0, 100));
    setError(null);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      void processIncomingFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!submitting && e.dataTransfer.files) {
      void processIncomingFiles(e.dataTransfer.files);
    }
  };

  const handleSubmit = async () => {
    if (!targetFolderId) {
      setError('Pilih folder tujuan terlebih dahulu.');
      return;
    }
    if (staged.length === 0) {
      setError('Pilih atau seret minimal 1 file media untuk diunggah.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onUploadFiles(targetFolderId, staged);
      setStaged([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah media.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Unggah Media ke Folder"
    >
      <div className="w-full max-w-2xl max-h-[88dvh] flex flex-col bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="flex items-center gap-2.5">
            <ImagePlus className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
            <div>
              <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                Unggah Media ke Workspace
              </h2>
              <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">
                Pratinjau instan, auto-fill judul, deteksi dimensi, dan preservasi EXIF
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setStaged([]);
              onClose();
            }}
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer disabled:opacity-40"
            aria-label="Tutup modal unggah"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="demo-upload-folder"
                className="text-xs font-medium text-[#111827] dark:text-[#F4F4F5]"
              >
                Folder Tujuan
              </label>
              <button
                type="button"
                onClick={onCreateFolderRequested}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4F46E5] dark:text-[#6366F1] hover:underline cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>+ Folder Baru</span>
              </button>
            </div>
            <select
              id="demo-upload-folder"
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              disabled={submitting}
              className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#F8F9FA] dark:bg-[#0A0A0B] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
            >
              {folders.length === 0 ? (
                <option value="">Belum ada folder aktif</option>
              ) : (
                folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} (/f/{f.slug})
                  </option>
                ))
              )}
            </select>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!submitting) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => !submitting && fileInputRef.current?.click()}
            className={`border border-dashed rounded-xl transition-colors cursor-pointer ${
              staged.length > 0 ? 'px-4 py-3' : 'p-8 text-center'
            } ${
              dragging
                ? 'border-[#4F46E5] bg-[#EEF2FF]/70 dark:bg-indigo-950/30'
                : 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] hover:border-[#4F46E5]/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPT_MEDIA_TYPES}
              onChange={handleFileChange}
              className="hidden"
            />
            {staged.length > 0 ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#111827] dark:text-[#F4F4F5]">
                  <UploadCloud className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span className="font-medium tabular-nums">
                    {staged.length} file siap diunggah (klik atau seret untuk tambah)
                  </span>
                </div>
                <span className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5]">
                  + Pilih File
                </span>
              </div>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 mx-auto text-[#6B7280] dark:text-[#71717A] mb-2" />
                <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
                  Seret file foto ke sini atau klik untuk memilih
                </p>
                <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-1">
                  Mendukung JPG, PNG, WebP, HEIC, serta file RAW hingga 100 file sekaligus dengan metadata EXIF tetap terjaga.
                </p>
              </>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="px-3.5 py-2.5 text-xs rounded-lg bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF]"
            >
              {error}
            </p>
          )}

          {staged.length > 0 && (
            <div className="divide-y divide-[#E6E8EC] dark:divide-[#232329] border border-[#E6E8EC] dark:border-[#232329] rounded-xl overflow-hidden bg-white dark:bg-[#0A0A0B]">
              {staged.map((item, idx) => {
                const exifText = formatExifLine(item.exif);
                return (
                  <div key={item.localId} className="p-3 flex items-center gap-3">
                    <img
                      src={item.previewUrl}
                      alt={item.title}
                      className="w-12 h-12 rounded-lg object-cover bg-[#F3F4F6] dark:bg-[#18181C] shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStaged((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, title: val } : row))
                          );
                        }}
                        className="w-full px-2.5 py-1 text-xs font-medium rounded-md bg-[#F8F9FA] dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] focus:outline-none focus:border-[#4F46E5]"
                      />
                      <p className="text-[11px] font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] truncate">
                        {item.dimensions} · {item.sizeMb.toFixed(2)} MB · {item.originalFormat}
                      </p>
                      {exifText && (
                        <p className="inline-flex items-center gap-1 text-[10px] font-mono text-[#4F46E5] dark:text-[#818CF8] truncate max-w-full">
                          <Camera className="w-3 h-3 shrink-0" />
                          <span className="truncate">{exifText}</span>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setStaged((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#BE123C] dark:text-[#71717A] dark:hover:text-[#FDA4AF] cursor-pointer"
                      aria-label={`Hapus ${item.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-between gap-3">
          <span className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
            {staged.length} file dipilih
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setStaged([]);
                onClose();
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submitting || staged.length === 0 || !targetFolderId}
              onClick={handleSubmit}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Mengunggah...' : `Unggah (${staged.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
