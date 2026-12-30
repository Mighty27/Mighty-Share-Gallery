import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileImage, RefreshCw } from 'lucide-react';
import { convertFileToFullQualityJpg } from '../utils/clientConverter';
import { formatBytes, formatExifLine, type ExifSummary } from '../types';

interface ConversionResultState {
  originalFilename: string;
  outputFilename: string;
  originalFormat: string;
  wasRaw: boolean;
  width: number;
  height: number;
  fileSize: number;
  metadataPreserved: boolean;
  exif: ExifSummary;
  previewUrl: string;
}

export function RawConverterView() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [converting, setConverting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConversionResultState | null>(null);

  useEffect(() => {
    return () => {
      if (result?.previewUrl) URL.revokeObjectURL(result.previewUrl);
    };
  }, [result]);

  const handleConvertFile = async (file: File) => {
    if (result?.previewUrl) URL.revokeObjectURL(result.previewUrl);
    setResult(null);
    setError(null);
    setConverting(true);
    setProgressPct(20);

    try {
      setProgressPct(55);
      const converted = await convertFileToFullQualityJpg(file, 25 * 1024 * 1024);
      setProgressPct(100);
      const previewUrl = URL.createObjectURL(converted.blob);
      setResult({
        originalFilename: file.name,
        outputFilename: `${file.name.replace(/\.[^.]+$/, '')}.jpg`,
        originalFormat: converted.originalFormat,
        wasRaw: converted.wasRaw,
        width: converted.width,
        height: converted.height,
        fileSize: converted.blob.size,
        metadataPreserved: converted.metadataPreserved,
        exif: converted.exif,
        previewUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Format berkas tidak dapat diproses.');
    } finally {
      setConverting(false);
    }
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) {
      void handleConvertFile(f);
      e.target.value = '';
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f && !converting) void handleConvertFile(f);
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="space-y-1.5">
        <p className="text-xs font-mono text-[#6B7280] dark:text-[#71717A]">
          Utilitas Konversi Lokal &amp; Server
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
          Konverter RAW ke JPG Kualitas Penuh (EXIF Utuh)
        </h2>
        <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] max-w-2xl leading-relaxed">
          Mendukung DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, HEIC, TIFF, dan PNG. Setiap hasil ekspor memakai sampling kualitas tinggi sambil menyalin metadata kamera asli tanpa harus mengunggah ke galeri.
        </p>
      </div>

      <button
        type="button"
        onDragOver={(e) => {
          e.preventDefault();
          if (!converting) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop as unknown as React.DragEventHandler<HTMLButtonElement>}
        onClick={() => !converting && inputRef.current?.click()}
        className={`w-full border border-dashed rounded-2xl p-10 text-center transition-colors ${
          converting
            ? 'border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] cursor-wait'
            : dragging
            ? 'border-[#4F46E5] bg-[#EEF2FF]/70 dark:bg-indigo-950/30 cursor-pointer'
            : 'border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] hover:border-[#4F46E5]/60 cursor-pointer'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*,.dng,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.orf,.rw2,.rwl,.pef,.srw,.3fr,.raw,.heic,.heif,.avif,.tiff,.tif,.webp,.bmp,.exr"
          onChange={onFileChange}
          className="hidden"
        />
        <FileImage className="w-9 h-9 mx-auto text-[#6B7280] dark:text-[#71717A] mb-3" />
        <p className="text-sm font-medium text-[#111827] dark:text-[#F4F4F5]">
          {converting
            ? 'Sedang memproses dekode RAW & menyalin metadata EXIF...'
            : 'Seret berkas RAW atau foto Anda ke sini atau klik untuk memilih'}
        </p>
        <p className="text-xs text-[#6B7280] dark:text-[#71717A] mt-1.5">
          Keluaran: JPG kualitas penuh · EXIF, lensa, tanggal, dan koordinat tetap terjaga
        </p>

        {converting && (
          <div className="max-w-sm mx-auto mt-5 space-y-1.5">
            <div className="w-full h-2 bg-[#E6E8EC] dark:bg-[#232329] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#4F46E5] dark:bg-[#6366F1] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A]">
              {progressPct}%
            </p>
          </div>
        )}
      </button>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 px-4 py-3 text-xs rounded-xl bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] border border-rose-200/80 dark:border-rose-900/60"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 bg-[#F3F4F6] dark:bg-[#0A0A0B] flex items-center justify-center p-4 min-h-[300px]">
            <img
              src={result.previewUrl}
              alt={result.outputFilename}
              referrerPolicy="no-referrer"
              className="max-h-[420px] w-auto object-contain rounded-lg"
            />
          </div>

          <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-6 border-t lg:border-t-0 lg:border-l border-[#E6E8EC] dark:border-[#232329]">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Konversi JPG Kualitas Penuh Berhasil</span>
              </div>

              <div>
                <h3 className="text-base font-semibold text-[#111827] dark:text-[#F4F4F5] break-all">
                  {result.outputFilename}
                </h3>
                <p className="text-xs font-mono tabular-nums text-[#6B7280] dark:text-[#71717A] mt-1">
                  {result.originalFormat} → JPG · {result.width}×{result.height}px · {formatBytes(result.fileSize)}
                </p>
              </div>

              <div className="pt-3 border-t border-[#E6E8EC] dark:border-[#232329] space-y-2 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-[#6B7280] dark:text-[#71717A]">Metadata EXIF</span>
                  <span className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                    {result.metadataPreserved ? 'Dipertahankan Asli' : 'Standar'}
                  </span>
                </div>
                {formatExifLine(result.exif) && (
                  <div className="flex justify-between gap-4">
                    <span className="text-[#6B7280] dark:text-[#71717A]">Kamera &amp; Eksposur</span>
                    <span className="font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5] text-right">
                      {formatExifLine(result.exif)}
                    </span>
                  </div>
                )}
                {result.exif.lens && (
                  <div className="flex justify-between gap-4">
                    <span className="text-[#6B7280] dark:text-[#71717A]">Lensa</span>
                    <span className="text-[#111827] dark:text-[#F4F4F5] text-right">
                      {result.exif.lens}
                    </span>
                  </div>
                )}
                {result.exif.dateTimeOriginal && (
                  <div className="flex justify-between gap-4">
                    <span className="text-[#6B7280] dark:text-[#71717A]">Waktu Pemotretan</span>
                    <span className="font-mono tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                      {result.exif.dateTimeOriginal}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <a
                href={result.previewUrl}
                download={result.outputFilename}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#4F46E5] dark:bg-[#6366F1] hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Unduh JPG (100%)</span>
              </a>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-[#111827] dark:text-[#F4F4F5] bg-[#F3F4F6] dark:bg-[#232329] hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Berkas Lain</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
