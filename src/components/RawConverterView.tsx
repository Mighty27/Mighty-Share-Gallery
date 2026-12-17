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
    setProgressPct(15);

    try {
      setProgressPct(45);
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
      handleConvertFile(f);
      e.target.value = '';
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f && !converting) handleConvertFile(f);
  };

  return (
    <section className="max-w-5xl mx-auto px-6 py-12 space-y-8">
      <div className="max-w-2xl space-y-2">
        <p className="text-xs font-mono text-zinc-500">
          Konverter RAW ke JPG Tanpa Kompresi Berlebih
        </p>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-900 [text-wrap:balance]">
          Ubah Berkas RAW Kamera ke JPG Kualitas Penuh
        </h1>
        <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
          Mendukung DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, HEIC, TIFF, dan PNG. Setiap hasil ekspor menggunakan sampling 4:4:4 kualitas 100% sambil menyalin seluruh metadata EXIF kamera asli.
        </p>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!converting) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !converting && inputRef.current?.click()}
        className={`border border-dashed rounded-2xl p-10 text-center transition-colors ${
          converting
            ? 'border-zinc-200 bg-zinc-50 cursor-wait'
            : dragging
            ? 'border-blue-600 bg-blue-50/50 cursor-pointer'
            : 'border-zinc-300 bg-white hover:bg-zinc-50 cursor-pointer'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*,.dng,.cr2,.cr3,.nef,.nrw,.arw,.srf,.sr2,.raf,.orf,.rw2,.rwl,.pef,.srw,.3fr,.raw,.heic,.heif,.avif,.tiff,.tif,.webp,.bmp,.exr"
          onChange={onFileChange}
          className="hidden"
        />
        <FileImage className="w-9 h-9 mx-auto text-zinc-500 mb-3" />
        <p className="text-sm font-medium text-zinc-900">
          {converting
            ? 'Sedang memproses dekode RAW & menyalin metadata EXIF...'
            : 'Seret berkas RAW atau foto Anda ke sini untuk dikonversi'}
        </p>
        <p className="text-xs text-zinc-500 mt-1.5">
          Keluaran: JPG 100% (Chroma 4:4:4) · EXIF, lensa, tanggal, dan koordinat tetap utuh
        </p>

        {converting && (
          <div className="max-w-sm mx-auto mt-5 space-y-1.5">
            <div className="w-full h-2 bg-zinc-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs font-mono tabular-nums text-zinc-500">{progressPct}%</p>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 px-4 py-3 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="bg-white border border-zinc-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 bg-zinc-100 flex items-center justify-center p-4 min-h-[300px]">
            <img
              src={result.previewUrl}
              alt={result.outputFilename}
              referrerPolicy="no-referrer"
              className="max-h-[420px] w-auto object-contain rounded-lg"
            />
          </div>

          <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-6 border-t lg:border-t-0 lg:border-l border-zinc-200">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 text-xs font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Konversi JPG 100% Berhasil</span>
              </div>

              <div>
                <h2 className="text-lg font-semibold text-zinc-900 break-all">
                  {result.outputFilename}
                </h2>
                <p className="text-xs font-mono tabular-nums text-zinc-500 mt-1">
                  {result.originalFormat} → JPG · {result.width}×{result.height}px · {formatBytes(result.fileSize)}
                </p>
              </div>

              <div className="pt-3 border-t border-zinc-100 space-y-2 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Metadata EXIF</span>
                  <span className="font-medium text-zinc-900">
                    {result.metadataPreserved ? 'Dipertahankan Asli' : 'Standar'}
                  </span>
                </div>
                {formatExifLine(result.exif) && (
                  <div className="flex justify-between gap-4">
                    <span className="text-zinc-500">Kamera &amp; Eksposur</span>
                    <span className="font-mono tabular-nums text-zinc-900 text-right">
                      {formatExifLine(result.exif)}
                    </span>
                  </div>
                )}
                {result.exif.lens && (
                  <div className="flex justify-between gap-4">
                    <span className="text-zinc-500">Lensa</span>
                    <span className="text-zinc-900 text-right">{result.exif.lens}</span>
                  </div>
                )}
                {result.exif.dateTimeOriginal && (
                  <div className="flex justify-between gap-4">
                    <span className="text-zinc-500">Waktu Pemotretan</span>
                    <span className="font-mono tabular-nums text-zinc-900">
                      {result.exif.dateTimeOriginal}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={result.previewUrl}
                download={result.outputFilename}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                Unduh JPG (100%)
              </a>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Berkas Lain
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
