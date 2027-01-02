import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  ensureUserProfileReady,
  getUserProfile,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type {
  ActivityLog,
  AnalyticsEventRecord,
  ExifSummary,
  FolderItem,
  FolderStatus,
  InviteExpiryPreset,
  PhotoItem,
  ProofingSelection,
  TeamApprovalMode,
  UserProfileRecord,
  WorkspaceBotRuntime,
  WorkspaceDestinationType,
  WorkspaceInviteConfig,
  WorkspaceMember,
  WorkspaceMemberStatus,
  WorkspaceRecord,
  WorkspaceRole,
  WorkspaceSettings,
} from '../types';

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, length);
}

function slugifyName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  const base = cleaned.length >= 2 ? cleaned : `folder-${randomHex(4)}`;
  return `${base}-${randomHex(4)}`.slice(0, 100);
}

function timestampToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function nullableString(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val : null;
}

export async function hashFolderPin(folderId: string, pin: string): Promise<string> {
  const payload = new TextEncoder().encode(`lensaarsip-pin:${folderId}:${pin.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashTeamInviteCodeClient(normalizedCode: string): Promise<string> {
  const payload = new TextEncoder().encode(`mightyshare-team:${normalizedCode.trim().toUpperCase()}`);
  const digest = await crypto.subtle.digest('SHA-256', payload);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const SHOWCASE_FOLDER_ID = 'fld_editorial_showcase';

export const SHOWCASE_PHOTOS: PhotoItem[] = [
  {
    id: 'showcase_bromo_dawn',
    folderId: SHOWCASE_FOLDER_ID,
    title: 'Fajar Kaldera Tengger',
    originalFilename: 'L1040821.DNG',
    originalFormat: 'DNG',
    wasRaw: true,
    fileSize: 482000,
    width: 1920,
    height: 1080,
    storageProvider: 'showcase',
    assetUrl: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
    metadataPreserved: true,
    exif: {
      make: 'Leica Camera AG',
      model: 'Leica M11',
      lens: 'Summilux-M 35mm f/1.4 ASPH',
      focalLength: '35 mm',
      aperture: 'f/8.0',
      shutterSpeed: '1/125 s',
      iso: 64,
      dateTimeOriginal: '2026-08-14 05:32:18',
      colorSpace: 'sRGB IEC61966-2.1',
    },
    createdAt: '2026-08-14T05:32:18.000Z',
  },
  {
    id: 'showcase_brutalist_light',
    folderId: SHOWCASE_FOLDER_ID,
    title: 'Geometri Beton & Bayangan',
    originalFilename: 'DSCF4912.RAF',
    originalFormat: 'RAF',
    wasRaw: true,
    fileSize: 425000,
    width: 1600,
    height: 1200,
    storageProvider: 'showcase',
    assetUrl: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
    metadataPreserved: true,
    exif: {
      make: 'FUJIFILM',
      model: 'GFX 100 II',
      lens: 'GF 30mm f/5.6 Tilt-Shift',
      focalLength: '30 mm',
      aperture: 'f/11',
      shutterSpeed: '1/250 s',
      iso: 100,
      dateTimeOriginal: '2026-09-02 15:14:09',
      colorSpace: 'sRGB IEC61966-2.1',
    },
    createdAt: '2026-09-02T15:14:09.000Z',
  },
  {
    id: 'showcase_street_mono',
    folderId: SHOWCASE_FOLDER_ID,
    title: 'Penyangrai Kopi Senja',
    originalFilename: 'ILCE-7RV_0319.ARW',
    originalFormat: 'ARW',
    wasRaw: true,
    fileSize: 398000,
    width: 1200,
    height: 1600,
    storageProvider: 'showcase',
    assetUrl: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
    metadataPreserved: true,
    exif: {
      make: 'SONY',
      model: 'ILCE-7RM5',
      lens: 'FE 50mm F1.2 GM',
      focalLength: '50 mm',
      aperture: 'f/2.0',
      shutterSpeed: '1/320 s',
      iso: 400,
      dateTimeOriginal: '2026-10-11 16:45:22',
      colorSpace: 'sRGB IEC61966-2.1',
    },
    createdAt: '2026-10-11T16:45:22.000Z',
  },
  {
    id: 'showcase_coastal',
    folderId: SHOWCASE_FOLDER_ID,
    title: 'Pasang Surut Pasir Vulkanik',
    originalFilename: 'R5_8824.CR3',
    originalFormat: 'CR3',
    wasRaw: true,
    fileSize: 451000,
    width: 1600,
    height: 1200,
    storageProvider: 'showcase',
    assetUrl: '/src/assets/images/gallery_coastal_horizon_1797514961084.jpg',
    metadataPreserved: true,
    exif: {
      make: 'Canon',
      model: 'Canon EOS R5',
      lens: 'RF 24-70mm F2.8 L IS USM',
      focalLength: '28 mm',
      aperture: 'f/13',
      shutterSpeed: '1.3 s',
      iso: 100,
      dateTimeOriginal: '2026-11-05 17:58:04',
      colorSpace: 'sRGB IEC61966-2.1',
    },
    createdAt: '2026-11-05T17:58:04.000Z',
  },
];

function mapFolderDoc(data: Record<string, unknown>, currentUserId?: string | null): FolderItem {
  const isPublic = Boolean(data.isPublic);
  const rawVis = data.visibility;
  const visibility: FolderStatus =
    rawVis === 'public' || rawVis === 'protected' || rawVis === 'private'
      ? rawVis
      : isPublic
      ? 'public'
      : 'protected';
  const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
  const isOwner = Boolean(currentUserId && ownerId === currentUserId);
  const coverTelegramFileId =
    typeof data.coverTelegramFileId === 'string' ? data.coverTelegramFileId : '';

  return {
    id: String(data.id || ''),
    slug: String(data.slug || ''),
    name: String(data.name || ''),
    description: typeof data.description === 'string' ? data.description : '',
    isPublic,
    visibility,
    unlocked: isPublic || isOwner,
    isOwner,
    ownerId,
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : null,
    workspaceId: nullableString(data.workspaceId),
    sourceWorkspaceId: nullableString(data.sourceWorkspaceId),
    photoCount: typeof data.photoCount === 'number' ? data.photoCount : 0,
    totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : 0,
    rawCount: typeof data.rawCount === 'number' ? data.rawCount : 0,
    coverPhotoId: coverTelegramFileId || null,
    coverTelegramFileId: coverTelegramFileId || undefined,
    expiresAt: nullableString(data.expiresAt),
    deletedAt: nullableString(data.deletedAt),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt ?? data.createdAt),
  };
}

function mapPhotoDoc(data: Record<string, unknown>): PhotoItem {
  const telegramFileId = typeof data.telegramFileId === 'string' ? data.telegramFileId : '';
  const thumbTelegramFileId =
    typeof data.thumbTelegramFileId === 'string' ? data.thumbTelegramFileId : '';
  const tags = Array.isArray(data.tags)
    ? data.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).slice(0, 20)
    : undefined;
  return {
    id: String(data.id || ''),
    folderId: String(data.folderId || ''),
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
    title: String(data.title || ''),
    originalFilename: String(data.originalFilename || ''),
    originalFormat: String(data.originalFormat || 'JPG'),
    wasRaw: Boolean(data.wasRaw),
    fileSize: typeof data.fileSize === 'number' ? data.fileSize : 0,
    width: typeof data.width === 'number' ? data.width : null,
    height: typeof data.height === 'number' ? data.height : null,
    storageProvider: String(data.storageProvider || 'telegram'),
    telegramFileId: telegramFileId || undefined,
    thumbTelegramFileId: thumbTelegramFileId || undefined,
    metadataPreserved: Boolean(data.metadataPreserved),
    exif: (data.exif && typeof data.exif === 'object' ? data.exif : {}) as ExifSummary,
    tags,
    deletedAt: nullableString(data.deletedAt),
    createdAt: timestampToIso(data.createdAt),
  };
}

export async function listDiscoverableFolders(
  currentUserId?: string | null
): Promise<FolderItem[]> {
  const path = 'folders';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => mapFolderDoc(d.data(), currentUserId))
      .filter((f) => !f.deletedAt);
    return list.sort((a, b) => Number(b.isPublic) - Number(a.isPublic));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMyFolders(
  currentUserId: string,
  workspaceId?: string | null
): Promise<FolderItem[]> {
  const path = 'folders';
  try {
    const byId = new Map<string, FolderItem>();
    const ownerSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', currentUserId), limit(100))
    );
    for (const d of ownerSnap.docs) {
      const item = mapFolderDoc(d.data(), currentUserId);
      byId.set(item.id, item);
    }

    if (workspaceId && workspaceId.trim().length > 0) {
      try {
        const wsSnap = await getDocs(
          query(collection(db, path), where('workspaceId', '==', workspaceId), limit(150))
        );
        for (const d of wsSnap.docs) {
          const item = mapFolderDoc(d.data(), currentUserId);
          byId.set(item.id, item);
        }
      } catch {
        // Fallback to ownerId list if workspace query fails before membership sync
      }
    }

    return Array.from(byId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getFolderBySlug(
  slug: string,
  currentUserId?: string | null
): Promise<FolderItem | null> {
  const path = 'folders';
  try {
    const q = query(collection(db, path), where('slug', '==', slug), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return mapFolderDoc(snap.docs[0].data(), currentUserId);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createFolderRecord(params: {
  name: string;
  description: string;
  isPublic: boolean;
  visibility?: FolderStatus;
  pin: string;
  ownerId: string;
  ownerName: string;
  workspaceId?: string | null;
  expiresAt?: string | null;
}): Promise<FolderItem> {
  const folderId = `fld_${randomHex(12)}`;
  const slug = slugifyName(params.name);
  const name = params.name.trim().slice(0, 80);
  const description = params.description.trim().slice(0, 300);
  const ownerName = (params.ownerName.trim() || 'Fotografer').slice(0, 80);
  const visibility: FolderStatus =
    params.visibility ?? (params.isPublic ? 'public' : 'protected');
  const isPublic = visibility === 'public';

  if (visibility === 'protected' && params.pin.trim().length < 4) {
    throw new Error('Kata sandi folder wajib diisi minimal 4 karakter.');
  }

  const effectiveSecret =
    visibility === 'private' ? `priv_${randomHex(16)}` : params.pin.trim();
  const galleryKey = isPublic ? 'public' : await hashFolderPin(folderId, effectiveSecret);
  const expiresAt = params.expiresAt || null;
  const cleanWorkspaceId = params.workspaceId?.trim() || null;

  const folderPath = `folders/${folderId}`;
  try {
    await setDoc(doc(db, 'folders', folderId), {
      id: folderId,
      slug,
      name,
      description,
      isPublic,
      visibility,
      ownerId: params.ownerId,
      ownerName,
      ...(cleanWorkspaceId ? { workspaceId: cleanWorkspaceId } : {}),
      photoCount: 0,
      totalBytes: 0,
      rawCount: 0,
      coverTelegramFileId: '',
      expiresAt,
      deletedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, folderPath);
  }

  const metaPath = `folders/${folderId}/ownerMeta/config`;
  try {
    await setDoc(doc(db, 'folders', folderId, 'ownerMeta', 'config'), {
      folderId,
      ownerId: params.ownerId,
      activeGalleryKey: galleryKey,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, metaPath);
  }

  if (!isPublic) {
    const pinPath = `folders/${folderId}/pins/${galleryKey}`;
    try {
      await setDoc(doc(db, 'folders', folderId, 'pins', galleryKey), {
        folderId,
        ownerId: params.ownerId,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, pinPath);
    }
  }

  const nowIso = new Date().toISOString();
  return {
    id: folderId,
    slug,
    name,
    description,
    isPublic,
    visibility,
    unlocked: true,
    isOwner: true,
    ownerId: params.ownerId,
    ownerName,
    workspaceId: cleanWorkspaceId,
    photoCount: 0,
    totalBytes: 0,
    rawCount: 0,
    coverPhotoId: null,
    expiresAt,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function getOwnerGalleryKey(folderId: string): Promise<string> {
  const path = `folders/${folderId}/ownerMeta/config`;
  try {
    const snap = await getDoc(doc(db, 'folders', folderId, 'ownerMeta', 'config'));
    if (!snap.exists()) return 'public';
    const data = snap.data() as { activeGalleryKey?: string };
    return data.activeGalleryKey || 'public';
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateFolderRecord(params: {
  folder: FolderItem;
  name: string;
  description: string;
  isPublic: boolean;
  visibility?: FolderStatus;
  pin: string;
  ownerId: string;
  expiresAt?: string | null;
}): Promise<void> {
  const { folder } = params;
  const oldKey = await getOwnerGalleryKey(folder.id);
  const visibility: FolderStatus =
    params.visibility ?? (params.isPublic ? 'public' : 'protected');
  const isPublic = visibility === 'public';

  let newKey = oldKey;
  if (isPublic) {
    newKey = 'public';
  } else if (visibility === 'private') {
    if (oldKey === 'public' || folder.visibility !== 'private') {
      newKey = await hashFolderPin(folder.id, `priv_${randomHex(16)}`);
    }
  } else if (params.pin.trim().length > 0) {
    newKey = await hashFolderPin(folder.id, params.pin.trim());
  } else if (oldKey === 'public' || folder.visibility === 'private') {
    throw new Error('Masukkan kata sandi baru (min. 4 karakter) untuk mengunci folder.');
  }

  if (newKey !== oldKey) {
    if (newKey !== 'public') {
      const newPinPath = `folders/${folder.id}/pins/${newKey}`;
      try {
        await setDoc(doc(db, 'folders', folder.id, 'pins', newKey), {
          folderId: folder.id,
          ownerId: params.ownerId,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, newPinPath);
      }
    }

    const oldColPath = `folders/${folder.id}/galleries/${oldKey}/photos`;
    let existingPhotosSnap;
    try {
      existingPhotosSnap = await getDocs(collection(db, oldColPath));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, oldColPath);
    }

    // Move photos atomically in chunks of 200 pairs (400 writes <= 500 Firestore batch limit)
    const docs = existingPhotosSnap.docs;
    const CHUNK = 200;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const slice = docs.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const photoDoc of slice) {
        const pData = photoDoc.data();
        const targetRef = doc(db, `folders/${folder.id}/galleries/${newKey}/photos/${photoDoc.id}`);
        batch.set(targetRef, {
          ...pData,
          ownerId: params.ownerId,
          // Preserve original createdAt so gallery ordering stays intact
          createdAt: pData.createdAt ?? serverTimestamp(),
        });
        batch.delete(photoDoc.ref);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, oldColPath);
      }
    }

    const metaPath = `folders/${folder.id}/ownerMeta/config`;
    try {
      await updateDoc(doc(db, 'folders', folder.id, 'ownerMeta', 'config'), {
        activeGalleryKey: newKey,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, metaPath);
    }

    if (oldKey !== 'public') {
      const oldPinPath = `folders/${folder.id}/pins/${oldKey}`;
      try {
        await deleteDoc(doc(db, 'folders', folder.id, 'pins', oldKey));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, oldPinPath);
      }
    }
  }

  const folderPath = `folders/${folder.id}`;
  try {
    await updateDoc(doc(db, 'folders', folder.id), {
      name: params.name.trim().slice(0, 80),
      description: params.description.trim().slice(0, 300),
      isPublic,
      visibility,
      expiresAt: params.expiresAt === undefined ? folder.expiresAt ?? null : params.expiresAt,
      ...(isPublic ? {} : { coverTelegramFileId: '' }),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}

export async function softDeleteFolderRecord(folderId: string): Promise<string> {
  const deletedAt = new Date().toISOString();
  const folderPath = `folders/${folderId}`;
  try {
    await updateDoc(doc(db, 'folders', folderId), {
      deletedAt,
      updatedAt: serverTimestamp(),
    });
    return deletedAt;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}

export async function restoreFolderRecord(folderId: string): Promise<void> {
  const folderPath = `folders/${folderId}`;
  try {
    await updateDoc(doc(db, 'folders', folderId), {
      deletedAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}

export async function setFolderCoverPhoto(folderId: string, photo: PhotoItem): Promise<void> {
  const folderPath = `folders/${folderId}`;
  const coverId = (photo.thumbTelegramFileId || photo.telegramFileId || '').slice(0, 300);
  try {
    await updateDoc(doc(db, 'folders', folderId), {
      coverTelegramFileId: coverId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}

async function deleteCollectionInBatches(colPath: string): Promise<void> {
  while (true) {
    const snap = await getDocs(query(collection(db, colPath), limit(400)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
    if (snap.size < 400) break;
  }
}

export async function deleteFolderRecord(folderId: string): Promise<void> {
  const galleryKey = await getOwnerGalleryKey(folderId);
  const photosCol = `folders/${folderId}/galleries/${galleryKey}/photos`;

  try {
    await deleteCollectionInBatches(photosCol);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, photosCol);
  }

  // Clean up analytics events & proofing selections best-effort
  try {
    await deleteCollectionInBatches(`folders/${folderId}/analyticsEvents`);
  } catch {
    // ignore
  }
  try {
    await deleteCollectionInBatches(`folders/${folderId}/proofing`);
  } catch {
    // ignore
  }

  if (galleryKey !== 'public') {
    const pinPath = `folders/${folderId}/pins/${galleryKey}`;
    try {
      await deleteDoc(doc(db, 'folders', folderId, 'pins', galleryKey));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, pinPath);
    }
  }

  const metaPath = `folders/${folderId}/ownerMeta/config`;
  try {
    await deleteDoc(doc(db, 'folders', folderId, 'ownerMeta', 'config'));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, metaPath);
  }

  const folderPath = `folders/${folderId}`;
  try {
    await deleteDoc(doc(db, 'folders', folderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, folderPath);
  }
}

export async function verifyFolderPin(folderId: string, pin: string): Promise<string | null> {
  const candidateHash = await hashFolderPin(folderId, pin);
  const path = `folders/${folderId}/pins/${candidateHash}`;
  try {
    const snap = await getDoc(doc(db, 'folders', folderId, 'pins', candidateHash));
    return snap.exists() ? candidateHash : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listFolderPhotos(
  folderId: string,
  galleryKey: string
): Promise<PhotoItem[]> {
  const path = `folders/${folderId}/galleries/${galleryKey}/photos`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapPhotoDoc(d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listPublicPhotos(): Promise<PhotoItem[]> {
  const foldersPath = 'folders';
  let publicFoldersSnap;
  try {
    publicFoldersSnap = await getDocs(
      query(collection(db, foldersPath), where('isPublic', '==', true), limit(15))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, foldersPath);
  }

  const collected: PhotoItem[] = [];
  for (const folderDoc of publicFoldersSnap.docs) {
    const data = folderDoc.data() as Record<string, unknown>;
    if (data.deletedAt) continue;
    const photosPath = `folders/${folderDoc.id}/galleries/public/photos`;
    try {
      const pSnap = await getDocs(
        query(collection(db, photosPath), orderBy('createdAt', 'desc'), limit(100))
      );
      for (const p of pSnap.docs) {
        const mapped = mapPhotoDoc(p.data());
        if (!mapped.deletedAt) collected.push(mapped);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, photosPath);
    }
  }

  if (collected.length === 0) {
    return SHOWCASE_PHOTOS;
  }

  return collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function sanitizeExifForFirestore(exif: ExifSummary): Record<string, string | number> {
  const clean: Record<string, string | number> = {};
  if (exif.make) clean.make = String(exif.make).slice(0, 80);
  if (exif.model) clean.model = String(exif.model).slice(0, 80);
  if (exif.lens) clean.lens = String(exif.lens).slice(0, 100);
  if (exif.focalLength) clean.focalLength = String(exif.focalLength).slice(0, 40);
  if (exif.aperture) clean.aperture = String(exif.aperture).slice(0, 40);
  if (exif.shutterSpeed) clean.shutterSpeed = String(exif.shutterSpeed).slice(0, 40);
  if (typeof exif.iso === 'number' && Number.isFinite(exif.iso)) clean.iso = Math.round(exif.iso);
  if (exif.dateTimeOriginal) clean.dateTimeOriginal = String(exif.dateTimeOriginal).slice(0, 40);
  if (exif.colorSpace) clean.colorSpace = String(exif.colorSpace).slice(0, 40);
  if (exif.artist) clean.artist = String(exif.artist).slice(0, 80);
  if (exif.copyright) clean.copyright = String(exif.copyright).slice(0, 120);
  if (typeof exif.gpsLatitude === 'number' && Number.isFinite(exif.gpsLatitude)) {
    clean.gpsLatitude = exif.gpsLatitude;
  }
  if (typeof exif.gpsLongitude === 'number' && Number.isFinite(exif.gpsLongitude)) {
    clean.gpsLongitude = exif.gpsLongitude;
  }
  return clean;
}

export async function addPhotoToFolder(params: {
  folder: FolderItem;
  galleryKey: string;
  ownerId: string;
  title: string;
  originalFilename: string;
  originalFormat: string;
  wasRaw: boolean;
  fileSize: number;
  width: number;
  height: number;
  telegramFileId: string;
  thumbTelegramFileId?: string;
  metadataPreserved: boolean;
  exif: ExifSummary;
  tags?: string[];
}): Promise<PhotoItem> {
  const photoId = `pho_${randomHex(12)}`;
  const photoPath = `folders/${params.folder.id}/galleries/${params.galleryKey}/photos/${photoId}`;
  const cleanExif = sanitizeExifForFirestore(params.exif);
  const cleanThumbId = params.thumbTelegramFileId?.trim().slice(0, 300) || '';
  const cleanTags = (params.tags || [])
    .map((t) => t.trim().slice(0, 32))
    .filter(Boolean)
    .slice(0, 20);

  try {
    await setDoc(doc(db, photoPath), {
      id: photoId,
      folderId: params.folder.id,
      ownerId: params.ownerId,
      title: params.title.trim().slice(0, 160) || params.originalFilename.slice(0, 160),
      originalFilename: params.originalFilename.slice(0, 220),
      originalFormat: params.originalFormat.slice(0, 24),
      wasRaw: params.wasRaw,
      fileSize: Math.max(0, Math.round(params.fileSize)),
      width: Math.max(0, Math.round(params.width)),
      height: Math.max(0, Math.round(params.height)),
      storageProvider: 'telegram',
      telegramFileId: params.telegramFileId.slice(0, 300),
      ...(cleanThumbId ? { thumbTelegramFileId: cleanThumbId } : {}),
      ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
      deletedAt: null,
      metadataPreserved: params.metadataPreserved,
      exif: cleanExif,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, photoPath);
  }

  const folderPath = `folders/${params.folder.id}`;
  try {
    await updateDoc(doc(db, folderPath), {
      photoCount: increment(1),
      totalBytes: increment(Math.max(0, Math.round(params.fileSize))),
      rawCount: increment(params.wasRaw ? 1 : 0),
      coverTelegramFileId: params.folder.isPublic
        ? (cleanThumbId || params.telegramFileId).slice(0, 300)
        : '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }

  return {
    id: photoId,
    folderId: params.folder.id,
    ownerId: params.ownerId,
    title: params.title,
    originalFilename: params.originalFilename,
    originalFormat: params.originalFormat,
    wasRaw: params.wasRaw,
    fileSize: params.fileSize,
    width: params.width,
    height: params.height,
    storageProvider: 'telegram',
    telegramFileId: params.telegramFileId,
    ...(cleanThumbId ? { thumbTelegramFileId: cleanThumbId } : {}),
    ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
    deletedAt: null,
    metadataPreserved: params.metadataPreserved,
    exif: cleanExif as ExifSummary,
    createdAt: new Date().toISOString(),
  };
}

export async function updatePhotoMetadata(params: {
  folderId: string;
  galleryKey: string;
  photoId: string;
  title?: string;
  tags?: string[];
  deletedAt?: string | null;
}): Promise<void> {
  const photoPath = `folders/${params.folderId}/galleries/${params.galleryKey}/photos/${params.photoId}`;
  const patch: Record<string, unknown> = {};
  if (params.title !== undefined) {
    const clean = params.title.trim().slice(0, 160);
    if (clean.length > 0) patch.title = clean;
  }
  if (params.tags !== undefined) {
    patch.tags = params.tags
      .map((t) => t.trim().slice(0, 32))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (params.deletedAt !== undefined) {
    patch.deletedAt = params.deletedAt;
  }
  if (Object.keys(patch).length === 0) return;

  try {
    await updateDoc(doc(db, photoPath), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, photoPath);
  }
}

export async function softDeletePhotoRecord(params: {
  folderId: string;
  galleryKey: string;
  photoId: string;
}): Promise<string> {
  const deletedAt = new Date().toISOString();
  await updatePhotoMetadata({ ...params, deletedAt });
  return deletedAt;
}

export async function restorePhotoRecord(params: {
  folderId: string;
  galleryKey: string;
  photoId: string;
}): Promise<void> {
  await updatePhotoMetadata({ ...params, deletedAt: null });
}

export async function movePhotoBetweenFolders(params: {
  oldFolder: FolderItem;
  oldGalleryKey: string;
  newFolder: FolderItem;
  newGalleryKey: string;
  photo: PhotoItem;
  ownerId: string;
}): Promise<void> {
  const { oldFolder, oldGalleryKey, newFolder, newGalleryKey, photo, ownerId } = params;
  const oldRef = doc(db, `folders/${oldFolder.id}/galleries/${oldGalleryKey}/photos/${photo.id}`);
  const newRef = doc(db, `folders/${newFolder.id}/galleries/${newGalleryKey}/photos/${photo.id}`);

  const oldSnap = await getDoc(oldRef);
  if (!oldSnap.exists()) {
    throw new Error('Dokumen foto asal tidak ditemukan.');
  }
  const sourceData = oldSnap.data();

  const batch = writeBatch(db);
  batch.set(newRef, {
    ...sourceData,
    folderId: newFolder.id,
    ownerId,
    // Keep original id & createdAt intact
    id: photo.id,
    createdAt: sourceData.createdAt ?? serverTimestamp(),
  });
  batch.delete(oldRef);

  const oldFolderRef = doc(db, 'folders', oldFolder.id);
  const newFolderRef = doc(db, 'folders', newFolder.id);
  const isCover =
    Boolean(oldFolder.coverTelegramFileId) &&
    (oldFolder.coverTelegramFileId === photo.telegramFileId ||
      oldFolder.coverTelegramFileId === photo.thumbTelegramFileId);

  batch.update(oldFolderRef, {
    photoCount: increment(-1),
    totalBytes: increment(-Math.max(0, Math.round(photo.fileSize))),
    rawCount: increment(photo.wasRaw ? -1 : 0),
    ...(isCover ? { coverTelegramFileId: '' } : {}),
    updatedAt: serverTimestamp(),
  });
  batch.update(newFolderRef, {
    photoCount: increment(1),
    totalBytes: increment(Math.max(0, Math.round(photo.fileSize))),
    rawCount: increment(photo.wasRaw ? 1 : 0),
    ...(newFolder.isPublic && !newFolder.coverTelegramFileId
      ? { coverTelegramFileId: (photo.thumbTelegramFileId || photo.telegramFileId || '').slice(0, 300) }
      : {}),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `folders/${newFolder.id}/galleries/${newGalleryKey}/photos/${photo.id}`);
  }
}

export async function deletePhotoFromFolder(params: {
  folder: FolderItem;
  galleryKey: string;
  photo: PhotoItem;
}): Promise<void> {
  const { folder, galleryKey, photo } = params;
  const photoPath = `folders/${folder.id}/galleries/${galleryKey}/photos/${photo.id}`;
  const folderPath = `folders/${folder.id}`;

  const isCover =
    Boolean(folder.coverTelegramFileId) &&
    (folder.coverTelegramFileId === photo.telegramFileId ||
      folder.coverTelegramFileId === photo.thumbTelegramFileId);

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, photoPath));
    batch.update(doc(db, folderPath), {
      photoCount: increment(-1),
      totalBytes: increment(-Math.max(0, Math.round(photo.fileSize))),
      rawCount: increment(photo.wasRaw ? -1 : 0),
      ...(isCover ? { coverTelegramFileId: '' } : {}),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, photoPath);
  }
}

// --- Real Cloud Analytics Events ---

export async function recordAnalyticsEvent(params: {
  folderId: string;
  type: 'visit' | 'download';
  photoId?: string;
  count?: number;
}): Promise<void> {
  const eventId = `evt_${randomHex(10)}`;
  const count = Math.min(100, Math.max(1, Math.round(params.count ?? 1)));
  try {
    await setDoc(doc(db, 'folders', params.folderId, 'analyticsEvents', eventId), {
      id: eventId,
      folderId: params.folderId,
      type: params.type,
      ...(params.photoId ? { photoId: params.photoId } : {}),
      count,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal so visitor UX is never blocked
  }
}

export async function listFolderAnalyticsEvents(
  folderId: string
): Promise<AnalyticsEventRecord[]> {
  try {
    const q = query(
      collection(db, 'folders', folderId, 'analyticsEvents'),
      orderBy('createdAt', 'desc'),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        folderId: String(data.folderId || folderId),
        type: data.type === 'download' ? 'download' : 'visit',
        photoId: typeof data.photoId === 'string' ? data.photoId : undefined,
        count: typeof data.count === 'number' ? data.count : 1,
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

// --- Client Proofing (Favorite Photo Selections) ---

export async function submitProofingSelection(params: {
  folderId: string;
  clientName: string;
  note: string;
  photoIds: string[];
  photoTitles: string[];
}): Promise<ProofingSelection> {
  const id = `prf_${randomHex(10)}`;
  const clientName = params.clientName.trim().slice(0, 80) || 'Klien';
  const note = params.note.trim().slice(0, 400);
  const photoIds = params.photoIds.slice(0, 200);
  const photoTitles = params.photoTitles.slice(0, 200);

  const path = `folders/${params.folderId}/proofing/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      folderId: params.folderId,
      clientName,
      note,
      photoIds,
      photoTitles,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    id,
    folderId: params.folderId,
    clientName,
    note,
    photoIds,
    photoTitles,
    createdAt: new Date().toISOString(),
  };
}

export async function listFolderProofingSelections(
  folderId: string
): Promise<ProofingSelection[]> {
  try {
    const q = query(
      collection(db, 'folders', folderId, 'proofing'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        folderId: String(data.folderId || folderId),
        clientName: String(data.clientName || 'Klien'),
        note: String(data.note || ''),
        photoIds: Array.isArray(data.photoIds) ? (data.photoIds as string[]) : [],
        photoTitles: Array.isArray(data.photoTitles) ? (data.photoTitles as string[]) : [],
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function deleteProofingSelection(folderId: string, selectionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'folders', folderId, 'proofing', selectionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `folders/${folderId}/proofing/${selectionId}`);
  }
}

// --- Cloud Workspace Settings & Activity Logs ---

export async function loadCloudWorkspaceSettings(
  userId: string
): Promise<Partial<WorkspaceSettings> | null> {
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'meta', 'settings'));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      workspaceName: typeof d.workspaceName === 'string' ? d.workspaceName : undefined,
      shareDomain: typeof d.shareDomain === 'string' ? d.shareDomain : undefined,
      allowOriginalDownload:
        typeof d.allowOriginalDownload === 'boolean' ? d.allowOriginalDownload : undefined,
      autoWatermark: typeof d.autoWatermark === 'boolean' ? d.autoWatermark : undefined,
      allowClientProofing:
        typeof d.allowClientProofing === 'boolean' ? d.allowClientProofing : undefined,
      defaultExpiryDays:
        d.defaultExpiryDays === 0 || d.defaultExpiryDays === 7 || d.defaultExpiryDays === 30
          ? d.defaultExpiryDays
          : undefined,
      trashRetentionDays:
        d.trashRetentionDays === 7 ||
        d.trashRetentionDays === 14 ||
        d.trashRetentionDays === 30 ||
        d.trashRetentionDays === 60
          ? d.trashRetentionDays
          : undefined,
      storageLimitMb: typeof d.storageLimitMb === 'number' ? d.storageLimitMb : undefined,
    };
  } catch {
    return null;
  }
}

export async function saveCloudWorkspaceSettings(
  userId: string,
  settings: WorkspaceSettings
): Promise<void> {
  try {
    await setDoc(doc(db, 'users', userId, 'meta', 'settings'), {
      workspaceName: settings.workspaceName.trim().slice(0, 100) || 'Mighty Share Workspace',
      shareDomain: settings.shareDomain.trim().slice(0, 160),
      allowOriginalDownload: Boolean(settings.allowOriginalDownload),
      autoWatermark: Boolean(settings.autoWatermark),
      allowClientProofing: Boolean(settings.allowClientProofing ?? true),
      defaultExpiryDays: settings.defaultExpiryDays,
      trashRetentionDays: settings.trashRetentionDays,
      storageLimitMb: Math.min(1048576, Math.max(100, Math.round(settings.storageLimitMb || 5120))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal fallback to localStorage
  }
}

export async function appendCloudActivity(
  userId: string,
  activity: Omit<ActivityLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = `act_${randomHex(10)}`;
  try {
    await setDoc(doc(db, 'users', userId, 'activities', id), {
      id,
      type: activity.type,
      message: activity.message.slice(0, 240),
      ...(activity.folderId ? { folderId: activity.folderId } : {}),
      createdAt: serverTimestamp(),
    });
  } catch {
    // ignore non-critical activity write errors
  }
}

export async function listCloudActivities(userId: string): Promise<ActivityLog[]> {
  try {
    const q = query(
      collection(db, 'users', userId, 'activities'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        type: String(data.type || 'folder_update') as ActivityLog['type'],
        message: String(data.message || ''),
        folderId: typeof data.folderId === 'string' ? data.folderId : undefined,
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch {
    return [];
  }
}

// --- Team Workspace, Onboarding & Bot Seals ---

export const EMPTY_BOT_RUNTIME: WorkspaceBotRuntime = {
  configured: false,
  botUsername: null,
  destinationType: 'global_env',
  destinationLabel: null,
  uploadSeal: null,
  readSeal: null,
  source: 'none',
  error: null,
};

function mapWorkspaceSettingsDoc(d: Record<string, unknown>): Partial<WorkspaceSettings> {
  return {
    workspaceName: typeof d.workspaceName === 'string' ? d.workspaceName : undefined,
    shareDomain: typeof d.shareDomain === 'string' ? d.shareDomain : undefined,
    allowOriginalDownload:
      typeof d.allowOriginalDownload === 'boolean' ? d.allowOriginalDownload : undefined,
    autoWatermark: typeof d.autoWatermark === 'boolean' ? d.autoWatermark : undefined,
    allowClientProofing:
      typeof d.allowClientProofing === 'boolean' ? d.allowClientProofing : undefined,
    defaultExpiryDays:
      d.defaultExpiryDays === 0 || d.defaultExpiryDays === 7 || d.defaultExpiryDays === 30
        ? d.defaultExpiryDays
        : undefined,
    trashRetentionDays:
      d.trashRetentionDays === 7 ||
      d.trashRetentionDays === 14 ||
      d.trashRetentionDays === 30 ||
      d.trashRetentionDays === 60
        ? d.trashRetentionDays
        : undefined,
    storageLimitMb: typeof d.storageLimitMb === 'number' ? d.storageLimitMb : undefined,
  };
}

export async function loadWorkspaceSettingsById(
  workspaceId: string
): Promise<Partial<WorkspaceSettings> | null> {
  try {
    const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'settings', 'default'));
    if (!snap.exists()) return null;
    return mapWorkspaceSettingsDoc(snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function saveWorkspaceSettingsById(
  workspaceId: string,
  settings: WorkspaceSettings
): Promise<void> {
  await setDoc(doc(db, 'workspaces', workspaceId, 'settings', 'default'), {
    workspaceName: settings.workspaceName.trim().slice(0, 100) || 'Mighty Share Workspace',
    shareDomain: settings.shareDomain.trim().slice(0, 160),
    allowOriginalDownload: Boolean(settings.allowOriginalDownload),
    autoWatermark: Boolean(settings.autoWatermark),
    allowClientProofing: Boolean(settings.allowClientProofing ?? true),
    defaultExpiryDays: settings.defaultExpiryDays,
    trashRetentionDays: settings.trashRetentionDays,
    storageLimitMb: Math.min(1048576, Math.max(100, Math.round(settings.storageLimitMb || 5120))),
    updatedAt: serverTimestamp(),
  });
}

export async function loadWorkspaceReadSeal(workspaceId: string): Promise<string | null> {
  if (!workspaceId) return null;
  try {
    const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'mediaSeal', 'reader'));
    if (!snap.exists()) return null;
    const data = snap.data() as { readSeal?: unknown };
    return typeof data.readSeal === 'string' && data.readSeal.trim().length > 0
      ? data.readSeal.trim()
      : null;
  } catch {
    return null;
  }
}

export interface LoadedWorkspaceContext {
  profile: UserProfileRecord | null;
  workspace: WorkspaceRecord | null;
  member: WorkspaceMember | null;
  botRuntime: WorkspaceBotRuntime;
  settings: Partial<WorkspaceSettings> | null;
  needsOnboarding: boolean;
  wasRemovedFromTeam: boolean;
}

export async function loadWorkspaceContext(uid: string): Promise<LoadedWorkspaceContext> {
  const rawProfile = await getUserProfile(uid);
  const profile: UserProfileRecord | null = rawProfile
    ? {
        uid: rawProfile.uid,
        displayName: rawProfile.displayName,
        email: rawProfile.email,
        workspaceId: rawProfile.workspaceId ?? null,
        role: rawProfile.role ?? null,
        onboardingCompleted: Boolean(rawProfile.onboardingCompleted),
        createdAt: timestampToIso(rawProfile.createdAt),
        updatedAt: timestampToIso(rawProfile.updatedAt),
      }
    : null;

  const wsId = profile?.workspaceId?.trim() || null;
  if (!wsId) {
    return {
      profile,
      workspace: null,
      member: null,
      botRuntime: EMPTY_BOT_RUNTIME,
      settings: null,
      needsOnboarding: true,
      wasRemovedFromTeam: false,
    };
  }

  let wsSnap;
  let memSnap;
  try {
    [wsSnap, memSnap] = await Promise.all([
      getDoc(doc(db, 'workspaces', wsId)),
      getDoc(doc(db, 'workspaces', wsId, 'members', uid)),
    ]);
  } catch {
    return {
      profile,
      workspace: null,
      member: null,
      botRuntime: EMPTY_BOT_RUNTIME,
      settings: null,
      needsOnboarding: true,
      wasRemovedFromTeam: true,
    };
  }

  if (!wsSnap.exists() || !memSnap.exists()) {
    try {
      await updateDoc(doc(db, 'users', uid), {
        workspaceId: null,
        role: null,
        onboardingCompleted: false,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore cleanup failure
    }
    return {
      profile: profile
        ? { ...profile, workspaceId: null, role: null, onboardingCompleted: false }
        : null,
      workspace: null,
      member: null,
      botRuntime: EMPTY_BOT_RUNTIME,
      settings: null,
      needsOnboarding: true,
      wasRemovedFromTeam: true,
    };
  }

  const wsData = wsSnap.data() as Record<string, unknown>;
  const workspace: WorkspaceRecord = {
    id: String(wsData.id || wsSnap.id),
    name: String(wsData.name || 'Mighty Share Workspace'),
    ownerId: String(wsData.ownerId || ''),
    ownerName: String(wsData.ownerName || 'Owner'),
    botUsername: nullableString(wsData.botUsername),
    botConfigured: Boolean(wsData.botConfigured),
    destinationType:
      wsData.destinationType === 'private_chat' || wsData.destinationType === 'channel'
        ? wsData.destinationType
        : 'global_env',
    destinationLabel: nullableString(wsData.destinationLabel),
    createdAt: timestampToIso(wsData.createdAt),
    updatedAt: timestampToIso(wsData.updatedAt),
  };

  const mData = memSnap.data() as Record<string, unknown>;
  const memberRole: WorkspaceRole =
    mData.role === 'owner' || mData.role === 'viewer' ? mData.role : 'editor';
  const memberStatus: WorkspaceMemberStatus =
    mData.status === 'pending' ? 'pending' : 'active';
  const member: WorkspaceMember = {
    uid: String(mData.uid || uid),
    workspaceId: wsId,
    name: String(mData.name || profile?.displayName || 'Anggota'),
    email: String(mData.email || profile?.email || ''),
    role: memberRole,
    status: memberStatus,
    joinedAt: timestampToIso(mData.joinedAt),
    updatedAt: timestampToIso(mData.updatedAt),
  };

  if (memberStatus === 'pending') {
    return {
      profile,
      workspace,
      member,
      botRuntime: EMPTY_BOT_RUNTIME,
      settings: null,
      needsOnboarding: true,
      wasRemovedFromTeam: false,
    };
  }

  if (profile && (!profile.onboardingCompleted || profile.role !== memberRole)) {
    updateDoc(doc(db, 'users', uid), {
      role: memberRole,
      onboardingCompleted: true,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    void migrateOwnedFoldersToWorkspace(uid, wsId).catch(() => 0);
  }

  const [secretSnap, readSeal, wsSettings] = await Promise.all([
    getDoc(doc(db, 'workspaces', wsId, 'botSecrets', 'upload')).catch(() => null),
    loadWorkspaceReadSeal(wsId),
    loadWorkspaceSettingsById(wsId),
  ]);

  let botRuntime: WorkspaceBotRuntime = EMPTY_BOT_RUNTIME;
  if (secretSnap && secretSnap.exists()) {
    const sData = secretSnap.data() as Record<string, unknown>;
    const uploadSeal = nullableString(sData.uploadSeal);
    const botUsername = nullableString(sData.botUsername) || workspace.botUsername;
    if (uploadSeal && botUsername) {
      botRuntime = {
        configured: true,
        botUsername,
        destinationType:
          sData.destinationType === 'channel'
            ? 'channel'
            : sData.destinationType === 'private_chat'
            ? 'private_chat'
            : workspace.destinationType,
        destinationLabel: nullableString(sData.destinationLabel) || workspace.destinationLabel,
        uploadSeal,
        readSeal,
        source: 'workspace',
        error: null,
      };
    }
  }

  return {
    profile: profile
      ? { ...profile, role: memberRole, onboardingCompleted: true }
      : null,
    workspace,
    member,
    botRuntime,
    settings: wsSettings,
    needsOnboarding: false,
    wasRemovedFromTeam: false,
  };
}

export async function createPersonalWorkspaceClient(params: {
  user: { uid: string; name: string; email: string };
  workspaceId: string;
  workspaceName: string;
  botUsername: string | null;
  destinationType: WorkspaceDestinationType;
  destinationLabel: string | null;
  uploadSeal: string | null;
  readSeal: string | null;
  shareDomain?: string;
}): Promise<WorkspaceRecord> {
  const cleanName = params.workspaceName.trim().slice(0, 100) || 'Mighty Share Studio';
  const cleanOwnerName = params.user.name.trim().slice(0, 80) || 'Fotografer';
  const cleanEmail = params.user.email.trim().toLowerCase().slice(0, 160);
  const botConfigured = Boolean(params.uploadSeal && params.readSeal && params.botUsername);
  const cleanDomain =
    (params.shareDomain || (typeof window !== 'undefined' ? window.location.host : 'mightyshare.id'))
      .trim()
      .slice(0, 160) || 'mightyshare.id';

  // Ensure /users/{uid} exists cleanly via serialized profile queue before batch.update
  await ensureUserProfileReady({
    uid: params.user.uid,
    name: cleanOwnerName,
    email: cleanEmail || `${params.user.uid}@mightyshare.local`,
  });

  // Step 1: Create root workspace doc first so security rules `isWorkspaceOwner` can read it
  await setDoc(doc(db, 'workspaces', params.workspaceId), {
    id: params.workspaceId,
    name: cleanName,
    ownerId: params.user.uid,
    ownerName: cleanOwnerName,
    botUsername: params.botUsername || null,
    botConfigured,
    destinationType: params.destinationType,
    destinationLabel: params.destinationLabel || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Step 2: Create owner member, bot seals (if personal bot configured), workspace settings, and link /users/{uid}
  const batch = writeBatch(db);
  batch.set(doc(db, 'workspaces', params.workspaceId, 'members', params.user.uid), {
    uid: params.user.uid,
    workspaceId: params.workspaceId,
    name: cleanOwnerName,
    email: cleanEmail || `${params.user.uid}@mightyshare.local`,
    role: 'owner',
    status: 'active',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (botConfigured && params.uploadSeal && params.readSeal && params.botUsername) {
    batch.set(doc(db, 'workspaces', params.workspaceId, 'botSecrets', 'upload'), {
      workspaceId: params.workspaceId,
      ownerId: params.user.uid,
      uploadSeal: params.uploadSeal,
      botUsername: params.botUsername.slice(0, 80),
      destinationType: params.destinationType,
      destinationLabel: params.destinationLabel || null,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'workspaces', params.workspaceId, 'mediaSeal', 'reader'), {
      workspaceId: params.workspaceId,
      ownerId: params.user.uid,
      readSeal: params.readSeal,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'workspaces', params.workspaceId, 'settings', 'default'), {
    workspaceName: cleanName,
    shareDomain: cleanDomain,
    allowOriginalDownload: true,
    autoWatermark: false,
    allowClientProofing: true,
    defaultExpiryDays: 0,
    trashRetentionDays: 30,
    storageLimitMb: 5120,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', params.user.uid), {
    workspaceId: params.workspaceId,
    role: 'owner',
    onboardingCompleted: true,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  // Step 3: Backfill workspaceId onto any legacy owner folders so old folders join the workspace cleanly
  try {
    const legacySnap = await getDocs(
      query(collection(db, 'folders'), where('ownerId', '==', params.user.uid), limit(100))
    );
    const toMigrate = legacySnap.docs.filter((d) => {
      const fData = d.data() as { workspaceId?: unknown };
      return !fData.workspaceId;
    });
    for (let i = 0; i < toMigrate.length; i += 400) {
      const chunk = toMigrate.slice(i, i + 400);
      const migBatch = writeBatch(db);
      for (const fDoc of chunk) {
        migBatch.update(fDoc.ref, {
          workspaceId: params.workspaceId,
          updatedAt: serverTimestamp(),
        });
      }
      await migBatch.commit();
    }
  } catch {
    // Non-fatal migration best-effort
  }

  const nowIso = new Date().toISOString();
  return {
    id: params.workspaceId,
    name: cleanName,
    ownerId: params.user.uid,
    ownerName: cleanOwnerName,
    botUsername: params.botUsername || null,
    botConfigured,
    destinationType: params.destinationType,
    destinationLabel: params.destinationLabel || null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateWorkspaceBotConfigClient(params: {
  workspaceId: string;
  ownerId: string;
  botUsername: string;
  destinationType: WorkspaceDestinationType;
  destinationLabel: string | null;
  uploadSeal: string;
  readSeal: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'workspaces', params.workspaceId), {
    botUsername: params.botUsername.slice(0, 80),
    botConfigured: true,
    destinationType: params.destinationType,
    destinationLabel: params.destinationLabel || null,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', params.workspaceId, 'botSecrets', 'upload'), {
    workspaceId: params.workspaceId,
    ownerId: params.ownerId,
    uploadSeal: params.uploadSeal,
    botUsername: params.botUsername.slice(0, 80),
    destinationType: params.destinationType,
    destinationLabel: params.destinationLabel || null,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'workspaces', params.workspaceId, 'mediaSeal', 'reader'), {
    workspaceId: params.workspaceId,
    ownerId: params.ownerId,
    readSeal: params.readSeal,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function migrateOwnedFoldersToWorkspace(
  ownerUid: string,
  targetWorkspaceId: string
): Promise<number> {
  const cleanTarget = targetWorkspaceId.trim();
  if (!ownerUid.trim() || !cleanTarget) return 0;

  const snap = await getDocs(
    query(collection(db, 'folders'), where('ownerId', '==', ownerUid), limit(200))
  );
  const toMove = snap.docs.filter((d) => {
    const fData = d.data() as { workspaceId?: unknown };
    return fData.workspaceId !== cleanTarget;
  });
  if (toMove.length === 0) return 0;

  for (let i = 0; i < toMove.length; i += 400) {
    const chunk = toMove.slice(i, i + 400);
    const migBatch = writeBatch(db);
    for (const fDoc of chunk) {
      const fData = fDoc.data() as { workspaceId?: unknown; sourceWorkspaceId?: unknown };
      const oldWsId =
        typeof fData.workspaceId === 'string' && fData.workspaceId.trim().length > 0
          ? fData.workspaceId.trim()
          : null;
      const hasSource =
        typeof fData.sourceWorkspaceId === 'string' && fData.sourceWorkspaceId.trim().length > 0;
      migBatch.update(fDoc.ref, {
        workspaceId: cleanTarget,
        ...(!hasSource && oldWsId && oldWsId !== cleanTarget
          ? { sourceWorkspaceId: oldWsId }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }
    await migBatch.commit();
  }
  return toMove.length;
}

export async function joinTeamByInviteCodeClient(params: {
  user: { uid: string; name: string; email: string };
  rawCode: string;
}): Promise<{
  status: WorkspaceMemberStatus;
  workspaceId: string;
  workspaceName: string;
  movedFolderCount: number;
}> {
  const trimmed = params.rawCode.trim().toUpperCase();
  if (!/^MSG-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(trimmed)) {
    throw new Error('Format kode tim tidak valid. Gunakan format contoh: MSG-XXXX-XXXX.');
  }

  await auth.authStateReady().catch(() => {});
  if (!auth.currentUser || auth.currentUser.uid !== params.user.uid) {
    throw new Error('Sesi masuk Anda belum siap. Silakan muat ulang atau masuk kembali.');
  }

  let codeHash = await hashTeamInviteCodeClient(trimmed);
  let idToken = await auth.currentUser.getIdToken().catch(() => '');
  if (idToken) {
    let resp = await fetch('/api/teams/join', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ inviteCode: trimmed }),
    }).catch(() => null);

    if (resp && resp.status === 401) {
      idToken = await auth.currentUser.getIdToken(true).catch(() => '');
      if (idToken) {
        resp = await fetch('/api/teams/join', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ inviteCode: trimmed }),
        }).catch(() => null);
      }
    }

    if (resp) {
      const payload = (await resp.json().catch(() => ({}))) as {
        codeHash?: string;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(payload.error || 'Gagal memvalidasi kode tim di server.');
      }
      if (payload.codeHash) {
        codeHash = payload.codeHash;
      }
    }
  }

  const invitePath = `workspaceInvites/${codeHash}`;
  const inviteRef = doc(db, 'workspaceInvites', codeHash);
  let inviteSnap;
  try {
    inviteSnap = await getDoc(inviteRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, invitePath);
  }
  if (!inviteSnap.exists()) {
    throw new Error('Kode tim tidak ditemukan. Periksa kembali kode undangan Anda.');
  }

  const inv = inviteSnap.data() as {
    workspaceId: string;
    workspaceName: string;
    approvalMode: TeamApprovalMode;
    active: boolean;
    expiresAtMs?: number | null;
    maxMembers: number;
    currentMemberCount: number;
  };

  if (!inv.active) {
    throw new Error('Kode tim sudah dinonaktifkan oleh Ketua Tim.');
  }
  if (typeof inv.expiresAtMs === 'number' && inv.expiresAtMs <= Date.now()) {
    throw new Error('Kode tim ini sudah kedaluwarsa. Minta kode baru kepada Ketua Tim.');
  }
  if (inv.maxMembers > 0 && inv.currentMemberCount >= inv.maxMembers) {
    throw new Error('Batas maksimal anggota untuk kode tim ini sudah penuh.');
  }

  const cleanName = params.user.name.trim().slice(0, 80) || 'Anggota Tim';
  const cleanEmail =
    params.user.email.trim().toLowerCase().slice(0, 160) || `${params.user.uid}@mightyshare.local`;
  const readyProfile = await ensureUserProfileReady({
    uid: params.user.uid,
    name: cleanName,
    email: cleanEmail,
  });
  const previousWorkspaceId = readyProfile?.workspaceId?.trim() || null;

  const memberPath = `workspaces/${inv.workspaceId}/members/${params.user.uid}`;
  const memberRef = doc(db, 'workspaces', inv.workspaceId, 'members', params.user.uid);
  let existingMember;
  try {
    existingMember = await getDoc(memberRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, memberPath);
  }

  if (existingMember.exists()) {
    const mData = existingMember.data() as { status?: WorkspaceMemberStatus; role?: WorkspaceRole };
    const st: WorkspaceMemberStatus = mData.status === 'pending' ? 'pending' : 'active';
    const rl: WorkspaceRole =
      mData.role === 'owner' || mData.role === 'viewer' ? mData.role : 'editor';

    // If user was pending under manual approval and invite code is now auto-join, reset pending row so they join cleanly as active
    if (st === 'pending' && rl !== 'owner' && inv.approvalMode === 'auto') {
      try {
        await deleteDoc(memberRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, memberPath);
      }
    } else {
      try {
        await updateDoc(doc(db, 'users', params.user.uid), {
          workspaceId: inv.workspaceId,
          role: rl,
          onboardingCompleted: st === 'active',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${params.user.uid}`);
      }
      const movedFolderCount =
        st === 'active'
          ? await migrateOwnedFoldersToWorkspace(params.user.uid, inv.workspaceId).catch(() => 0)
          : 0;
      return {
        status: st,
        workspaceId: inv.workspaceId,
        workspaceName: inv.workspaceName,
        movedFolderCount,
      };
    }
  }

  const joinStatus: WorkspaceMemberStatus = inv.approvalMode === 'auto' ? 'active' : 'pending';
  const batch = writeBatch(db);
  batch.set(memberRef, {
    uid: params.user.uid,
    workspaceId: inv.workspaceId,
    name: cleanName,
    email: cleanEmail,
    role: 'editor',
    status: joinStatus,
    inviteCodeHash: codeHash,
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(inviteRef, {
    currentMemberCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', params.user.uid), {
    workspaceId: inv.workspaceId,
    role: 'editor',
    onboardingCompleted: joinStatus === 'active',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    console.error(
      'Join team batch commit failed:',
      JSON.stringify({
        error: err instanceof Error ? err.message : String(err),
        uid: params.user.uid,
        workspaceId: inv.workspaceId,
        codeHash,
        approvalMode: inv.approvalMode,
      })
    );
    const rawMsg = err instanceof Error ? err.message : '';
    if (
      rawMsg.toLowerCase().includes('missing or insufficient permissions') ||
      rawMsg.toLowerCase().includes('permission-denied')
    ) {
      throw new Error(
        'Gagal bergabung ke tim karena izin atau validasi kode ditolak Firestore. Pastikan kode tim masih aktif, belum kedaluwarsa, dan belum melebihi batas anggota.'
      );
    }
    throw err;
  }

  if (previousWorkspaceId && previousWorkspaceId !== inv.workspaceId) {
    void deleteDoc(doc(db, 'workspaces', previousWorkspaceId, 'members', params.user.uid)).catch(
      () => {}
    );
  }

  const movedFolderCount =
    joinStatus === 'active'
      ? await migrateOwnedFoldersToWorkspace(params.user.uid, inv.workspaceId).catch(() => 0)
      : 0;

  return {
    status: joinStatus,
    workspaceId: inv.workspaceId,
    workspaceName: inv.workspaceName,
    movedFolderCount,
  };
}

export async function cancelPendingJoinClient(uid: string, workspaceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', uid));
  } catch {
    // ignore if already removed by owner
  }
  await updateDoc(doc(db, 'users', uid), {
    workspaceId: null,
    role: null,
    onboardingCompleted: false,
    updatedAt: serverTimestamp(),
  });
}

export async function getOwnerInviteConfig(
  workspaceId: string
): Promise<WorkspaceInviteConfig | null> {
  const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'ownerConfig', 'invite'));
  if (!snap.exists()) return null;
  const d = snap.data() as Record<string, unknown>;
  const activeCodeHash = String(d.activeCodeHash || '');
  let currentMemberCount = 0;
  if (activeCodeHash) {
    try {
      const invSnap = await getDoc(doc(db, 'workspaceInvites', activeCodeHash));
      if (invSnap.exists()) {
        currentMemberCount = Number((invSnap.data() as { currentMemberCount?: number }).currentMemberCount || 0);
      }
    } catch {
      // ignore
    }
  }
  return {
    workspaceId,
    activeCode: String(d.activeCode || ''),
    activeCodeHash,
    approvalMode: d.approvalMode === 'manual' ? 'manual' : 'auto',
    expiryPreset:
      d.expiryPreset === '7d' || d.expiryPreset === '30d' ? d.expiryPreset : 'never',
    expiresAt: nullableString(d.expiresAt),
    expiresAtMs: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : null,
    maxMembers: typeof d.maxMembers === 'number' ? d.maxMembers : 0,
    active: Boolean(d.active),
    currentMemberCount,
  };
}

export async function saveOwnerInviteConfig(params: {
  workspaceId: string;
  workspaceName: string;
  ownerId: string;
  existing?: WorkspaceInviteConfig | null;
  approvalMode: TeamApprovalMode;
  expiryPreset: InviteExpiryPreset;
  maxMembers: number;
  active: boolean;
  regenerateCode?: boolean;
}): Promise<WorkspaceInviteConfig> {
  let activeCode = params.existing?.activeCode || '';
  let activeCodeHash = params.existing?.activeCodeHash || '';
  let referenceNowMs = Date.now();

  if (params.regenerateCode || !activeCode || !activeCodeHash) {
    const idToken = await auth.currentUser?.getIdToken().catch(() => '');
    if (idToken) {
      const resp = await fetch('/api/teams/invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ workspaceId: params.workspaceId }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        inviteCode?: string;
        codeHash?: string;
        serverNowMs?: number;
        error?: string;
      };
      if (!resp.ok || !data.inviteCode || !data.codeHash) {
        throw new Error(data.error || 'Gagal membuat kode undangan tim.');
      }
      activeCode = data.inviteCode;
      activeCodeHash = data.codeHash;
      if (typeof data.serverNowMs === 'number' && Number.isFinite(data.serverNowMs)) {
        referenceNowMs = Math.max(referenceNowMs, data.serverNowMs);
      }
    } else {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const pick = (len: number) => {
        const bytes = new Uint8Array(len);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
      };
      activeCode = `MSG-${pick(4)}-${pick(4)}`;
      activeCodeHash = await hashTeamInviteCodeClient(activeCode);
    }
  }

  const trimmedWsName = params.workspaceName.trim().slice(0, 100);
  const cleanWorkspaceName =
    trimmedWsName.length >= 2 ? trimmedWsName : 'Mighty Share Workspace';

  const nowMs = referenceNowMs;
  const expiresAtMs =
    params.expiryPreset === '7d'
      ? Math.round(nowMs + 7 * 86400000)
      : params.expiryPreset === '30d'
      ? Math.round(nowMs + 30 * 86400000)
      : null;
  const expiresAt = expiresAtMs ? new Date(expiresAtMs).toISOString() : null;
  const cleanMaxMembers = Math.max(0, Math.min(500, Math.round(params.maxMembers || 0)));
  let preservedCount = params.regenerateCode
    ? 0
    : Math.max(0, Math.min(1000, Math.round(params.existing?.currentMemberCount || 0)));

  const oldHash = params.existing?.activeCodeHash;
  if (oldHash && oldHash !== activeCodeHash) {
    try {
      await deleteDoc(doc(db, 'workspaceInvites', oldHash));
    } catch {
      // ignore if already removed
    }
  }

  const inviteDocRef = doc(db, 'workspaceInvites', activeCodeHash);
  const existingInviteSnap = !params.regenerateCode
    ? await getDoc(inviteDocRef).catch(() => null)
    : null;

  const existingInviteData = existingInviteSnap?.exists()
    ? (existingInviteSnap.data() as Record<string, unknown>)
    : null;
  const canUpdateExistingInvite = Boolean(
    existingInviteData &&
      existingInviteData.codeHash === activeCodeHash &&
      existingInviteData.workspaceId === params.workspaceId &&
      existingInviteData.ownerId === params.ownerId &&
      existingInviteData.createdAt != null
  );

  if (canUpdateExistingInvite && existingInviteData) {
    if (
      typeof existingInviteData.currentMemberCount === 'number' &&
      Number.isFinite(existingInviteData.currentMemberCount)
    ) {
      preservedCount = Math.max(0, Math.min(1000, Math.round(existingInviteData.currentMemberCount)));
    }
    await updateDoc(inviteDocRef, {
      workspaceName: cleanWorkspaceName,
      approvalMode: params.approvalMode,
      active: params.active,
      expiresAt,
      expiresAtMs,
      maxMembers: cleanMaxMembers,
      currentMemberCount: preservedCount,
      updatedAt: serverTimestamp(),
    });
  } else {
    if (existingInviteSnap?.exists()) {
      await deleteDoc(inviteDocRef).catch(() => {});
    }
    await setDoc(inviteDocRef, {
      codeHash: activeCodeHash,
      workspaceId: params.workspaceId,
      workspaceName: cleanWorkspaceName,
      ownerId: params.ownerId,
      approvalMode: params.approvalMode,
      active: params.active,
      expiresAt,
      expiresAtMs,
      maxMembers: cleanMaxMembers,
      currentMemberCount: preservedCount,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await setDoc(doc(db, 'workspaces', params.workspaceId, 'ownerConfig', 'invite'), {
    workspaceId: params.workspaceId,
    ownerId: params.ownerId,
    activeCode,
    activeCodeHash,
    approvalMode: params.approvalMode,
    expiryPreset: params.expiryPreset,
    expiresAt,
    expiresAtMs,
    maxMembers: cleanMaxMembers,
    active: params.active,
    updatedAt: serverTimestamp(),
  });

  return {
    workspaceId: params.workspaceId,
    activeCode,
    activeCodeHash,
    approvalMode: params.approvalMode,
    expiryPreset: params.expiryPreset,
    expiresAt,
    expiresAtMs,
    maxMembers: cleanMaxMembers,
    active: params.active,
    currentMemberCount: preservedCount,
  };
}

export async function listWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
  const snap = await getDocs(
    query(collection(db, 'workspaces', workspaceId, 'members'), limit(200))
  );
  const members: WorkspaceMember[] = snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      uid: String(data.uid || d.id),
      workspaceId,
      name: String(data.name || 'Anggota'),
      email: String(data.email || ''),
      role: data.role === 'owner' || data.role === 'viewer' ? data.role : 'editor',
      status: data.status === 'pending' ? 'pending' : 'active',
      joinedAt: timestampToIso(data.joinedAt),
      updatedAt: timestampToIso(data.updatedAt),
    };
  });

  const rank: Record<WorkspaceRole, number> = { owner: 0, editor: 1, viewer: 2 };
  return members.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
    return a.joinedAt.localeCompare(b.joinedAt);
  });
}

export async function updateWorkspaceMemberRoleOrStatus(
  workspaceId: string,
  memberUid: string,
  patch: { role?: 'editor' | 'viewer'; status?: 'active' | 'pending' }
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.role) payload.role = patch.role;
  if (patch.status) payload.status = patch.status;
  await updateDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid), payload);
}

export async function removeOrLeaveWorkspaceMember(
  workspaceId: string,
  memberUid: string,
  isSelfLeaving = false
): Promise<void> {
  await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid));
  if (isSelfLeaving) {
    await updateDoc(doc(db, 'users', memberUid), {
      workspaceId: null,
      role: null,
      onboardingCompleted: false,
      updatedAt: serverTimestamp(),
    });
  }
}
