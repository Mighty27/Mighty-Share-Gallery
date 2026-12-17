import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import exifr from 'exifr';
import piexif from 'piexifjs';
import dcraw from 'dcraw';

const execFileAsync = promisify(execFile);

export const RAW_EXTENSIONS = new Set([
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

export interface ExtractedExifSummary {
  make?: string;
  model?: string;
  lens?: string;
  focalLength?: string;
  aperture?: string;
  shutterSpeed?: string;
  iso?: number;
  dateTimeOriginal?: string;
  colorSpace?: string;
  artist?: string;
  copyright?: string;
  gpsLatitude?: number;
  gpsLongitude?: number;
}

export interface ConvertedPhotoResult {
  jpgBuffer: Buffer;
  previewBuffer: Buffer;
  width: number;
  height: number;
  originalFormat: string;
  wasRaw: boolean;
  metadataPreserved: boolean;
  exif: ExtractedExifSummary;
}

function formatShutterSpeed(exposureTime: unknown): string | undefined {
  if (typeof exposureTime !== 'number' || !Number.isFinite(exposureTime) || exposureTime <= 0) {
    return undefined;
  }
  if (exposureTime >= 1) {
    return `${Number(exposureTime.toFixed(1))} s`;
  }
  const denom = Math.round(1 / exposureTime);
  return `1/${denom} s`;
}

function formatExifDate(val: unknown): string | undefined {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().replace('T', ' ').slice(0, 19);
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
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
  const scaled = Math.round(Math.abs(num) * precision);
  return [scaled, precision];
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

async function extractMetadata(buffer: Buffer): Promise<{
  summary: ExtractedExifSummary;
  rawTags: Record<string, unknown>;
}> {
  try {
    const parsed = (await exifr.parse(buffer, {
      tiff: true,
      exif: true,
      gps: true,
      iptc: true,
      xmp: true,
      translateValues: true,
      reviveValues: true,
    })) as Record<string, unknown> | null;

    if (!parsed) {
      return { summary: {}, rawTags: {} };
    }

    const summary: ExtractedExifSummary = {
      make: typeof parsed.Make === 'string' ? parsed.Make.trim() : undefined,
      model: typeof parsed.Model === 'string' ? parsed.Model.trim() : undefined,
      lens:
        typeof parsed.LensModel === 'string'
          ? parsed.LensModel.trim()
          : typeof parsed.Lens === 'string'
          ? parsed.Lens.trim()
          : undefined,
      focalLength:
        typeof parsed.FocalLength === 'number'
          ? `${Math.round(parsed.FocalLength)} mm`
          : undefined,
      aperture:
        typeof parsed.FNumber === 'number'
          ? `f/${Number(parsed.FNumber.toFixed(1))}`
          : undefined,
      shutterSpeed: formatShutterSpeed(parsed.ExposureTime),
      iso: typeof parsed.ISO === 'number' ? parsed.ISO : undefined,
      dateTimeOriginal: formatExifDate(parsed.DateTimeOriginal ?? parsed.CreateDate),
      colorSpace: typeof parsed.ColorSpace === 'string' ? parsed.ColorSpace : 'sRGB',
      artist: typeof parsed.Artist === 'string' ? parsed.Artist.trim() : undefined,
      copyright: typeof parsed.Copyright === 'string' ? parsed.Copyright.trim() : undefined,
      gpsLatitude: typeof parsed.latitude === 'number' ? parsed.latitude : undefined,
      gpsLongitude: typeof parsed.longitude === 'number' ? parsed.longitude : undefined,
    };

    return { summary, rawTags: parsed };
  } catch {
    return { summary: {}, rawTags: {} };
  }
}

function buildExifSegmentFromParsed(rawTags: Record<string, unknown>): string | null {
  try {
    const zeroth: Record<number, unknown> = {};
    const exif: Record<number, unknown> = {};
    const gps: Record<number, unknown> = {};

    if (typeof rawTags.Make === 'string') {
      zeroth[piexif.ImageIFD.Make] = rawTags.Make.trim();
    }
    if (typeof rawTags.Model === 'string') {
      zeroth[piexif.ImageIFD.Model] = rawTags.Model.trim();
    }
    if (typeof rawTags.Software === 'string') {
      zeroth[piexif.ImageIFD.Software] = rawTags.Software.trim();
    }
    if (typeof rawTags.Artist === 'string') {
      zeroth[piexif.ImageIFD.Artist] = rawTags.Artist.trim();
    }
    if (typeof rawTags.Copyright === 'string') {
      zeroth[piexif.ImageIFD.Copyright] = rawTags.Copyright.trim();
    }
    zeroth[piexif.ImageIFD.Orientation] = 1; // Normalized via sharp().rotate()

    const dtOrig = toExifDateString(rawTags.DateTimeOriginal ?? rawTags.CreateDate);
    if (dtOrig) {
      exif[piexif.ExifIFD.DateTimeOriginal] = dtOrig;
      exif[piexif.ExifIFD.DateTimeDigitized] = dtOrig;
      zeroth[piexif.ImageIFD.DateTime] = dtOrig;
    }
    if (typeof rawTags.ExposureTime === 'number' && rawTags.ExposureTime > 0) {
      exif[piexif.ExifIFD.ExposureTime] =
        rawTags.ExposureTime < 1
          ? [1, Math.max(1, Math.round(1 / rawTags.ExposureTime))]
          : toRational(rawTags.ExposureTime, 100);
    }
    if (typeof rawTags.FNumber === 'number' && rawTags.FNumber > 0) {
      exif[piexif.ExifIFD.FNumber] = toRational(rawTags.FNumber, 100);
    }
    if (typeof rawTags.ISO === 'number' && rawTags.ISO > 0) {
      exif[piexif.ExifIFD.ISOSpeedRatings] = Math.round(rawTags.ISO);
    }
    if (typeof rawTags.FocalLength === 'number' && rawTags.FocalLength > 0) {
      exif[piexif.ExifIFD.FocalLength] = toRational(rawTags.FocalLength, 100);
    }
    if (typeof rawTags.FocalLengthIn35mmFormat === 'number') {
      exif[piexif.ExifIFD.FocalLengthIn35mmFilm] = Math.round(rawTags.FocalLengthIn35mmFormat);
    }
    if (typeof rawTags.LensModel === 'string') {
      exif[piexif.ExifIFD.LensModel] = rawTags.LensModel.trim();
    }
    if (typeof rawTags.LensMake === 'string') {
      exif[piexif.ExifIFD.LensMake] = rawTags.LensMake.trim();
    }
    if (typeof rawTags.ExposureBiasValue === 'number') {
      const bias = rawTags.ExposureBiasValue;
      exif[piexif.ExifIFD.ExposureBiasValue] = [Math.round(bias * 100), 100];
    }

    if (typeof rawTags.latitude === 'number' && typeof rawTags.longitude === 'number') {
      gps[piexif.GPSIFD.GPSLatitudeRef] = rawTags.latitude >= 0 ? 'N' : 'S';
      gps[piexif.GPSIFD.GPSLatitude] = toGpsDms(rawTags.latitude);
      gps[piexif.GPSIFD.GPSLongitudeRef] = rawTags.longitude >= 0 ? 'E' : 'W';
      gps[piexif.GPSIFD.GPSLongitude] = toGpsDms(rawTags.longitude);
    }

    if (
      Object.keys(zeroth).length === 1 &&
      Object.keys(exif).length === 0 &&
      Object.keys(gps).length === 0
    ) {
      return null;
    }

    return piexif.dump({ '0th': zeroth, Exif: exif, GPS: gps });
  } catch {
    return null;
  }
}

function injectExifIntoJpeg(jpegBuffer: Buffer, exifBytes: string | null): { buffer: Buffer; preserved: boolean } {
  if (!exifBytes) {
    return { buffer: jpegBuffer, preserved: false };
  }
  try {
    const binaryStr = jpegBuffer.toString('binary');
    const updatedStr = piexif.insert(exifBytes, binaryStr);
    return { buffer: Buffer.from(updatedStr, 'binary'), preserved: true };
  } catch {
    return { buffer: jpegBuffer, preserved: false };
  }
}

function extractLargestEmbeddedJpeg(rawBuffer: Buffer): Buffer | null {
  let bestStart = -1;
  let bestEnd = -1;
  let bestLength = 0;

  let offset = 0;
  while (offset < rawBuffer.length - 4) {
    const soi = rawBuffer.indexOf(Buffer.from([0xff, 0xd8, 0xff]), offset);
    if (soi === -1) break;
    const eoi = rawBuffer.indexOf(Buffer.from([0xff, 0xd9]), soi + 3);
    if (eoi === -1) break;
    const len = eoi + 2 - soi;
    if (len > bestLength && len > 40 * 1024) {
      bestLength = len;
      bestStart = soi;
      bestEnd = eoi + 2;
    }
    offset = eoi + 2;
  }

  if (bestStart !== -1 && bestEnd > bestStart) {
    return rawBuffer.subarray(bestStart, bestEnd);
  }
  return null;
}

async function convertViaImageMagick(inputBuffer: Buffer, ext: string): Promise<Buffer> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lensaarsip-'));
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'img';
  const inPath = path.resolve(workDir, `input.${safeExt}`);
  const outPath = path.resolve(workDir, 'output.jpg');

  try {
    if (!inPath.startsWith(workDir + path.sep) || !outPath.startsWith(workDir + path.sep)) {
      throw new Error('Invalid temporary conversion path');
    }
    fs.writeFileSync(inPath, inputBuffer);
    await execFileAsync('convert', [
      inPath,
      '-auto-orient',
      '-quality',
      '100',
      '-sampling-factor',
      '4:4:4',
      outPath,
    ]);
    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function decodeRawToJpgBuffer(inputBuffer: Buffer, ext: string): Promise<Buffer> {
  // Tier 1: Sensor-level RAW demosaicing via dcraw -> TIFF -> 100% 4:4:4 JPG
  try {
    const tiffData = dcraw(new Uint8Array(inputBuffer), {
      exportAsTiff: true,
      useCameraWhiteBalance: true,
      use16BitLinearMode: false,
      setHalfSizeMode: false,
    });
    if (tiffData && tiffData.length > 0) {
      const tiffBuf = Buffer.from(tiffData);
      return await sharp(tiffBuf)
        .rotate()
        .jpeg({ quality: 100, chromaSubsampling: '4:4:4', mozjpeg: false })
        .toBuffer();
    }
  } catch {
    // Fall through to embedded full-res preview / ImageMagick
  }

  // Tier 2: Extract largest embedded full-resolution JPEG inside RAW container (e.g., CR3 / compressed ARW)
  try {
    const thumb = await exifr.thumbnail(inputBuffer);
    const candidate =
      thumb && thumb.length > 80 * 1024
        ? Buffer.from(thumb)
        : extractLargestEmbeddedJpeg(inputBuffer);
    if (candidate) {
      return await sharp(candidate)
        .rotate()
        .jpeg({ quality: 100, chromaSubsampling: '4:4:4', mozjpeg: false })
        .toBuffer();
    }
  } catch {
    // Fall through to ImageMagick
  }

  // Tier 3: ImageMagick fallback
  return convertViaImageMagick(inputBuffer, ext);
}

export function detectRawFormat(inputBuffer: Buffer, originalFilename: string): { isRaw: boolean; format: string } {
  const extMatch = path.extname(originalFilename).toLowerCase().replace('.', '');
  if (RAW_EXTENSIONS.has(extMatch)) {
    return { isRaw: true, format: extMatch.toUpperCase() };
  }

  // Signature-based auto-detection when extension is missing or renamed
  if (inputBuffer.length >= 16) {
    const ascii16 = inputBuffer.subarray(0, 16).toString('ascii');
    if (ascii16.startsWith('FUJIFILMCCD-RAW')) {
      return { isRaw: true, format: 'RAF' };
    }
    if (ascii16.slice(4, 12) === 'ftypcrx ') {
      return { isRaw: true, format: 'CR3' };
    }
    if (inputBuffer[0] === 0x49 && inputBuffer[1] === 0x49 && inputBuffer[8] === 0x43 && inputBuffer[9] === 0x52) {
      return { isRaw: true, format: 'CR2' };
    }
    if (inputBuffer[0] === 0x49 && inputBuffer[1] === 0x49 && (inputBuffer[2] === 0x52 || inputBuffer[2] === 0x55) && inputBuffer[3] === 0x4f) {
      return { isRaw: true, format: 'ORF' };
    }
    if (inputBuffer[0] === 0x49 && inputBuffer[1] === 0x49 && inputBuffer[2] === 0x55 && inputBuffer[3] === 0x00) {
      return { isRaw: true, format: 'RW2' };
    }
  }

  return { isRaw: false, format: (extMatch || 'IMG').toUpperCase() };
}

export async function convertImageToFullQualityJpg(
  inputBuffer: Buffer,
  originalFilename: string
): Promise<ConvertedPhotoResult> {
  const extMatch = path.extname(originalFilename).toLowerCase().replace('.', '');
  const detected = detectRawFormat(inputBuffer, originalFilename);
  const originalFormat = detected.format;
  const wasRaw = detected.isRaw;

  const { summary, rawTags } = await extractMetadata(inputBuffer);
  const exifSegment = buildExifSegmentFromParsed(rawTags);

  let jpgBuffer: Buffer;
  let sharpPreserved = false;

  if (wasRaw) {
    jpgBuffer = await decodeRawToJpgBuffer(inputBuffer, extMatch);
  } else if (extMatch === 'jpg' || extMatch === 'jpeg') {
    // Keep original JPEG quality untouched if valid, normalizing only if needed
    const meta = await sharp(inputBuffer).metadata();
    if (meta.orientation && meta.orientation !== 1) {
      jpgBuffer = await sharp(inputBuffer)
        .rotate()
        .withMetadata()
        .jpeg({ quality: 100, chromaSubsampling: '4:4:4', mozjpeg: false })
        .toBuffer();
      sharpPreserved = true;
    } else {
      jpgBuffer = inputBuffer;
      sharpPreserved = Object.keys(rawTags).length > 0;
    }
  } else {
    try {
      jpgBuffer = await sharp(inputBuffer)
        .rotate()
        .withMetadata()
        .jpeg({ quality: 100, chromaSubsampling: '4:4:4', mozjpeg: false })
        .toBuffer();
      sharpPreserved = Object.keys(rawTags).length > 0;
    } catch {
      jpgBuffer = await convertViaImageMagick(inputBuffer, extMatch);
    }
  }

  let metadataPreserved = sharpPreserved;
  if (exifSegment && (!sharpPreserved || wasRaw)) {
    const injected = injectExifIntoJpeg(jpgBuffer, exifSegment);
    jpgBuffer = injected.buffer;
    metadataPreserved = injected.preserved || sharpPreserved;
  }

  const finalMeta = await sharp(jpgBuffer).metadata();
  const previewBuffer = await sharp(jpgBuffer)
    .resize({ width: 1400, withoutEnlargement: true })
    .jpeg({ quality: 88, chromaSubsampling: '4:2:0' })
    .toBuffer();

  return {
    jpgBuffer,
    previewBuffer,
    width: finalMeta.width || 1600,
    height: finalMeta.height || 1200,
    originalFormat,
    wasRaw,
    metadataPreserved,
    exif: summary,
  };
}
