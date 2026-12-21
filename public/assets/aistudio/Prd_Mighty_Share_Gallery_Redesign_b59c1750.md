# PRD — Redesign Mighty Share Gallery (User Dashboard & Modular Workspace)

**Versi Dokumen:** 1.1  
**Tanggal:** 21 Desember 2026  
**Target Platform:** Web App (Desktop, Tablet, Mobile — Responsive)  
**Target Build Environment:** Google AI Studio (Build / React + TypeScript + Tailwind CSS)  
**Repositori Asal:** `https://github.com/Mighty27/Mighty-Share-Gallery`

> **Catatan Konteks:** Repositori GitHub asal tidak dapat diakses secara langsung saat penyusunan dokumen ini. Oleh karena itu, PRD ini menetapkan spesifikasi lengkap desain ulang antarmuka, arsitektur modul, alur autentikasi awal (*Login Page*), fitur *soft delete* (**Sampah / File Sementara**), dan skema data *front-end*. Saat membangun di Google AI Studio, unggah atau tempel file *backend*/API/skema database asli dari repositori Anda agar integrasi berjalan mulus.

---

## 1. Latar Belakang & Tujuan Produk

### 1.1 Masalah yang Ingin Diselesaikan
- Antarmuka galeri statis kurang efektif untuk kreator atau tim yang perlu **mengelola banyak folder**, memantau **jumlah kunjungan** dan **total unduhan**, serta mengontrol **keamanan tautan berbagi** secara terpusat.
- Aplikasi memerlukan gerbang akses langsung (**Login Page**) agar dashboard pribadi terlindungi sebelum pengguna masuk ke ruang kerja.
- Penghapusan file secara permanen terlalu berisiko; diperlukan sistem **penghapusan sementara (Sampah / Soft Delete)** agar file yang terhapus masih bisa dipulihkan sebelum dihapus permanen.

### 1.2 Tujuan Utama
1. Mengarahkan pengunjung yang belum terautentikasi langsung ke **Login Page** minimalis sebelum masuk ke **User Dashboard**.
2. Menghadirkan **User Dashboard** bersih dan modern (estetika *Linear / Vercel*) dengan dukungan *Light Mode* dan *Dark Mode*.
3. Memisahkan setiap sistem utama ke dalam modul independen melalui navigasi *sidebar*, termasuk modul **Sampah (File Sementara)**.
4. Menyediakan visualisasi **Chart Total Unduhan & Kunjungan** interaktif dengan filter rentang waktu.
5. Menyediakan **Starter Prompt siap pakai** agar seluruh desain ulang dapat langsung dieksekusi di Google AI Studio.

---

## 2. Pengguna Target (Personas)

| Persona | Kebutuhan Utama |
| :--- | :--- |
| **Kreator / Fotografer / Studio (Admin)** | Login aman ke dashboard, membuat folder per klien/proyek, mengunggah media, memulihkan file dari Sampah, melihat analitik kunjungan & unduhan, serta mengatur kata sandi folder. |
| **Penerima Tautan (Pengunjung / Klien)** | Mengakses tautan publik (`/f/:slug`) tanpa perlu login dashboard admin, melihat pratinjau resolusi tinggi, dan mengunduh file. |

---

## 3. Arsitektur Informasi & Alur Masuk

### 3.1 Alur Autentikasi Awal (Direct Login Entry)
- Saat aplikasi dibuka pertama kali (belum ada sesi login aktif), pengguna **langsung diarahkan ke halaman `/login`** — dashboard dan semua modul internal tidak dirender sebelum autentikasi berhasil.
- Setelah login berhasil, pengguna otomatis masuk ke `/dashboard`.
- Tombol **Keluar (Logout)** tersedia di footer sidebar untuk mengakhiri sesi dan mengembalikan pengguna ke `/login`.
- Pengecualian rute: tautan publik `/f/:slug` tetap dapat diakses oleh penerima tautan tanpa login admin.

### 3.2 Navigasi Dashboard (App Shell)
- **Sidebar Kiri (`w-64`, collapsible drawer pada mobile):**
  - Brand Header (`Mighty Share — Workspace`)
  - Grup **Utama**:
    1. `Ringkasan` (Dashboard)
    2. `Manajemen Folder` (dengan *badge* jumlah folder aktif)
    3. `Galeri Media` (dengan *badge* jumlah file aktif)
  - Grup **Sistem**:
    4. `Analitik & Tautan`
    5. `Sampah` (File terhapus sementara + *badge* jumlah item di Sampah)
    6. `Pengaturan`
  - Footer Sidebar: Indikator kuota penyimpanan (*progress bar*, termasuk atau terpisah untuk file di Sampah) + Profil Workspace + tombol **Keluar**.
- **Sticky Top Bar (`h-16`):**
  - Kiri: Tombol *hamburger* (mobile) + Judul & Subjudul halaman aktif.
  - Kanan: Tombol *Theme Toggle* (Light/Dark), tombol sekunder `+ Folder Baru`, tombol utama `Unggah`.

---

## 4. Sistem Desain (Design System)

### 4.1 Palet Warna
| Token | Light Mode | Dark Mode | Penggunaan |
| :--- | :--- | :--- | :--- |
| **Canvas** | `#F8F9FA` | `#0A0A0B` | Latar belakang halaman utama & Login Page |
| **Surface** | `#FFFFFF` | `#121215` | Form login, kartu KPI, panel chart, tabel, sidebar, modal |
| **Line / Border** | `#E6E8EC` | `#232329` | Garis pemisah *hairline* |
| **Primary Ink** | `#111827` | `#F4F4F5` | Teks utama & tombol primer |
| **Muted Text** | `#6B7280` | `#71717A` | Label sekunder, timestamp, header tabel |
| **Accent** | `#4F46E5` (Indigo 600) | `#6366F1` (Indigo 500) | Garis/batang chart unduhan & metrik unduhan |
| **Semantic: Publik** | `#ECFDF5` / `#047857` | `#022C22` / `#6EE7B7` | Badge status *Publik* |
| **Semantic: Sandi** | `#FFFBEB` / `#B45309` | `#451A03` / `#FCD34D` | Badge status *Dilindungi Kata Sandi* |
| **Semantic: Privat** | `#F3F4F6` / `#4B5563` | `#27272A` / `#D4D4D8` | Badge status *Privat* |
| **Semantic: Hapus** | `#FFF1F2` / `#BE123C` | `#4C0519` / `#FDA4AF` | Aksi *Hapus Permanen* / *Kosongkan Sampah* |

### 4.2 Tipografi & Tata Letak
- **Font:** `Inter` (300, 400, 500, 600, 700).
- **Angka:** Wajib memakai `tabular-nums` pada semua KPI, kolom tabel, sisa hari retensi Sampah, dan indikator penyimpanan.
- **Sudut & Bayangan:** `rounded-2xl` untuk kartu utama, form login, dan modal; `rounded-lg` untuk tombol/input/baris aksi; *shadow* minimal dengan border *hairline*.
- **Ikon:** `lucide-react` (konsisten ukuran `14px`–`16px`).

---

## 5. Spesifikasi Fungsional per Modul

### 5.1 Modul 0: Login Page (`/login`) — Halaman Masuk Utama
- Tampil **pertama kali** saat pengguna membuka web tanpa sesi aktif.
- Tata letak minimalis terpusat (*centered card*) atau *clean split-screen* (kolom kiri: visual editorial/ringkasan nilai produk; kolom kanan: form login bersih).
- Elemen Form:
  - Logo & nama `Mighty Share Workspace`.
  - Toggle mode tema (*Light/Dark*) di sudut kanan atas.
  - Input **Email / Username**.
  - Input **Kata Sandi** dengan tombol *show/hide password*.
  - Checkbox **Ingat sesi saya**.
  - Pesan validasi *inline* jika kolom kosong atau kredensial tidak cocok (tanpa `alert()`).
  - Tombol primer **Masuk ke Dashboard** dengan *loading state* singkat.
  - *(Untuk prototipe AI Studio: sertakan info kredensial demo opsional agar mudah diuji, atau hubungkan ke Auth backend asli).*

### 5.2 Modul 1: Ringkasan Dashboard (`/dashboard`)
- **4 Kartu KPI** (hanya menghitung folder & media aktif, tidak termasuk isi Sampah):
  1. `Total Kunjungan` (akumulasi `folder.visits` + persentase tren).
  2. `Total Unduhan` (akumulasi `folder.downloads` + persentase tren).
  3. `Total Folder` (jumlah folder aktif + rincian `X publik · Y privat/sandi`).
  4. `Rasio Unduh` (`(Total Unduhan / Total Kunjungan) × 100%`).
- **Chart Total Unduhan & Kunjungan:**
  - *Area/Line Chart* (`recharts` atau `Chart.js`) dengan switcher `7 Hari`, `30 Hari`, `12 Bulan`, kontainer `h-72`, tooltip interaktif.
- **Aktivitas Terbaru:** Feed 4–8 kejadian terbaru (unduhan, kunjungan, unggahan, pemindahan ke Sampah, pemulihan file).
- **Tabel Daftar Folder yang Dibuat:** `Folder`, `Status`, `File`, `Kunjungan`, `Unduhan`, `Aksi` (`Salin Tautan` & `Buka Folder`).

### 5.3 Modul 2: Manajemen Folder (`/folders`)
- Pencarian nama/deskripsi + Filter status (`Semua Status`, `Publik`, `Kata Sandi`, `Privat`) + Tombol `+ Folder Baru`.
- Grid kartu folder dengan cover otomatis, badge status, mini statistik (`File`, `Kunjungan`, `Unduhan`), serta aksi `Buka Isi`, `Salin Tautan`, `Edit`, dan `Pindahkan ke Sampah` (*soft delete* dengan konfirmasi *inline*).
- Modal Buat / Edit Folder (auto-slug, deskripsi, status akses, opsi kata sandi jika `protected`).

### 5.4 Modul 3: Galeri Media (`/media`)
- Filter dropdown `Semua Folder` / per folder + Pencarian judul + Tombol `Unggah Media`.
- Grid kartu media aktif (tidak menampilkan file dengan `deletedAt != null`).
- Modal Unggah *drag-and-drop* dengan pratinjau langsung, auto-fill judul, dan deteksi dimensi/ukuran.
- Lightbox pratinjau dengan info metadata, dropdown **Pindahkan ke Folder**, tombol **Unduh** (menambah counter unduhan), dan tombol **Pindahkan ke Sampah** (*soft delete*).

### 5.5 Modul 4: Sampah / File Sementara (`/trash`)
- **Banner Informasi Retensi:** Menjelaskan bahwa item di Sampah disimpan sementara selama **30 hari** (dapat diatur di Pengaturan) sebelum otomatis dihapus permanen.
- **Toolbar:**
  - Filter jenis item (`Semua`, `File Media`, `Folder`).
  - Tombol **Pulihkan Semua** & tombol destruktif **Kosongkan Sampah** (wajib konfirmasi modal *in-page*, bukan `window.confirm()`).
- **Tabel / Grid Item Terhapus:**
  - Thumbnail, nama item, jenis (`File` / `Folder`), asal folder sebelumnya, tanggal dihapus (`deletedAt`), dan **sisa hari sebelum hapus permanen** (mis. `28 hari tersisa`).
  - Aksi per item:
    - **Pulihkan (`Restore`)**: Mengembalikan `deletedAt` menjadi `null` dan menampilkan item kembali di folder/galeri aslinya (jika folder asalnya juga sudah terhapus, kembalikan ke folder default atau pulihkan foldernya sekaligus).
    - **Hapus Permanen (`Delete Forever`)**: Menghapus data & file secara permanen setelah konfirmasi *inline*.
- **Empty State:** Tampilan bersih jika Sampah kosong (*"Tidak ada file sementara di Sampah"*).

### 5.6 Modul 5: Analitik & Tautan (`/analytics`)
- **Bar Chart Performa per Folder:** Perbandingan `Kunjungan` vs `Unduhan` tiap folder aktif.
- **Ringkasan Tautan Berbagi & Tabel Log Tautan:** URL publik, status keamanan, kunjungan, unduhan, tombol `Salin`.

### 5.7 Modul 6: Pengaturan (`/settings`)
- **Profil Workspace:** Nama Workspace & Domain Berbagi.
- **Default Keamanan & Berbagi:** Toggle izin unduh kualitas asli, toggle watermark pratinjau, masa aktif tautan default (`7 Hari`, `30 Hari`, `Tanpa batas`).
- **Penyimpanan & Retensi Sampah:** Dropdown lama penyimpanan file sementara di Sampah (`7 Hari`, `14 Hari`, `30 Hari`, `60 Hari`).

### 5.8 Halaman Publik Penerima Tautan (`/f/:slug`)
- Rute publik terpisah dari dashboard admin (tidak memerlukan login).
- Jika folder berstatus `protected`, tampilkan form kata sandi sebelum menampilkan gambar.
- Mencatat kunjungan dan unduhan secara otomatis ke analitik dashboard.

---

## 6. Model Data & Kontrak API (TypeScript Interfaces)

```typescript
export type FolderStatus = 'public' | 'protected' | 'private';

export interface AuthSession {
  isAuthenticated: boolean;
  user: {
    id: string;
    name: string;
    email: string;
    role: 'admin' | 'creator';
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
}

export interface AnalyticsSeriesPoint {
  label: string;
  downloads: number;
  visits: number;
}

export interface ActivityLog {
  id: string;
  type: 'download' | 'visit' | 'upload' | 'folder_create' | 'folder_update' | 'trash_move' | 'trash_restore' | 'trash_purge';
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
}
```

### Rekomendasi Endpoint API
| Method | Endpoint | Fungsi |
| :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Autentikasi user & membuat sesi/token |
| `POST` | `/api/auth/logout` | Mengakhiri sesi |
| `GET` | `/api/dashboard/summary?range=7d\|30d\|12m` | KPI aktif, chart unduhan/kunjungan, dan aktivitas terbaru |
| `GET` | `/api/folders` | Daftar folder aktif (`deletedAt IS NULL`) |
| `POST` | `/api/folders` | Membuat folder baru |
| `PATCH` | `/api/folders/:id` | Mengedit folder |
| `DELETE` | `/api/folders/:id` | *Soft delete* folder (set `deletedAt`) |
| `GET` | `/api/media?folderId=...&q=...` | Daftar media aktif (`deletedAt IS NULL`) |
| `POST` | `/api/media/upload` | Unggah media baru |
| `PATCH` | `/api/media/:id` | Pindah folder / ubah judul |
| `DELETE` | `/api/media/:id` | *Soft delete* media (set `deletedAt`) |
| `GET` | `/api/trash` | Mengambil semua folder & media di Sampah (`deletedAt IS NOT NULL`) |
| `POST` | `/api/trash/:type/:id/restore` | Memulihkan folder atau media dari Sampah |
| `DELETE` | `/api/trash/:type/:id` | Menghapus item secara permanen |
| `DELETE` | `/api/trash/empty` | Mengosongkan seluruh isi Sampah |

---

## 7. Kebutuhan Non-Fungsional
- **Keamanan:** Semua rute dashboard (`/dashboard`, `/folders`, `/media`, `/analytics`, `/trash`, `/settings`) wajib terlindungi *auth guard* dan mengarahkan ke `/login` jika belum login.
- **Responsivitas:** Mulus di mobile (`360px+`), tablet, dan desktop (`1440px+`) tanpa *horizontal overflow*.
- **Aksesibilitas:** Tidak memakai `alert()`, `confirm()`, atau `prompt()`. Semua aksi destruktif memakai konfirmasi *inline* atau modal *in-page*, dan semua status penting menampilkan *toast notification*.
- **Performa:** `loading="lazy"` pada gambar galeri dan pemisahan query aktif vs Sampah.

---

## 8. Kriteria Penerimaan (Acceptance Criteria)
1. Membuka URL root aplikasi saat belum login langsung menampilkan **Login Page**; setelah login berhasil, pengguna masuk ke **Ringkasan Dashboard**.
2. Menekan **Keluar** di sidebar mengakhiri sesi dan mengembalikan tampilan ke **Login Page**.
3. Menghapus file atau folder dari Galeri/Manajemen Folder **tidak langsung menghapus permanen**, melainkan memindahkannya ke modul **Sampah** dan mengurangi hitungan di KPI & badge aktif.
4. Di modul **Sampah**, pengguna dapat melihat sisa hari retensi, memulihkan item (**Pulihkan**), menghapus permanen (**Hapus Permanen**), atau mengosongkan seluruh Sampah (**Kosongkan Sampah**).
5. Chart **Total Unduhan & Kunjungan** dan filter rentang waktu (`7 Hari`, `30 Hari`, `12 Bulan`) bekerja dinamis pada mode terang maupun gelap.

---

## 9. Checklist Migrasi di Google AI Studio
- [ ] Upload file utama repositori `Mighty27/Mighty-Share-Gallery` ke Google AI Studio (struktur folder, `package.json`, auth/API routes, database schema).
- [ ] Tempelkan **Prompt Eksekusi PRD** (di bawah / disediakan di chat) bersama PRD ini.
- [ ] Pastikan *auth guard* rute login dan logika `deletedAt` (*soft delete* + *restore* + *purge*) terhubung ke *backend* asli.
- [ ] Uji alur: Login → Buat Folder → Unggah → Hapus ke Sampah → Pulihkan → Hapus Permanen → Logout.
