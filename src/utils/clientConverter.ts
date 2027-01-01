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

function cleanText(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : undefined;
}

function sanitizeAsciiForExif(val: string, maxLen = 120): string {
  return val
    .replace(/\u0000/g, '')
    .replace(/©/g, '(c)')
    .replace(/®/g, '(R)')
    .replace(/×/g, 'x')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, maxLen);
}

function parsePositiveNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (Array.isArray(val) && val.length > 0) return parsePositiveNumber(val[0]);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+\/\d+$/.test(trimmed)) {
      const [num, den] = trimmed.split('/').map(Number);
      if (den > 0 && Number.isFinite(num / den) && num / den > 0) return num / den;
    }
    const m = trimmed.match(/(\d+(?:\.\d+)?)/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return undefined;
}

function formatShutterSpeed(exposureTime: unknown): string | undefined {
  if (typeof exposureTime === 'string') {
    const trimmed = exposureTime.trim();
    const fracMatch = trimmed.match(/^(\d+)\s*\/\s*(\d+)/);
    if (fracMatch) {
      const num = Number(fracMatch[1]);
      const den = Number(fracMatch[2]);
      if (num > 0 && den > 0) {
        if (num >= den) return `${Number((num / den).toFixed(1))} s`;
        return `${num}/${den} s`;
      }
    }
    const secNum = parsePositiveNumber(trimmed);
    if (secNum) {
      return secNum >= 1 ? `${Number(secNum.toFixed(1))} s` : `1/${Math.max(1, Math.round(1 / secNum))} s`;
    }
    return undefined;
  }

  if (typeof exposureTime !== 'number' || !Number.isFinite(exposureTime) || exposureTime <= 0) {
    return undefined;
  }
  if (exposureTime >= 1) {
    return `${Number(exposureTime.toFixed(1))} s`;
  }
  return `1/${Math.max(1, Math.round(1 / exposureTime))} s`;
}

function formatExifDate(val: unknown): string | undefined {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())} ${pad(
      val.getHours()
    )}:${pad(val.getMinutes())}:${pad(val.getSeconds())}`;
  }
  if (typeof val === 'string') {
    const cleaned = cleanText(val, 40);
    if (!cleaned) return undefined;
    // Normalize EXIF "YYYY:MM:DD HH:MM:SS" -> "YYYY-MM-DD HH:MM:SS"
    const m = cleaned.match(/^(\d{4}):(\d{2}):(\d{2})(.*)$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}${m[4]}`;
    return cleaned;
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
  if (typeof val === 'string') {
    const cleaned = val.trim();
    if (/^\d{4}[-:]\d{2}[-:]\d{2}/.test(cleaned)) {
      const normalized = cleaned.slice(0, 19).replace('T', ' ');
      const datePart = normalized.slice(0, 10).replace(/-/g, ':');
      const timePart = normalized.length >= 19 ? normalized.slice(11, 19) : '00:00:00';
      if (/^\d{4}:\d{2}:\d{2}$/.test(datePart) && /^\d{2}:\d{2}:\d{2}$/.test(timePart)) {
        return `${datePart} ${timePart}`;
      }
    }
    const parsedDate = new Date(cleaned);
    if (!Number.isNaN(parsedDate.getTime())) {
      return toExifDateString(parsedDate);
    }
  }
  return undefined;
}

function toRational(num: number, precision = 100): [number, number] {
  return [Math.max(1, Math.round(Math.abs(num) * precision)), precision];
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

export function cleanExifSummary(tags: Record<string, unknown>): ExifSummary {
  const summary: ExifSummary = {};

  const make = cleanText(tags.Make, 80);
  if (make) summary.make = make;

  const model = cleanText(tags.Model ?? tags.UniqueCameraModel, 80);
  if (model) summary.model = model;

  const lensDirect =
    cleanText(tags.LensModel, 100) ||
    cleanText(tags.Lens, 100) ||
    cleanText(tags.LensID, 100);
  const lensMake = cleanText(tags.LensMake, 40);
  if (lensDirect) {
    summary.lens =
      lensMake && !lensDirect.toLowerCase().startsWith(lensMake.toLowerCase())
        ? `${lensMake} ${lensDirect}`.slice(0, 100)
        : lensDirect;
  }

  const focalVal =
    parsePositiveNumber(tags.FocalLength) ??
    parsePositiveNumber(tags.FocalLengthIn35mmFormat) ??
    parsePositiveNumber(tags.FocalLengthIn35mmFilm);
  if (focalVal) {
    summary.focalLength = `${Math.round(focalVal)} mm`;
  }

  let fNumber = parsePositiveNumber(tags.FNumber);
  if (!fNumber && typeof tags.ApertureValue === 'number' && Number.isFinite(tags.ApertureValue)) {
    const derived = Math.pow(2, tags.ApertureValue / 2);
    if (derived > 0.5 && derived < 64) fNumber = derived;
  }
  if (fNumber) {
    summary.aperture = `f/${Number(fNumber.toFixed(1))}`;
  }

  let exposure = tags.ExposureTime;
  if (
    exposure === undefined &&
    typeof tags.ShutterSpeedValue === 'number' &&
    Number.isFinite(tags.ShutterSpeedValue)
  ) {
    const derived = Math.pow(2, -tags.ShutterSpeedValue);
    if (derived > 0 && derived < 3600) exposure = derived;
  }
  const shutter = formatShutterSpeed(exposure);
  if (shutter) summary.shutterSpeed = shutter;

  const isoVal =
    parsePositiveNumber(tags.ISO) ??
    parsePositiveNumber(tags.ISOSpeedRatings) ??
    parsePositiveNumber(tags.PhotographicSensitivity) ??
    parsePositiveNumber(tags.RecommendedExposureIndex);
  if (isoVal) {
    summary.iso = Math.round(isoVal);
  }

  const dt = formatExifDate(
    tags.DateTimeOriginal ?? tags.CreateDate ?? tags.DateTimeDigitized ?? tags.ModifyDate ?? tags.DateTime
  );
  if (dt) summary.dateTimeOriginal = dt;

  if (tags.ColorSpace === 1 || tags.ColorSpace === 'sRGB') {
    summary.colorSpace = 'sRGB IEC61966-2.1';
  } else if (tags.ColorSpace === 2 || tags.ColorSpace === 'Adobe RGB') {
    summary.colorSpace = 'Adobe RGB (1998)';
  } else if (typeof tags.ColorSpace === 'string' && tags.ColorSpace.trim()) {
    summary.colorSpace = cleanText(tags.ColorSpace, 40);
  }

  const artist = cleanText(tags.Artist ?? tags.Creator, 80);
  if (artist) summary.artist = artist;

  const copyright = cleanText(tags.Copyright ?? tags.Rights, 120);
  if (copyright) summary.copyright = copyright;

  if (typeof tags.latitude === 'number' && Number.isFinite(tags.latitude)) {
    summary.gpsLatitude = Number(tags.latitude.toFixed(6));
  }
  if (typeof tags.longitude === 'number' && Number.isFinite(tags.longitude)) {
    summary.gpsLongitude = Number(tags.longitude.toFixed(6));
  }

  return summary;
}

export function hasCameraExif(exif?: ExifSummary | null): boolean {
  if (!exif) return false;
  return Boolean(
    exif.make ||
      exif.model ||
      exif.lens ||
      exif.focalLength ||
      exif.aperture ||
      exif.shutterSpeed ||
      exif.iso ||
      exif.dateTimeOriginal ||
      (typeof exif.gpsLatitude === 'number' && typeof exif.gpsLongitude === 'number')
  );
}

export function mergeExifSummaries(
  primary?: ExifSummary | null,
  fallback?: ExifSummary | null
): ExifSummary {
  const a = primary || {};
  const b = fallback || {};
  const merged: ExifSummary = {};
  const strKeys: (keyof Pick<
    ExifSummary,
    | 'make'
    | 'model'
    | 'lens'
    | 'focalLength'
    | 'aperture'
    | 'shutterSpeed'
    | 'dateTimeOriginal'
    | 'colorSpace'
    | 'artist'
    | 'copyright'
  >)[] = [
    'make',
    'model',
    'lens',
    'focalLength',
    'aperture',
    'shutterSpeed',
    'dateTimeOriginal',
    'colorSpace',
    'artist',
    'copyright',
  ];
  for (const k of strKeys) {
    const val = a[k] || b[k];
    if (val) merged[k] = val;
  }
  if (typeof a.iso === 'number' && Number.isFinite(a.iso)) merged.iso = a.iso;
  else if (typeof b.iso === 'number' && Number.isFinite(b.iso)) merged.iso = b.iso;

  if (typeof a.gpsLatitude === 'number' && Number.isFinite(a.gpsLatitude)) {
    merged.gpsLatitude = a.gpsLatitude;
  } else if (typeof b.gpsLatitude === 'number' && Number.isFinite(b.gpsLatitude)) {
    merged.gpsLatitude = b.gpsLatitude;
  }

  if (typeof a.gpsLongitude === 'number' && Number.isFinite(a.gpsLongitude)) {
    merged.gpsLongitude = a.gpsLongitude;
  } else if (typeof b.gpsLongitude === 'number' && Number.isFinite(b.gpsLongitude)) {
    merged.gpsLongitude = b.gpsLongitude;
  }

  return merged;
}

export async function extractExifFromBytes(
  rawBytes: Uint8Array
): Promise<{ summary: ExifSummary; rawTags: Record<string, unknown> }> {
  try {
    const parsed = await exifr.parse(rawBytes, {
      tiff: true,
      xmp: true,
      exif: true,
      gps: true,
      iptc: true,
      jfif: true,
      translateValues: true,
      reviveValues: true,
    });
    if (parsed && typeof parsed === 'object') {
      const rawTags = parsed as Record<string, unknown>;
      return {
        summary: cleanExifSummary(rawTags),
        rawTags,
      };
    }
  } catch {
    // Fallback below
  }
  return { summary: {}, rawTags: {} };
}

export async function inspectExifFromBlob(blob: Blob): Promise<ExifSummary> {
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const { summary } = await extractExifFromBytes(bytes);
    return summary;
  } catch {
    return {};
  }
}

interface EmbeddedJpegCandidate {
  start: number;
  end: number;
  width: number;
  height: number;
  length: number;
}

const DECODABLE_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2]);
const UNSUPPORTED_SOF_MARKERS = new Set([
  0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function scanStrictJpegEnd(
  bytes: Uint8Array,
  start: number
): EmbeddedJpegCandidate | null {
  const len = bytes.length;
  if (start + 4 >= len) return null;
  if (bytes[start] !== 0xff || bytes[start + 1] !== 0xd8 || bytes[start + 2] !== 0xff) {
    return null;
  }

  let pos = start + 2;
  let seenDecodableSof = false;
  let width = 0;
  let height = 0;
  let scanSteps = 0;

  while (pos < len - 1 && scanSteps < 4096) {
    scanSteps++;
    if (bytes[pos] !== 0xff) {
      return null;
    }
    while (pos + 1 < len && bytes[pos + 1] === 0xff) {
      pos++;
    }
    if (pos + 1 >= len) return null;

    const marker = bytes[pos + 1];
    if (marker === 0xd9) {
      if (!seenDecodableSof) return null;
      const end = pos + 2;
      return { start, end, width, height, length: end - start };
    }
    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }

    if (pos + 3 >= len) return null;
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > len) return null;

    if (UNSUPPORTED_SOF_MARKERS.has(marker)) {
      // Reject Lossless/RAW JPEG streams (e.g. Canon CR2 14-bit SOF3 0xFFC3 sensor payload)
      return null;
    }

    if (DECODABLE_SOF_MARKERS.has(marker)) {
      seenDecodableSof = true;
      if (segLen >= 7 && pos + 8 < len) {
        height = (bytes[pos + 5] << 8) | bytes[pos + 6];
        width = (bytes[pos + 7] << 8) | bytes[pos + 8];
      }
    }

    if (marker === 0xda) {
      // SOS (Start of Scan): must already have seen a browser-decodable SOF0/1/2
      if (!seenDecodableSof) return null;
      let scanPos = pos + 2 + segLen;
      while (scanPos < len - 1) {
        if (bytes[scanPos] !== 0xff) {
          scanPos++;
          continue;
        }
        let ffEnd = scanPos + 1;
        while (ffEnd < len && bytes[ffEnd] === 0xff) {
          ffEnd++;
        }
        if (ffEnd >= len) return null;
        const nextByte = bytes[ffEnd];
        if (nextByte === 0x00 || (nextByte >= 0xd0 && nextByte <= 0xd7)) {
          scanPos = ffEnd + 1;
          continue;
        }
        if (nextByte === 0xd9) {
          const end = ffEnd + 1;
          return { start, end, width, height, length: end - start };
        }
        // Another marker (e.g., DHT/SOS in progressive SOF2 JPEG): resume marker walking
        pos = ffEnd - 1;
        break;
      }
      if (scanPos >= len - 1) return null;
      continue;
    }

    pos += 2 + segLen;
  }

  return null;
}

function hasDecodableSofHeader(slice: Uint8Array): boolean {
  const limit = Math.min(slice.length - 2, 131072);
  let hasDecodable = false;
  for (let k = 2; k < limit; k++) {
    if (slice[k] === 0xff) {
      const m = slice[k + 1];
      if (m === 0xc3) return false; // CR2 lossless RAW stream
      if (m === 0xc0 || m === 0xc1 || m === 0xc2) hasDecodable = true;
      if (m === 0xda) return hasDecodable;
    }
  }
  return hasDecodable;
}

export function extractEmbeddedJpegCandidates(bytes: Uint8Array): Uint8Array[] {
  const strictCandidates: EmbeddedJpegCandidate[] = [];
  const len = bytes.length;
  let i = 0;

  while (i < len - 4) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      const m3 = bytes[i + 3];
      // Standard JPEG starts with APPn (0xE0..0xEF), DQT (0xDB), DHT (0xC4), DRI (0xDD), COM (0xFE), or SOF0..2
      const plausibleStart =
        (m3 >= 0xe0 && m3 <= 0xef) ||
        m3 === 0xdb ||
        m3 === 0xc4 ||
        m3 === 0xdd ||
        m3 === 0xfe ||
        DECODABLE_SOF_MARKERS.has(m3);
      if (plausibleStart) {
        const parsed = scanStrictJpegEnd(bytes, i);
        if (parsed && parsed.length > 8192) {
          strictCandidates.push(parsed);
          i = parsed.end;
          continue;
        }
      }
    }
    i++;
  }

  if (strictCandidates.length > 0) {
    strictCandidates.sort((a, b) => {
      const areaA = a.width * a.height;
      const areaB = b.width * b.height;
      if (areaB !== areaA) return areaB - areaA;
      return b.length - a.length;
    });
    return strictCandidates.map((c) => bytes.slice(c.start, c.end));
  }

  // Fallback scanner for cameras with non-standard APPn padding (still excludes SOF3 0xFFC3 RAW streams)
  const fallbackCandidates: Uint8Array[] = [];
  let pos = 0;
  while (pos < len - 4) {
    if (
      bytes[pos] === 0xff &&
      bytes[pos + 1] === 0xd8 &&
      bytes[pos + 2] === 0xff &&
      (bytes[pos + 3] === 0xe0 || bytes[pos + 3] === 0xe1 || bytes[pos + 3] === 0xdb)
    ) {
      let lastEoi = -1;
      for (let j = pos + 3; j < Math.min(len - 1, pos + 16 * 1024 * 1024); j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd8 && bytes[j + 2] === 0xff && j > pos + 20000) {
          break;
        }
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          lastEoi = j + 2;
        }
      }
      if (lastEoi > pos + 15000) {
        const slice = bytes.slice(pos, lastEoi);
        if (hasDecodableSofHeader(slice)) {
          fallbackCandidates.push(slice);
        }
        pos = lastEoi;
        continue;
      }
    }
    pos++;
  }

  fallbackCandidates.sort((a, b) => b.length - a.length);
  return fallbackCandidates;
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

function parseShutterRationalFromText(val: unknown): [number, number] | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val >= 1
      ? [Math.max(1, Math.round(val * 10)), 10]
      : [1, Math.max(1, Math.round(1 / val))];
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/\s*s$/i, '').trim();
    const fracMatch = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (fracMatch) {
      const num = Number(fracMatch[1]);
      const den = Number(fracMatch[2]);
      if (num > 0 && den > 0) return [num, den];
    }
    const dec = parsePositiveNumber(cleaned);
    if (dec) {
      return dec >= 1
        ? [Math.max(1, Math.round(dec * 10)), 10]
        : [1, Math.max(1, Math.round(1 / dec))];
    }
  }
  return undefined;
}

export function injectExifBrowser(
  jpegBytes: Uint8Array,
  tagsOrSummary: Record<string, unknown> | ExifSummary,
  width: number,
  height: number,
  options?: { fallbackDateIso?: string; software?: string }
): { bytes: Uint8Array; preserved: boolean } {
  try {
    // Only JPEG files support piexif APP1 insertion
    if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
      return { bytes: jpegBytes, preserved: false };
    }

    const tags = tagsOrSummary as Record<string, unknown>;
    const summary = cleanExifSummary(tags);
    const merged: ExifSummary = mergeExifSummaries(
      tagsOrSummary as ExifSummary,
      summary
    );

    const zeroth: Record<number, unknown> = {};
    const exifIfd: Record<number, unknown> = {};
    const gpsIfd: Record<number, unknown> = {};

    const makeStr = sanitizeAsciiForExif(merged.make || cleanText(tags.Make, 80) || '', 80);
    if (makeStr) zeroth[piexif.ImageIFD.Make] = makeStr;

    const modelStr = sanitizeAsciiForExif(merged.model || cleanText(tags.Model, 80) || '', 80);
    if (modelStr) zeroth[piexif.ImageIFD.Model] = modelStr;

    const artistStr = sanitizeAsciiForExif(merged.artist || cleanText(tags.Artist, 80) || '', 80);
    if (artistStr) zeroth[piexif.ImageIFD.Artist] = artistStr;

    const copyrightStr = sanitizeAsciiForExif(
      merged.copyright || cleanText(tags.Copyright, 120) || '',
      120
    );
    if (copyrightStr) zeroth[piexif.ImageIFD.Copyright] = copyrightStr;

    const softwareStr = sanitizeAsciiForExif(
      cleanText(tags.Software, 80) || options?.software || 'Mighty Share Gallery',
      80
    );
    if (softwareStr) zeroth[piexif.ImageIFD.Software] = softwareStr;
    zeroth[piexif.ImageIFD.Orientation] = 1;

    const dt = toExifDateString(
      merged.dateTimeOriginal ||
        tags.DateTimeOriginal ||
        tags.CreateDate ||
        tags.ModifyDate ||
        options?.fallbackDateIso
    );
    if (dt) {
      zeroth[piexif.ImageIFD.DateTime] = dt;
      exifIfd[piexif.ExifIFD.DateTimeOriginal] = dt;
      exifIfd[piexif.ExifIFD.DateTimeDigitized] = dt;
    }

    const isoVal =
      (typeof merged.iso === 'number' && merged.iso > 0 ? merged.iso : undefined) ??
      parsePositiveNumber(tags.ISO) ??
      parsePositiveNumber(tags.ISOSpeedRatings);
    if (isoVal) {
      exifIfd[piexif.ExifIFD.ISOSpeedRatings] = Math.min(65535, Math.max(1, Math.round(isoVal)));
    }

    const fNum = parsePositiveNumber(tags.FNumber) ?? parsePositiveNumber(merged.aperture);
    if (fNum) {
      exifIfd[piexif.ExifIFD.FNumber] = toRational(fNum, 100);
    }

    const expRat =
      parseShutterRationalFromText(tags.ExposureTime) ??
      parseShutterRationalFromText(merged.shutterSpeed);
    if (expRat) {
      exifIfd[piexif.ExifIFD.ExposureTime] = expRat;
    }

    const focalVal = parsePositiveNumber(tags.FocalLength) ?? parsePositiveNumber(merged.focalLength);
    if (focalVal) {
      exifIfd[piexif.ExifIFD.FocalLength] = toRational(focalVal, 100);
    }

    const lensStr = sanitizeAsciiForExif(
      merged.lens || cleanText(tags.LensModel, 100) || cleanText(tags.Lens, 100) || '',
      100
    );
    if (lensStr) {
      exifIfd[piexif.ExifIFD.LensModel] = lensStr;
    }

    if (width > 0) exifIfd[piexif.ExifIFD.PixelXDimension] = Math.round(width);
    if (height > 0) exifIfd[piexif.ExifIFD.PixelYDimension] = Math.round(height);
    exifIfd[piexif.ExifIFD.ColorSpace] = 1;

    const lat =
      typeof merged.gpsLatitude === 'number'
        ? merged.gpsLatitude
        : typeof tags.latitude === 'number'
        ? tags.latitude
        : undefined;
    const lon =
      typeof merged.gpsLongitude === 'number'
        ? merged.gpsLongitude
        : typeof tags.longitude === 'number'
        ? tags.longitude
        : undefined;

    if (typeof lat === 'number' && Number.isFinite(lat)) {
      gpsIfd[piexif.GPSIFD.GPSLatitudeRef] = lat >= 0 ? 'N' : 'S';
      gpsIfd[piexif.GPSIFD.GPSLatitude] = toGpsDms(lat);
    }
    if (typeof lon === 'number' && Number.isFinite(lon)) {
      gpsIfd[piexif.GPSIFD.GPSLongitudeRef] = lon >= 0 ? 'E' : 'W';
      gpsIfd[piexif.GPSIFD.GPSLongitude] = toGpsDms(lon);
    }

    const exifBytes = piexif.dump({ '0th': zeroth, Exif: exifIfd, GPS: gpsIfd });
    const binaryJpeg = uint8ToBinaryString(jpegBytes);
    const inserted = piexif.insert(exifBytes, binaryJpeg);
    const outBytes = binaryStringToUint8(inserted);
    const hasSubstantive =
      Boolean(makeStr || modelStr || lensStr || isoVal || fNum || expRat || focalVal || dt) ||
      typeof lat === 'number';
    return { bytes: outBytes, preserved: hasSubstantive };
  } catch {
    return { bytes: jpegBytes, preserved: false };
  }
}

function parseDimensionsString(dimensions?: string): { width: number; height: number } {
  if (!dimensions) return { width: 0, height: 0 };
  const m = dimensions.match(/(\d+)\s*[×x]\s*(\d+)/i);
  if (!m) return { width: 0, height: 0 };
  return { width: Number(m[1]) || 0, height: Number(m[2]) || 0 };
}

export async function ensureDownloadedJpegExif(
  blob: Blob,
  media?: {
    exif?: ExifSummary;
    title?: string;
    uploadedAt?: string;
    dimensions?: string;
  }
): Promise<Blob> {
  try {
    const rawBytes = new Uint8Array(await blob.arrayBuffer());
    // Skip non-JPEG files
    if (rawBytes.length < 4 || rawBytes[0] !== 0xff || rawBytes[1] !== 0xd8) {
      return blob;
    }

    const existing = await extractExifFromBytes(rawBytes);
    const existingHasCamera = hasCameraExif(existing.summary);
    const incomingHasCamera = hasCameraExif(media?.exif);

    // Preserve 100% original bytes if image already carries real camera EXIF and we aren't enriching missing tags
    if (existingHasCamera && (!incomingHasCamera || existing.summary.model)) {
      return blob;
    }

    const mergedSummary = mergeExifSummaries(existing.summary, media?.exif);
    if (!hasCameraExif(mergedSummary) && !media?.uploadedAt) {
      return blob;
    }

    const { width, height } = parseDimensionsString(media?.dimensions);
    const mergedTags: Record<string, unknown> = {
      ...existing.rawTags,
      ...mergedSummary,
    };
    const injected = injectExifBrowser(mergedBytesOrSource(rawBytes), mergedTags, width, height, {
      fallbackDateIso: media?.uploadedAt,
      software: 'Mighty Share Gallery',
    });

    if (injected.bytes !== rawBytes && injected.bytes.length > rawBytes.length * 0.5) {
      return new Blob([new Uint8Array(injected.bytes)], { type: 'image/jpeg' });
    }
    return blob;
  } catch {
    return blob;
  }
}

function mergedBytesOrSource(bytes: Uint8Array): Uint8Array {
  return bytes;
}

async function decodeImageBitmapFromBytes(
  bytes: Uint8Array,
  mimeType: string
): Promise<ImageBitmap> {
  const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
  try {
    return await createImageBitmap(blob);
  } catch (err) {
    if (typeof Image === 'undefined' || typeof URL === 'undefined') {
      throw err;
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'sync';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(err);
        img.src = url;
      });
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
      return await createImageBitmap(img);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function encodeCanvasAsJpeg(
  bitmap: ImageBitmap,
  maxBytes: number,
  strictCap: boolean
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const scales = strictCap ? [1.0, 0.85, 0.72, 0.6, 0.48, 0.36] : [1.0];
  const qualities = strictCap ? [0.96, 0.9, 0.84, 0.78, 0.7] : [1.0, 0.96, 0.92, 0.86, 0.8];

  let lastResult: { bytes: Uint8Array; width: number; height: number } | null = null;

  for (const scale of scales) {
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    try {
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
    } finally {
      canvas.width = 0;
      canvas.height = 0;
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

let cachedRuntime: 'node' | 'netlify' | 'vercel' | null = null;

export function setDetectedServerRuntime(
  runtime: 'node' | 'netlify' | 'vercel' | undefined
): void {
  if (runtime === 'node' || runtime === 'netlify' || runtime === 'vercel') {
    cachedRuntime = runtime;
  }
}

function isRunningOnServerlessHost(): boolean {
  if (cachedRuntime === 'netlify' || cachedRuntime === 'vercel') return true;
  if (cachedRuntime === 'node') return false;
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') {
    return false;
  }
  return true;
}

function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export async function convertFileToFullQualityJpg(
  file: File,
  maxTargetBytes?: number
): Promise<ClientConvertedImage> {
  const onServerless = isRunningOnServerlessHost();
  const effectiveMaxBytes = maxTargetBytes ?? (onServerless ? 3.8 * 1024 * 1024 : 18 * 1024 * 1024);
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const wasRaw = RAW_EXT_SET.has(ext);
  const originalFormat = (ext || 'IMG').toUpperCase();

  const canUseServerConvert = !onServerless;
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
            meta = JSON.parse(decodeBase64Utf8(header)) as Partial<ClientConvertedImage>;
          } catch {
            // ignore
          }
        }
        if (!onServerless || blob.size <= effectiveMaxBytes) {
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

  const prepared = await (async (): Promise<{
    exifSummary: ExifSummary;
    rawTags: Record<string, unknown>;
    directResult?: ClientConvertedImage;
    candidates?: Uint8Array[];
    sourceBytes?: Uint8Array;
  }> => {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const initialExif = await extractExifFromBytes(rawBytes);
    const exifSummary = initialExif.summary;
    const rawTags = initialExif.rawTags;

    // If already a standard JPEG within size limits, preserve 100% original bytes & EXIF untouched
    if (!wasRaw && (ext === 'jpg' || ext === 'jpeg') && rawBytes.length <= effectiveMaxBytes) {
      try {
        const probeBitmap = await decodeImageBitmapFromBytes(rawBytes, 'image/jpeg');
        const width = probeBitmap.width;
        const height = probeBitmap.height;
        const thumbBlob = await createThumbnailBlob(probeBitmap);
        probeBitmap.close();
        return {
          exifSummary,
          rawTags,
          directResult: {
            blob: new Blob([rawBytes], { type: 'image/jpeg' }),
            thumbBlob,
            width,
            height,
            originalFormat,
            wasRaw: false,
            metadataPreserved: hasCameraExif(exifSummary),
            exif: exifSummary,
          },
        };
      } catch {
        // Fall through to canvas decode if needed
      }
    }

    if (wasRaw) {
      // Slicing candidates copies only the ~2-4MB embedded preview so the 35MB+ RAW buffer can be GC'd right away
      return {
        exifSummary,
        rawTags,
        candidates: extractEmbeddedJpegCandidates(rawBytes),
      };
    }

    return {
      exifSummary,
      rawTags,
      sourceBytes: rawBytes,
    };
  })();

  if (prepared.directResult) {
    return prepared.directResult;
  }

  let exifSummary = prepared.exifSummary;
  let rawTags = prepared.rawTags;

  let bitmap: ImageBitmap | null = null;
  if (wasRaw) {
    const candidates = prepared.candidates || [];
    for (const candidate of candidates) {
      try {
        bitmap = await decodeImageBitmapFromBytes(candidate, 'image/jpeg');
        if (!hasCameraExif(exifSummary)) {
          const fallbackExif = await extractExifFromBytes(candidate);
          if (hasCameraExif(fallbackExif.summary)) {
            exifSummary = mergeExifSummaries(exifSummary, fallbackExif.summary);
            rawTags = { ...fallbackExif.rawTags, ...rawTags };
          }
        }
        break;
      } catch {
        bitmap = null;
      }
    }
    if (!bitmap) {
      throw new Error(
        `Berkas RAW ${originalFormat} ini tidak memiliki pratinjau JPEG yang dapat didekode browser.`
      );
    }
  } else {
    bitmap = await decodeImageBitmapFromBytes(
      prepared.sourceBytes || new Uint8Array(),
      file.type || 'image/jpeg'
    );
  }

  try {
    const encoded = await encodeCanvasAsJpeg(bitmap, effectiveMaxBytes, onServerless);
    const thumbBlob = await createThumbnailBlob(bitmap);
    const withExif = injectExifBrowser(encoded.bytes, rawTags, encoded.width, encoded.height, {
      fallbackDateIso: file.lastModified ? new Date(file.lastModified).toISOString() : undefined,
      software: 'Mighty Share Gallery',
    });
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
        hasCameraExif(exifSummary),
      exif: exifSummary,
    };
  } finally {
    bitmap.close();
  }
}
