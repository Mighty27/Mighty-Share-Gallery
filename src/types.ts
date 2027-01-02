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

export type WorkspaceRole = 'owner' | 'editor' | 'viewer';
export type WorkspaceMemberStatus = 'active' | 'pending';
export type WorkspaceDestinationType = 'private_chat' | 'channel' | 'global_env';
export type TeamApprovalMode = 'auto' | 'manual';
export type InviteExpiryPreset = '7d' | '30d' | 'never';

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  workspaceId: string | null;
  role: WorkspaceRole | null;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  botUsername: string | null;
  botConfigured: boolean;
  destinationType: WorkspaceDestinationType;
  destinationLabel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMember {
  uid: string;
  workspaceId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  status: WorkspaceMemberStatus;
  joinedAt: string;
  updatedAt: string;
}

export interface WorkspaceInviteConfig {
  workspaceId: string;
  activeCode: string;
  activeCodeHash: string;
  approvalMode: TeamApprovalMode;
  expiryPreset: InviteExpiryPreset;
  expiresAt: string | null;
  expiresAtMs: number | null;
  maxMembers: number;
  active: boolean;
  currentMemberCount: number;
}

export interface WorkspaceBotRuntime {
  configured: boolean;
  botUsername: string | null;
  destinationType: WorkspaceDestinationType;
  destinationLabel: string | null;
  uploadSeal: string | null;
  readSeal: string | null;
  source: 'workspace' | 'global_env' | 'none';
  error: string | null;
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
  storageProvider: 'telegram' | 'showcase' | string;
  telegramFileId?: string;
  thumbTelegramFileId?: string;
  assetUrl?: string;
  readSeal?: string;
  metadataPreserved: boolean;
  exif: ExifSummary;
  tags?: string[];
  deletedAt?: string | null;
  createdAt: string;
}

export interface FolderItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  isPublic: boolean;
  visibility?: FolderStatus;
  unlocked: boolean;
  isOwner?: boolean;
  ownerId?: string;
  ownerName?: string | null;
  workspaceId?: string | null;
  sourceWorkspaceId?: string | null;
  photoCount: number;
  totalBytes?: number;
  rawCount?: number;
  coverPhotoId: string | null;
  coverTelegramFileId?: string;
  coverAssetUrl?: string;
  expiresAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthStatus {
  role: 'user' | 'folder' | null;
  user: UserAccount | null;
  unlockedFolderId: string | null;
  runtime?: 'node' | 'netlify' | 'vercel';
  telegram: {
    configured: boolean;
    botUsername: string | null;
    error: string | null;
  };
  managerBot?: {
    configured: boolean;
    username: string | null;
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

// --- PRD v1.1 Workspace & Dashboard Contracts ---

export type FolderStatus = 'public' | 'protected' | 'private';

export type DashboardModule =
  | 'dashboard'
  | 'folders'
  | 'converter'
  | 'analytics'
  | 'trash'
  | 'team'
  | 'settings';

export type AnalyticsRange = '7d' | '30d' | '12m';

export interface AuthSession {
  isAuthenticated: boolean;
  mode: 'firebase';
  user: {
    id: string;
    name: string;
    email: string;
    role: 'admin' | 'creator';
    workspaceRole?: WorkspaceRole;
    workspaceId?: string | null;
  } | null;
  token?: string;
}

export interface Folder {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: FolderStatus;
  passwordHash?: string;
  visits: number;
  downloads: number;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null; // null = aktif, ISO timestamp = berada di Sampah
  // Optional fields bridged from Firestore/Telegram records
  ownerId?: string;
  ownerName?: string | null;
  workspaceId?: string | null;
  sourceWorkspaceId?: string | null;
  coverTelegramFileId?: string;
  coverUrl?: string;
  firestorePhotoCount?: number;
  firestoreBytes?: number;
}

export interface MediaItem {
  id: string;
  folderId: string;
  title: string;
  url: string;
  thumbnailUrl?: string;
  mimeType: string;
  dimensions: string;
  sizeMb: number;
  downloads: number;
  uploadedAt: string;
  deletedAt?: string | null; // null = aktif, ISO timestamp = berada di Sampah
  // Optional fields bridged from Telegram/Firestore/EXIF
  originalFilename?: string;
  originalFormat?: string;
  wasRaw?: boolean;
  telegramFileId?: string;
  thumbTelegramFileId?: string;
  readSeal?: string;
  exif?: ExifSummary;
  tags?: string[];
  storageProvider?: string;
}

export interface AnalyticsSeriesPoint {
  label: string;
  downloads: number;
  visits: number;
}

export interface AnalyticsEventRecord {
  id: string;
  folderId: string;
  type: 'visit' | 'download';
  photoId?: string;
  count: number;
  createdAt: string;
}

export interface ProofingSelection {
  id: string;
  folderId: string;
  clientName: string;
  note: string;
  photoIds: string[];
  photoTitles: string[];
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  type:
    | 'download'
    | 'visit'
    | 'upload'
    | 'folder_create'
    | 'folder_update'
    | 'trash_move'
    | 'trash_restore'
    | 'trash_purge'
    | 'proofing'
    | 'team';
  message: string;
  folderId?: string;
  createdAt: string;
}

export interface WorkspaceSettings {
  workspaceName: string;
  shareDomain: string;
  allowOriginalDownload: boolean;
  autoWatermark: boolean;
  defaultExpiryDays: 0 | 7 | 30;
  trashRetentionDays: 7 | 14 | 30 | 60;
  storageLimitMb: number;
  allowClientProofing?: boolean;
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

export function formatExifOverlayLine(
  item: Pick<MediaItem, 'originalFilename' | 'originalFormat' | 'title' | 'dimensions' | 'sizeMb' | 'exif'>
): string {
  const fileLabel =
    item.originalFilename?.trim() ||
    (item.originalFormat ? `${item.title}.${item.originalFormat.toLowerCase()}` : item.title);
  const exif = item.exif;
  const parts: string[] = [];
  if (fileLabel) parts.push(fileLabel);

  const make = exif?.make?.trim();
  const model = exif?.model?.trim();
  const cameraLabel = model
    ? make && !model.toLowerCase().startsWith(make.toLowerCase())
      ? `${make} ${model}`
      : model
    : make || '';
  if (cameraLabel) parts.push(cameraLabel);
  if (exif?.focalLength) parts.push(exif.focalLength);
  if (exif?.aperture) parts.push(exif.aperture);
  if (exif?.shutterSpeed) parts.push(exif.shutterSpeed);
  if (typeof exif?.iso === 'number' && exif.iso > 0) parts.push(`ISO ${exif.iso}`);

  if (parts.length <= 1) {
    if (item.dimensions) parts.push(item.dimensions);
    if (Number.isFinite(item.sizeMb) && item.sizeMb > 0) {
      parts.push(`${item.sizeMb.toFixed(1)} MB`);
    }
  }
  return parts.join(' · ');
}
