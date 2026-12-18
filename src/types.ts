export interface ExifSummary {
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

export interface UserAccount {
  id: string;
  email: string;
  name: string;
}

export interface PhotoItem {
  id: string;
  folderId: string;
  ownerId?: string;
  title: string;
  originalFilename: string;
  originalFormat: string;
  wasRaw: boolean;
  fileSize: number;
  width: number | null;
  height: number | null;
  storageProvider: 'telegram' | 'local' | 'showcase' | string;
  telegramFileId?: string;
  thumbTelegramFileId?: string;
  assetUrl?: string;
  metadataPreserved: boolean;
  exif: ExifSummary;
  createdAt: string;
}

export interface FolderItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  isPublic: boolean;
  unlocked: boolean;
  isOwner?: boolean;
  ownerId?: string;
  ownerName?: string | null;
  photoCount: number;
  totalBytes?: number;
  rawCount?: number;
  coverPhotoId: string | null;
  coverTelegramFileId?: string;
  coverAssetUrl?: string;
  createdAt: string;
}

export interface AuthStatus {
  role: 'user' | 'folder' | null;
  user: UserAccount | null;
  unlockedFolderId: string | null;
  telegram: {
    configured: boolean;
    botUsername: string | null;
    error: string | null;
  };
}

export interface UploadFileProgress {
  localId: string;
  filename: string;
  size: number;
  format: string;
  isRaw: boolean;
  stage: 'queued' | 'uploading' | 'metadata' | 'converting' | 'uploading_telegram' | 'done' | 'error';
  percent: number;
  message: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatExifLine(exif?: ExifSummary): string {
  if (!exif) return '';
  const parts: string[] = [];
  if (exif.model) parts.push(exif.model);
  if (exif.focalLength) parts.push(exif.focalLength);
  if (exif.aperture) parts.push(exif.aperture);
  if (exif.shutterSpeed) parts.push(exif.shutterSpeed);
  if (exif.iso) parts.push(`ISO ${exif.iso}`);
  return parts.join(' · ');
}
