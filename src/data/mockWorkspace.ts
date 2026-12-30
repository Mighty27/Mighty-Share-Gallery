import type {
  ActivityLog,
  AnalyticsRange,
  AnalyticsSeriesPoint,
  Folder,
  MediaItem,
  WorkspaceSettings,
} from '../types';

export const DEMO_WORKSPACE_CREDENTIALS = {
  username: 'demo',
  email: 'demo@mightyshare.id',
  password: 'password123',
  name: 'Studio Nusa Kreatif',
} as const;

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  workspaceName: 'Mighty Share Workspace',
  shareDomain: 'mightyshare.id',
  allowOriginalDownload: true,
  autoWatermark: false,
  defaultExpiryDays: 0,
  trashRetentionDays: 30,
  storageLimitMb: 5120,
  allowClientProofing: true,
};

const now = Date.now();
const daysAgoIso = (days: number) => new Date(now - days * 86400000).toISOString();
const hoursAgoIso = (hours: number) => new Date(now - hours * 3600000).toISOString();

export const INITIAL_DEMO_FOLDERS: Folder[] = [
  {
    id: 'fld_demo_bromo',
    name: 'Ekspedisi Kaldera Bromo',
    slug: 'ekspedisi-kaldera-bromo',
    description: 'Dokumentasi fajar, lanskap vulkanik, dan potret editorial beresolusi penuh.',
    status: 'public',
    visits: 148,
    downloads: 64,
    expiresAt: null,
    createdAt: daysAgoIso(22),
    updatedAt: daysAgoIso(2),
    deletedAt: null,
    coverUrl: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
  },
  {
    id: 'fld_demo_arsitektur',
    name: 'Arsitektur & Geometri Beton',
    slug: 'arsitektur-geometri-beton',
    description: 'Kumpulan foto komersial klien studio dengan akses kata sandi (demo: sandi2026).',
    status: 'protected',
    passwordHash: 'sandi2026',
    visits: 92,
    downloads: 41,
    expiresAt: new Date(now + 20 * 86400000).toISOString(),
    createdAt: daysAgoIso(14),
    updatedAt: daysAgoIso(1),
    deletedAt: null,
    coverUrl: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
  },
  {
    id: 'fld_demo_draft',
    name: 'Arsip Pribadi & Draft Seleksi',
    slug: 'arsip-pribadi-draft',
    description: 'Folder privat internal studio sebelum dikirimkan ke klien.',
    status: 'private',
    visits: 18,
    downloads: 5,
    expiresAt: null,
    createdAt: daysAgoIso(7),
    updatedAt: hoursAgoIso(12),
    deletedAt: null,
    coverUrl: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
  },
];

export const INITIAL_DEMO_MEDIA: MediaItem[] = [
  {
    id: 'med_demo_1',
    folderId: 'fld_demo_bromo',
    title: 'Fajar Kaldera Tengger',
    url: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
    thumbnailUrl: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
    mimeType: 'image/jpeg',
    dimensions: '1920×1080',
    sizeMb: 4.82,
    downloads: 29,
    uploadedAt: daysAgoIso(21),
    deletedAt: null,
    originalFilename: 'L1040821.DNG',
    originalFormat: 'DNG',
    wasRaw: true,
    tags: ['lanskap', 'fajar', 'editorial'],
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
  },
  {
    id: 'med_demo_2',
    folderId: 'fld_demo_arsitektur',
    title: 'Geometri Beton & Bayangan',
    url: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
    thumbnailUrl: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
    mimeType: 'image/jpeg',
    dimensions: '1600×1200',
    sizeMb: 4.25,
    downloads: 41,
    uploadedAt: daysAgoIso(13),
    deletedAt: null,
    originalFilename: 'DSCF4912.RAF',
    originalFormat: 'RAF',
    wasRaw: true,
    tags: ['arsitektur', 'monokrom'],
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
  },
  {
    id: 'med_demo_3',
    folderId: 'fld_demo_draft',
    title: 'Penyangrai Kopi Senja',
    url: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
    thumbnailUrl: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
    mimeType: 'image/jpeg',
    dimensions: '1200×1600',
    sizeMb: 3.98,
    downloads: 5,
    uploadedAt: daysAgoIso(6),
    deletedAt: null,
    originalFilename: 'ILCE-7RV_0319.ARW',
    originalFormat: 'ARW',
    wasRaw: true,
    tags: ['street', 'potret'],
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
  },
  {
    id: 'med_demo_4',
    folderId: 'fld_demo_bromo',
    title: 'Pasang Surut Pasir Vulkanik',
    url: '/src/assets/images/gallery_coastal_horizon_1797514961084.jpg',
    thumbnailUrl: '/src/assets/images/gallery_coastal_horizon_1797514961084.jpg',
    mimeType: 'image/jpeg',
    dimensions: '1600×1200',
    sizeMb: 4.51,
    downloads: 35,
    uploadedAt: daysAgoIso(18),
    deletedAt: null,
    originalFilename: 'R5_8824.CR3',
    originalFormat: 'CR3',
    wasRaw: true,
    tags: ['pantai', 'horizon'],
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
  },
];

export const INITIAL_DEMO_ACTIVITIES: ActivityLog[] = [
  {
    id: 'act_seed_1',
    type: 'download',
    message: 'Fajar Kaldera Tengger diunduh (resolusi asli)',
    folderId: 'fld_demo_bromo',
    createdAt: hoursAgoIso(2),
  },
  {
    id: 'act_seed_2',
    type: 'visit',
    message: 'Tautan /f/arsitektur-geometri-beton dikunjungi klien',
    folderId: 'fld_demo_arsitektur',
    createdAt: hoursAgoIso(5),
  },
  {
    id: 'act_seed_3',
    type: 'upload',
    message: '4 media RAW berhasil diimpor ke workspace demo',
    folderId: 'fld_demo_bromo',
    createdAt: daysAgoIso(2),
  },
];

export function buildAnalyticsSeries(
  range: AnalyticsRange,
  totalVisits: number,
  totalDownloads: number
): AnalyticsSeriesPoint[] {
  const safeVisits = Math.max(0, Math.round(totalVisits));
  const safeDownloads = Math.max(0, Math.round(totalDownloads));

  const labels: string[] = [];
  const weights: number[] = [];

  if (range === '7d') {
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      labels.push(dayNames[d.getDay()]);
      weights.push([0.11, 0.14, 0.12, 0.16, 0.15, 0.19, 0.13][6 - i]);
    }
  } else if (range === '30d') {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.now() - i * 5 * 86400000);
      labels.push(
        d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
      );
      weights.push([0.12, 0.15, 0.14, 0.18, 0.19, 0.22][5 - i]);
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      labels.push(d.toLocaleDateString('id-ID', { month: 'short' }));
      weights.push([0.05, 0.06, 0.07, 0.08, 0.07, 0.09, 0.08, 0.1, 0.09, 0.1, 0.1, 0.11][11 - i]);
    }
  }

  return labels.map((label, idx) => ({
    label,
    visits: Math.round(safeVisits * weights[idx]),
    downloads: Math.round(safeDownloads * weights[idx]),
  }));
}
