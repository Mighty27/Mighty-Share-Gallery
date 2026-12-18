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
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ExifSummary, FolderItem, PhotoItem } from '../types';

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

export async function hashFolderPin(folderId: string, pin: string): Promise<string> {
  const payload = new TextEncoder().encode(`lensaarsip-pin:${folderId}:${pin.trim()}`);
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
    unlocked: isPublic || isOwner,
    isOwner,
    ownerId,
    ownerName: typeof data.ownerName === 'string' ? data.ownerName : null,
    photoCount: typeof data.photoCount === 'number' ? data.photoCount : 0,
    totalBytes: typeof data.totalBytes === 'number' ? data.totalBytes : 0,
    rawCount: typeof data.rawCount === 'number' ? data.rawCount : 0,
    coverPhotoId: coverTelegramFileId || null,
    coverTelegramFileId: coverTelegramFileId || undefined,
    createdAt: timestampToIso(data.createdAt),
  };
}

function mapPhotoDoc(data: Record<string, unknown>): PhotoItem {
  const telegramFileId = typeof data.telegramFileId === 'string' ? data.telegramFileId : '';
  const thumbTelegramFileId =
    typeof data.thumbTelegramFileId === 'string' ? data.thumbTelegramFileId : '';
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
    const list = snap.docs.map((d) => mapFolderDoc(d.data(), currentUserId));
    return list.sort((a, b) => Number(b.isPublic) - Number(a.isPublic));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMyFolders(currentUserId: string): Promise<FolderItem[]> {
  const path = 'folders';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', currentUserId),
      limit(50)
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => mapFolderDoc(d.data(), currentUserId));
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
  pin: string;
  ownerId: string;
  ownerName: string;
}): Promise<FolderItem> {
  const folderId = `fld_${randomHex(12)}`;
  const slug = slugifyName(params.name);
  const name = params.name.trim().slice(0, 80);
  const description = params.description.trim().slice(0, 300);
  const ownerName = (params.ownerName.trim() || 'Fotografer').slice(0, 80);
  const galleryKey = params.isPublic ? 'public' : await hashFolderPin(folderId, params.pin);

  const folderPath = `folders/${folderId}`;
  try {
    await setDoc(doc(db, 'folders', folderId), {
      id: folderId,
      slug,
      name,
      description,
      isPublic: params.isPublic,
      ownerId: params.ownerId,
      ownerName,
      photoCount: 0,
      totalBytes: 0,
      rawCount: 0,
      coverTelegramFileId: '',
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

  if (!params.isPublic) {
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

  return {
    id: folderId,
    slug,
    name,
    description,
    isPublic: params.isPublic,
    unlocked: true,
    isOwner: true,
    ownerId: params.ownerId,
    ownerName,
    photoCount: 0,
    totalBytes: 0,
    rawCount: 0,
    coverPhotoId: null,
    createdAt: new Date().toISOString(),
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
  pin: string;
  ownerId: string;
}): Promise<void> {
  const { folder } = params;
  const oldKey = await getOwnerGalleryKey(folder.id);

  let newKey = oldKey;
  if (params.isPublic) {
    newKey = 'public';
  } else if (params.pin.trim().length > 0) {
    newKey = await hashFolderPin(folder.id, params.pin.trim());
  } else if (oldKey === 'public') {
    throw new Error('Masukkan kode PIN untuk mengunci folder privat.');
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
      existingPhotosSnap = await getDocs(query(collection(db, oldColPath), limit(500)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, oldColPath);
    }

    for (const photoDoc of existingPhotosSnap.docs) {
      const pData = photoDoc.data();
      const targetPath = `folders/${folder.id}/galleries/${newKey}/photos/${photoDoc.id}`;
      try {
        await setDoc(doc(db, targetPath), {
          ...pData,
          ownerId: params.ownerId,
          createdAt: serverTimestamp(),
        });
        await deleteDoc(doc(db, oldColPath, photoDoc.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, targetPath);
      }
    }

    const metaPath = `folders/${folder.id}/ownerMeta/config`;
    try {
      await setDoc(doc(db, 'folders', folder.id, 'ownerMeta', 'config'), {
        folderId: folder.id,
        ownerId: params.ownerId,
        activeGalleryKey: newKey,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, metaPath);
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
      isPublic: params.isPublic,
      ...(params.isPublic ? {} : { coverTelegramFileId: '' }),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}

export async function deleteFolderRecord(folderId: string): Promise<void> {
  const galleryKey = await getOwnerGalleryKey(folderId);
  const photosCol = `folders/${folderId}/galleries/${galleryKey}/photos`;

  try {
    const snap = await getDocs(query(collection(db, photosCol), limit(500)));
    for (const d of snap.docs) {
      await deleteDoc(doc(db, photosCol, d.id));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, photosCol);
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
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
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
    const photosPath = `folders/${folderDoc.id}/galleries/public/photos`;
    try {
      const pSnap = await getDocs(
        query(collection(db, photosPath), orderBy('createdAt', 'desc'), limit(100))
      );
      for (const p of pSnap.docs) {
        collected.push(mapPhotoDoc(p.data()));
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
}): Promise<PhotoItem> {
  const photoId = `pho_${randomHex(12)}`;
  const photoPath = `folders/${params.folder.id}/galleries/${params.galleryKey}/photos/${photoId}`;
  const cleanExif = sanitizeExifForFirestore(params.exif);
  const cleanThumbId = params.thumbTelegramFileId?.trim().slice(0, 300) || '';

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
    metadataPreserved: params.metadataPreserved,
    exif: cleanExif as ExifSummary,
    createdAt: new Date().toISOString(),
  };
}

export async function deletePhotoFromFolder(params: {
  folder: FolderItem;
  galleryKey: string;
  photo: PhotoItem;
}): Promise<void> {
  const { folder, galleryKey, photo } = params;
  const photoPath = `folders/${folder.id}/galleries/${galleryKey}/photos/${photo.id}`;
  try {
    await deleteDoc(doc(db, photoPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, photoPath);
  }

  const folderPath = `folders/${folder.id}`;
  try {
    await updateDoc(doc(db, folderPath), {
      photoCount: Math.max(0, folder.photoCount - 1),
      totalBytes: Math.max(0, (folder.totalBytes || 0) - photo.fileSize),
      rawCount: Math.max(0, (folder.rawCount || 0) - (photo.wasRaw ? 1 : 0)),
      coverTelegramFileId:
        folder.coverTelegramFileId === photo.telegramFileId
          ? ''
          : folder.coverTelegramFileId || '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, folderPath);
  }
}
