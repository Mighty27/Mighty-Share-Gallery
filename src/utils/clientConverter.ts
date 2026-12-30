import exifr from 'exifr';
import piexif from 'piexifjs';
import type { ExifSummary } from '../types';

export const RAW_EXT_SET = new Set([
  'dng',
  'cr2',
  'cr3',
  'nef',
  'nrw',
  'arw',
  'srf',
  'sr2',
  'raf',
  'orf',
  'rw2',
  'rwl',
  'pef',
  'srw',
  '3fr',
  'raw',
  'dcr',
  'kdc',
  'mrw',
  'erf',
  'mef',
  'x3f',
  'iiq',
]);

export interface ClientConvertedImage {
  blob: Blob;
  thumbBlob?: Blob;
  width: number;
  height: number;
  originalFormat: string;
  wasRaw: boolean;
  metadataPreserved: boolean;
  exif: ExifSummary;
}

function formatShutterSpeed(exposureTime: unknown): string | undefined {
  if (typeof exposureTime !== 'number' || !Number.isFinite(exposureTime) || exposureTime <= 0) {
    return undefined;
  }
  if (exposureTime >= 1) {
    return `${Number(exposureTime.toFixed(1))} s`;
  }
  return `1/${Math.round(1 / exposureTime)} s`;
}

function formatExifDate(val: unknown): string | undefined {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().replace('T', ' ').slice(0, 19);
  }
  if (typeof val === 'string' && val.trim()) {
    return val.trim().slice(0, 32);
  }
  return undefined;
}

function toExifDateString(val: unknown): string | undefined {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${val.getFullYear()}:${pad(val.getMonth() + 1)}:${pad(val.getDate())} ${pad(
      val.getHours()
    )}:${pad(val.getMinutes())}:${pad(val.getSeconds())}`;
  }
  if (typeof val === 'string' && /^\d{4}[-:]\d{2}[-:]\d{2}/.test(val)) {
    return val.slice(0, 19).replace(/-/g, ':').replace('T', ' ');
  }
  return undefined;
}

function toRational(num: number, precision = 10000): [number, number] {
  return [Math.round(Math.abs(num) * precision), precision];
}

function toGpsDms(decimal: number): [[number, number], [number, number], [number, number]] {
  const abs = Math.abs(decimal);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = Math.round((minFloat - min) * 60 * 100);
  return [
    [deg, 1],
    [min, 1],
    [sec, 100],
  ];
}

function cleanExifSummary(tags: Record<string, unknown>): ExifSummary {
  const summary: ExifSummary = {};
  if (typeof tags.Make === 'string' && tags.Make.trim()) summary.make = tags.Make.trim().slice(0, 80);
  if (typeof tags.Model === 'string' && tags.Model.trim()) summary.model = tags.Model.trim().slice(0, 80);
  const lens = tags.LensModel || tags.Lens || tags.LensInfo;
  if (typeof lens === 'string' && lens.trim()) summary.lens = lens.trim().slice(0, 100);
  if (typeof tags.FocalLength === 'number' && Number.isFinite(tags.FocalLength)) {
    summary.focalLength = `${Math.round(tags.FocalLength)} mm`;
  }
  if (typeof tags.FNumber === 'number' && Number.isFinite(tags.FNumber)) {
    summary.aperture = `f/${Number(tags.FNumber.toFixed(1))}`;
  }
  const shutter = formatShutterSpeed(tags.ExposureTime);
  if (shutter) summary.shutterSpeed = shutter;
  if (typeof tags.ISO === 'number' && Number.isFinite(tags.ISO)) {
    summary.iso = Math.round(tags.ISO);
  }
  const dt = formatExifDate(tags.DateTimeOriginal || tags.CreateDate);
  if (dt) summary.dateTimeOriginal = dt;
  if (tags.ColorSpace === 1 || tags.ColorSpace === 'sRGB') {
    summary.colorSpace = 'sRGB IEC61966-2.1';
  }
  if (typeof tags.Artist === 'string' && tags.Artist.trim()) {
    summary.artist = tags.Artist.trim().slice(0, 80);
  }
  if (typeof tags.Copyright === 'string' && tags.Copyright.trim()) {
    summary.copyright = tags.Copyright.trim().slice(0, 120);
  }
  if (typeof tags.latitude === 'number' && Number.isFinite(tags.latitude)) {
    summary.gpsLatitude = Number(tags.latitude.toFixed(6));
  }
  if (typeof tags.longitude === 'number' && Number.isFinite(tags.longitude)) {
    summary.gpsLongitude = Number(tags.longitude.toFixed(6));
  }
  return summary;
}

function extractLargestEmbeddedJpeg(bytes: Uint8Array): Uint8Array | null {
  let best: Uint8Array | null = null;
  let i = 0;
  const len = bytes.length;

  while (i < len - 4) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      let j = i + 3;
      let foundEnd = -1;
      while (j < len - 1) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          foundEnd = j + 2;
          break;
        }
        j++;
      }
      if (foundEnd > i + 15000) {
        const candidate = bytes.subarray(i, foundEnd);
        if (!best || candidate.length > best.length) {
          best = candidate;
        }
        i = foundEnd;
        continue;
      }
    }
    i++;
  }

  return best;
}

function uint8ToBinaryString(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + step)));
  }
  return chunks.join('');
}

function binaryStringToUint8(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function injectExifBrowser(
  jpegBytes: Uint8Array,
  tags: Record<string, unknown>,
  width: number,
  height: number
): { bytes: Uint8Array; preserved: boolean } {
  try {
    const zeroth: Record<number, unknown> = {};
    const exifIfd: Record<number, unknown> = {};
    const gpsIfd: Record<number, unknown> = {};

    if (typeof tags.Make === 'string') zeroth[piexif.ImageIFD.Make] = tags.Make.trim();
    if (typeof tags.Model === 'string') zeroth[piexif.ImageIFD.Model] = tags.Model.trim();
    if (typeof tags.Artist === 'string') zeroth[piexif.ImageIFD.Artist] = tags.Artist.trim();
    if (typeof tags.Copyright === 'string') zeroth[piexif.ImageIFD.Copyright] = tags.Copyright.trim();
    zeroth[piexif.ImageIFD.Orientation] = 1;

    const dt = toExifDateString(tags.DateTimeOriginal || tags.CreateDate);
    if (dt) {
      zeroth[piexif.ImageIFD.DateTime] = dt;
      exifIfd[piexif.ExifIFD.DateTimeOriginal] = dt;
      exifIfd[piexif.ExifIFD.DateTimeDigitized] = dt;
    }
    if (typeof tags.ISO === 'number' && Number.isFinite(tags.ISO)) {
      exifIfd[piexif.ExifIFD.ISOSpeedRatings] = Math.round(tags.ISO);
    }
    if (typeof tags.FNumber === 'number' && Number.isFinite(tags.FNumber)) {
      exifIfd[piexif.ExifIFD.FNumber] = toRational(tags.FNumber, 100);
    }
    if (typeof tags.ExposureTime === 'number' && Number.isFinite(tags.ExposureTime) && tags.ExposureTime > 0) {
      exifIfd[piexif.ExifIFD.ExposureTime] =
        tags.ExposureTime >= 1
          ? [Math.round(tags.ExposureTime * 10), 10]
          : [1, Math.max(1, Math.round(1 / tags.ExposureTime))];
    }
    if (typeof tags.FocalLength === 'number' && Number.isFinite(tags.FocalLength)) {
      exifIfd[piexif.ExifIFD.FocalLength] = toRational(tags.FocalLength, 100);
    }
    if (typeof tags.LensModel === 'string') {
      exifIfd[piexif.ExifIFD.LensModel] = tags.LensModel.trim();
    }
    if (width > 0) exifIfd[piexif.ExifIFD.PixelXDimension] = width;
    if (height > 0) exifIfd[piexif.ExifIFD.PixelYDimension] = height;
    exifIfd[piexif.ExifIFD.ColorSpace] = 1;

    if (typeof tags.latitude === 'number' && Number.isFinite(tags.latitude)) {
      gpsIfd[piexif.GPSIFD.GPSLatitudeRef] = tags.latitude >= 0 ? 'N' : 'S';
      gpsIfd[piexif.GPSIFD.GPSLatitude] = toGpsDms(tags.latitude);
    }
    if (typeof tags.longitude === 'number' && Number.isFinite(tags.longitude)) {
      gpsIfd[piexif.GPSIFD.GPSLongitudeRef] = tags.longitude >= 0 ? 'E' : 'W';
      gpsIfd[piexif.GPSIFD.GPSLongitude] = toGpsDms(tags.longitude);
    }

    const exifBytes = piexif.dump({ '0th': zeroth, Exif: exifIfd, GPS: gpsIfd });
    const binaryJpeg = uint8ToBinaryString(jpegBytes);
    const inserted = piexif.insert(exifBytes, binaryJpeg);
    return { bytes: binaryStringToUint8(inserted), preserved: true };
  } catch {
    return { bytes: jpegBytes, preserved: false };
  }
}

async function decodeImageBitmapFromBytes(
  bytes: Uint8Array,
  mimeType: string
): Promise<ImageBitmap> {
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  return createImageBitmap(blob);
}

async function encodeCanvasAsJpeg(
  bitmap: ImageBitmap,
  maxBytes: number,
  strictCap: boolean
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const scales = strictCap ? [1.0, 0.85, 0.72, 0.6, 0.48] : [1.0];
  const qualities = strictCap ? [0.96, 0.9, 0.84, 0.78] : [1.0, 0.96, 0.92, 0.86, 0.8];

  let lastResult: { bytes: Uint8Array; width: number; height: number } | null = null;

  for (const scale of scales) {
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung Canvas 2D.');
    ctx.drawImage(bitmap, 0, 0, w, h);

    for (const quality of qualities) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );
      if (blob) {
        const buf = new Uint8Array(await blob.arrayBuffer());
        lastResult = { bytes: buf, width: w, height: h };
        if (buf.length <= maxBytes) {
          return lastResult;
        }
      }
    }
  }

  if (lastResult) return lastResult;
  throw new Error('Gagal mengonversi gambar ke JPG.');
}

async function createThumbnailBlob(
  bitmap: ImageBitmap,
  maxDim = 320,
  maxBytes = 185 * 1024
): Promise<Blob | undefined> {
  try {
    const longest = Math.max(bitmap.width, bitmap.height, 1);
    const scale = Math.min(1, maxDim / longest);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);

    for (const quality of [0.72, 0.6, 0.48]) {
      const thumb = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );
      if (thumb && (thumb.size <= maxBytes || quality === 0.48)) {
        return thumb;
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

let cachedRuntime: 'node' | 'netlify' | null = null;

export function setDetectedServerRuntime(runtime: 'node' | 'netlify' | undefined): void {
  if (runtime === 'node' || runtime === 'netlify') {
    cachedRuntime = runtime;
  }
}

function isRunningOnServerlessHost(): boolean {
  if (cachedRuntime === 'netlify') return true;
  if (cachedRuntime === 'node') return false;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
    return false;
  }
  // Safe default for deployed custom domains & *.netlify.app when runtime isn't probed yet
  return true;
}

export async function convertFileToFullQualityJpg(
  file: File,
  maxTargetBytes?: number
): Promise<ClientConvertedImage> {
  const onNetlify = isRunningOnServerlessHost();
  const effectiveMaxBytes = maxTargetBytes ?? (onNetlify ? 3.8 * 1024 * 1024 : 18 * 1024 * 1024);
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const wasRaw = RAW_EXT_SET.has(ext);
  const originalFormat = (ext || 'IMG').toUpperCase();

  // Try backend /api/convert on Node server (or small files) first when not hitting Netlify ceiling
  const canUseServerConvert = !onNetlify || file.size <= 3.5 * 1024 * 1024;
  if (canUseServerConvert && (wasRaw || ext === 'heic' || ext === 'heif' || ext === 'tif' || ext === 'tiff')) {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const resp = await fetch('/api/convert', { method: 'POST', body: fd });
      if (resp.ok) {
        const blob = await resp.blob();
        const header = resp.headers.get('X-Conversion-Summary');
        let meta: Partial<ClientConvertedImage> = {};
        if (header) {
          try {
            meta = JSON.parse(atob(header)) as Partial<ClientConvertedImage>;
          } catch {
            // ignore
          }
        }
        if (!onNetlify || blob.size <= effectiveMaxBytes) {
          let thumbBlob: Blob | undefined;
          try {
            const bmp = await createImageBitmap(blob);
            thumbBlob = await createThumbnailBlob(bmp);
            bmp.close();
          } catch {
            thumbBlob = undefined;
          }
          return {
            blob,
            thumbBlob,
            width: meta.width || 0,
            height: meta.height || 0,
            originalFormat: meta.originalFormat || originalFormat,
            wasRaw: meta.wasRaw ?? wasRaw,
            metadataPreserved: meta.metadataPreserved ?? true,
            exif: meta.exif || {},
          };
        }
      }
    } catch {
      // Fallback gracefully to browser converter below
    }
  }

  const arrayBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(arrayBuffer);

  let rawTags: Record<string, unknown> = {};
  try {
    const parsed = await exifr.parse(rawBytes, {
      tiff: true,
      xmp: true,
      exif: true,
      gps: true,
      iptc: true,
    });
    if (parsed && typeof parsed === 'object') {
      rawTags = parsed as Record<string, unknown>;
    }
  } catch {
    rawTags = {};
  }

  const exifSummary = cleanExifSummary(rawTags);

  // If already a standard JPEG within size limits, preserve 100% original bytes & EXIF untouched
  if (!wasRaw && (ext === 'jpg' || ext === 'jpeg') && rawBytes.length <= effectiveMaxBytes) {
    try {
      const probeBitmap = await decodeImageBitmapFromBytes(rawBytes, 'image/jpeg');
      const width = probeBitmap.width;
      const height = probeBitmap.height;
      const thumbBlob = await createThumbnailBlob(probeBitmap);
      probeBitmap.close();
      return {
        blob: new Blob([rawBytes], { type: 'image/jpeg' }),
        thumbBlob,
        width,
        height,
        originalFormat,
        wasRaw: false,
        metadataPreserved: true,
        exif: exifSummary,
      };
    } catch {
      // Fall through to canvas decode if needed
    }
  }

  let bitmap: ImageBitmap | null = null;
  if (wasRaw) {
    const embeddedJpeg = extractLargestEmbeddedJpeg(rawBytes);
    if (!embeddedJpeg) {
      throw new Error(
        `Berkas RAW ${originalFormat} ini tidak memiliki pratinjau JPEG tertanam untuk konversi browser.`
      );
    }
    bitmap = await decodeImageBitmapFromBytes(embeddedJpeg, 'image/jpeg');
  } else {
    bitmap = await decodeImageBitmapFromBytes(rawBytes, file.type || 'image/jpeg');
  }

  try {
    const encoded = await encodeCanvasAsJpeg(bitmap, effectiveMaxBytes, onNetlify);
    const thumbBlob = await createThumbnailBlob(bitmap);
    const withExif = injectExifBrowser(encoded.bytes, rawTags, encoded.width, encoded.height);
    const finalBytes =
      withExif.bytes.length <= effectiveMaxBytes ? withExif.bytes : encoded.bytes;
    const finalBlob = new Blob([new Uint8Array(finalBytes)], { type: 'image/jpeg' });
    return {
      blob: finalBlob,
      thumbBlob,
      width: encoded.width,
      height: encoded.height,
      originalFormat,
      wasRaw,
      metadataPreserved:
        (finalBytes === withExif.bytes && withExif.preserved) ||
        Object.keys(exifSummary).length > 0,
      exif: exifSummary,
    };
  } finally {
    bitmap.close();
  }
}
