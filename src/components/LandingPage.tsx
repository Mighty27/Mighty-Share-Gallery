import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Camera,
  Check,
  Download,
  FileImage,
  FolderLock,
  Grid2x2,
  Heart,
  Link2,
  Moon,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import type { ThemeMode } from '../services/workspaceService';

type ModuleShowcaseId = 'delivery' | 'raw' | 'analytics' | 'trash';

interface LandingPageProps {
  theme: ThemeMode;
  isAuthenticated: boolean;
  onToggleTheme: () => void;
  onEnterLogin: () => void;
  onOpenDashboard: () => void;
  onPreviewSampleGallery: (slug: string) => void;
}

const MODULE_PREVIEWS: {
  id: ModuleShowcaseId;
  tabLabel: string;
  heading: string;
  summary: string;
  bullets: string[];
  image: string;
  imageAlt: string;
  captionTitle: string;
  captionMeta: string;
}[] = [
  {
    id: 'delivery',
    tabLabel: 'Galeri & Tautan Klien',
    heading: 'Pengiriman galeri klien dengan tampilan 4×4 Grid, Full Grid, dan List',
    summary:
      'Setiap folder memiliki tautan berbagi khusus (/f/:slug) dan QR Code yang bisa dipindai langsung dari ponsel. Klien dapat mengunduh foto satuan, memilih banyak foto sekaligus untuk diunduh langsung atau dikemas menjadi arsip ZIP, serta mengirim daftar pilihan favorit (Client Proofing) beserta catatan revisi.',
    bullets: [
      'Tiga tingkat kontrol akses: Publik, Terproteksi Kata Sandi (PIN), dan Privat',
      'Pengaturan masa aktif tautan otomatis (kedaluwarsa terjadwal)',
      'Lightbox resolusi penuh dengan informasi EXIF kamera lengkap',
    ],
    image: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
    imageAlt: 'Contoh tampilan foto arsitektur dalam galeri Mighty Share',
    captionTitle: 'Arsitektur Beton Minimalis',
    captionMeta: 'FUJIFILM GFX 100 II · 30 mm · f/11 · ISO 100',
  },
  {
    id: 'raw',
    tabLabel: 'Konverter RAW + EXIF',
    heading: 'Unggah hingga 100 berkas sekaligus dengan konversi RAW ke JPG otomatis',
    summary:
      'Tidak perlu mengonversi file mentah secara manual sebelum dikirim ke klien. Sistem membaca file DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, hingga HEIC langsung di browser, mengubahnya menjadi JPG kualitas 100% (4:4:4) tanpa merusak metadata EXIF kamera maupun orientasi foto.',
    bullets: [
      'Mempertahankan merek kamera, lensa, focal length, aperture, shutter speed, dan ISO',
      'Tersedia modul Konverter RAW mandiri untuk konversi cepat tanpa harus mengunggah',
      'Membuat thumbnail ringan otomatis agar galeri klien terbuka hemat kuota data',
    ],
    image: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
    imageAlt: 'Contoh potret monokrom hasil konversi RAW dengan detail tajam',
    captionTitle: 'ILCE-7RV_0319.ARW → JPG',
    captionMeta: 'SONY ILCE-7RM5 · 50 mm · f/2.0 · 1/320 s · ISO 400',
  },
  {
    id: 'analytics',
    tabLabel: 'Analitik & Proofing',
    heading: 'Pantau kunjungan, unduhan, dan pilihan favorit klien secara terpusat',
    summary:
      'Ketahui folder mana yang paling sering dibuka klien, berapa persen pengunjung yang mengunduh foto resolusi asli, dan rekap foto favorit yang dikirim melalui fitur Client Proofing dalam satu dasbor terstruktur.',
    bullets: [
      'Grafik tren Kunjungan & Unduhan dengan rentang 7 Hari, 30 Hari, dan 12 Bulan',
      'Perbandingan performa antar folder aktif dan log tautan sekali salin',
      'Riwayat aktivitas real-time: kunjungan baru, unggahan, dan unduhan resolusi penuh',
    ],
    image: '/src/assets/images/gallery_coastal_horizon_1797514961084.jpg',
    imageAlt: 'Contoh foto lanskap pesisir dengan data analitik dan kurasi',
    captionTitle: 'Ekspedisi Kaldera Bromo',
    captionMeta: '1.842 kunjungan · 694 unduhan · Rasio konversi 37,7%',
  },
  {
    id: 'trash',
    tabLabel: 'Sampah & Pemulihan',
    heading: 'Penghapusan aman dengan masa retensi sebelum terhapus permanen',
    summary:
      'Menghapus folder atau foto secara tidak sengaja tidak lagi berisiko kehilangan data. Semua item yang dihapus masuk ke Sampah terlebih dahulu dan tidak dihitung ke dalam metrik aktif selama masa retensi yang dapat Anda atur sendiri (7, 14, 30, atau 60 hari).',
    bullets: [
      'Pulihkan file atau folder ke posisi semula dengan satu klik',
      'Penghitung sisa hari retensi otomatis sebelum pembersihan permanen',
      'Opsi Hapus Permanen atau Kosongkan Sampah dengan konfirmasi pengaman in-page',
    ],
    image: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
    imageAlt: 'Contoh arsip fotografi lanskap yang dikelola dalam workspace',
    captionTitle: 'Retensi Sampah Terjadwal',
    captionMeta: 'Opsi retensi 7 · 14 · 30 · 60 Hari',
  },
];

export function LandingPage({
  theme,
  isAuthenticated,
  onToggleTheme,
  onEnterLogin,
  onOpenDashboard,
  onPreviewSampleGallery,
}: LandingPageProps) {
  const [activeShowcase, setActiveShowcase] = useState<ModuleShowcaseId>('delivery');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const selectedModule =
    MODULE_PREVIEWS.find((m) => m.id === activeShowcase) || MODULE_PREVIEWS[0];

  const primaryAction = isAuthenticated ? onOpenDashboard : onEnterLogin;
  const primaryLabel = isAuthenticated ? 'Buka Dashboard' : 'Masuk Workspace';

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#F8F9FA]/92 dark:bg-[#0A0A0B]/92 backdrop-blur-sm border-b border-[#E6E8EC] dark:border-[#232329]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#beranda"
            className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] whitespace-nowrap shrink-0"
          >
            Mighty Share
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7 text-xs font-medium text-[#6B7280] dark:text-[#A1A1AA]"
          >
            <a
              href="#fitur"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Fitur Utama
            </a>
            <a
              href="#cara-kerja"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cara Kerja
            </a>
            <a
              href="#modul"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Fungsi Modul
            </a>
            <a
              href="#keamanan"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Arsitektur
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={primaryAction}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Section 1: Hero Proposition */}
        <section id="beranda" className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
              <div className="space-y-5">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <span>Ruang Kerja Galeri Foto</span>
                  <span aria-hidden="true">·</span>
                  <span>Konversi RAW &amp; Pengiriman Klien</span>
                </div>

                <h1 className="text-[clamp(2.15rem,4vw,3.35rem)] font-semibold tracking-tight leading-[1.1] text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
                  Kelola arsip foto, konversi RAW, dan kirim galeri klien dari satu tempat.
                </h1>

                <p className="text-[15px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed max-w-xl">
                  Mighty Share Gallery membantu fotografer dan tim kreatif mengorganisasi folder foto, menjaga metadata EXIF tetap utuh saat konversi RAW ke JPG, membagikan tautan berproteksi kata sandi atau QR Code, serta memantau statistik unduhan dan pilihan favorit klien secara langsung.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={primaryAction}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] dark:bg-[#6366F1] text-white hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{primaryLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewSampleGallery('ekspedisi-kaldera-bromo')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Lihat Contoh Galeri Klien</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-5 border-t border-[#E6E8EC] dark:border-[#232329]">
                <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                  Tautan galeri publik tetap dapat dibuka klien tanpa harus membuat akun.
                </p>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  aria-label={theme === 'dark' ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-400" />
                      <span>Terang</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-3.5 h-3.5 text-[#6B7280]" />
                      <span>Gelap</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Right Dominant 16:9 Focal Visual */}
            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-2xl overflow-hidden border border-[#E6E8EC] dark:border-[#232329] bg-[#121215] relative min-h-[280px] lg:h-full">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_bromo_dawn_1797514958027.jpg"
                    alt="Dokumentasi fajar di Kaldera Bromo yang dikelola melalui Mighty Share Gallery"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover aspect-[16/10] lg:aspect-auto"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-zinc-400">
                    <Camera className="w-8 h-8 mb-2 opacity-60" />
                    <p className="text-xs">Fajar Kaldera Tengger · Arsip Studio</p>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent pointer-events-none" />
                <div className="absolute bottom-0 inset-x-0 p-5 sm:p-6 flex flex-wrap items-end justify-between gap-3 text-white">
                  <div className="space-y-1">
                    <p className="text-xs text-zinc-300 font-mono tabular-nums">
                      L1040821.DNG · Leica M11 · 35 mm · f/8.0 · ISO 64
                    </p>
                    <p className="text-sm font-semibold">Ekspedisi Kaldera Bromo</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPreviewSampleGallery('ekspedisi-kaldera-bromo')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/95 text-[#111827] hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Buka /f/ekspedisi-kaldera-bromo</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Capability Strip Below Hero Split */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                100 File
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Maksimal unggahan batch per sesi lengkap dengan progress per berkas
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#4F46E5] dark:text-[#6366F1]">
                JPG 100% + EXIF
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Konversi otomatis kamera RAW (DNG, CR3, NEF, ARW, RAF) tanpa kehilangan data lensa
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                3 Level Akses
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Folder Publik, Terproteksi Kata Sandi (PIN), atau Privat untuk kurasi internal
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                7–60 Hari
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Masa retensi Sampah (Soft Delete) sebelum folder atau foto dihapus permanen
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: Fitur & Fungsi Utama (Asymmetric Bento Grid) */}
        <section
          id="fitur"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329] space-y-8"
        >
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-[#4F46E5] dark:text-[#6366F1]">
              Fitur &amp; Fungsi Utama
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
              Seluruh alur distribusi foto dari meja editing hingga klien akhir.
            </h2>
            <p className="text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
              Dirancang khusus untuk kebutuhan produksi foto nyata—mulai dari konversi file kamera berukuran besar hingga pengunduhan banyak foto oleh klien di perangkat seluler.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Marquee Card 1 (2 cols) */}
            <article className="md:col-span-2 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <FileImage className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Unggahan Cerdas &amp; Konversi RAW</span>
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  Konverter RAW ke JPG kualitas penuh dengan thumbnail hemat data
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Seret dan lepas hingga 100 berkas foto dari kamera (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, HEIC, AVIF, TIFF). Sistem secara otomatis menghasilkan berkas JPG resolusi penuh bersama metadata EXIF asli sekaligus membuat versi thumbnail ringan sehingga seluruh galeri terbuka cepat tanpa membebani kuota internet klien.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#E6E8EC] dark:border-[#232329] text-xs">
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Format Input</p>
                  <p className="font-mono font-medium mt-0.5">RAW / HEIC / JPG</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Kualitas Output</p>
                  <p className="font-mono tabular-nums font-medium mt-0.5">JPG 4:4:4 (100%)</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Metadata Kamera</p>
                  <p className="font-medium mt-0.5">EXIF &amp; GPS Terjaga</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Optimalisasi Web</p>
                  <p className="font-medium mt-0.5">Thumbnail 320px + Cache</p>
                </div>
              </div>
            </article>

            {/* Card 2 (1 col) */}
            <article className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <Download className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Pengalaman Klien Seluler</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  Multi-Select Tekan Lama &amp; Unduh Langsung atau ZIP
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Klien dapat memilih tata letak 4×4 Grid, Full Grid, atau List, lalu menahan lama foto untuk mengaktifkan mode seleksi banyak guna mengunduh file langsung tanpa ZIP maupun dikemas ke satu file ZIP.
                </p>
              </div>
              <div className="flex items-center gap-3 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-[11px] text-[#6B7280] dark:text-[#71717A]">
                <Grid2x2 className="w-3.5 h-3.5 shrink-0" />
                <span>Default 4×4 Grid · Tanpa login klien</span>
              </div>
            </article>

            {/* Card 3 (1 col) */}
            <article className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <FolderLock className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Kontrol Privasi Folder</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  Tautan /f/:slug, Kata Sandi, Kedaluwarsa &amp; QR Code
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Setiap folder dilengkapi slug kustom otomatis, opsi perlindungan kata sandi klien, batas tanggal kedaluwarsa, serta modal QR Code siap unduh untuk kartu acara atau pesan singkat.
                </p>
              </div>
              <div className="flex items-center gap-3 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-[11px] text-[#6B7280] dark:text-[#71717A]">
                <QrCode className="w-3.5 h-3.5 shrink-0" />
                <span>Tautan sekali salin &amp; QR Code instan</span>
              </div>
            </article>

            {/* Marquee Card 4 (2 cols) */}
            <article className="md:col-span-2 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                    <Heart className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                    <span>Client Proofing</span>
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                    Pilihan Favorit &amp; Catatan Klien
                  </h3>
                  <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                    Klien menandai foto favorit untuk cetak album atau retouching lalu mengirim daftarnya beserta catatan langsung ke tab Analitik Anda.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                    <BarChart3 className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                    <span>Analitik &amp; Sampah Aman</span>
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                    Statistik Real-Time &amp; Pemulihan Soft Delete
                  </h3>
                  <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                    Lacak kunjungan dan rasio unduh folder aktif dengan grafik Recharts, sementara item terhapus aman di Sampah sebelum kedaluwarsa retensi.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-4 border-t border-[#E6E8EC] dark:border-[#232329] text-xs text-[#6B7280] dark:text-[#71717A]">
                <span className="inline-flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Log Tautan Publik</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Pulihkan Satu Klik</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Retensi 7–60 Hari</span>
                </span>
              </div>
            </article>
          </div>
        </section>

        {/* Section 3: Cara Kerja (4 Langkah Terstruktur) */}
        <section
          id="cara-kerja"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329] space-y-8"
        >
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-[#4F46E5] dark:text-[#6366F1]">
              Alur Penggunaan
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
              Empat langkah dari pemotretan hingga foto diterima klien.
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                title: '01. Buat Folder & Atur Akses',
                desc: 'Tentukan nama proyek, slug tautan /f/:slug otomatis, serta pilih status Publik, Kata Sandi, atau Privat lengkap dengan batas kedaluwarsa.',
              },
              {
                title: '02. Unggah & Konversi RAW',
                desc: 'Pilih hingga 100 foto JPG/RAW. Berkas RAW otomatis dikonversi ke JPG kualitas penuh sambil menjaga metadata kamera dan membuat thumbnail ringan.',
              },
              {
                title: '03. Bagikan Tautan atau QR',
                desc: 'Salin tautan berbagi atau unduh QR Code folder. Klien langsung melihat galeri di desktop maupun ponsel tanpa perlu menginstal aplikasi.',
              },
              {
                title: '04. Pantau Unduhan & Favorit',
                desc: 'Lihat grafik kunjungan, jumlah unduhan per foto, dan terima kiriman pilihan foto favorit (Proofing) klien langsung di dashboard Anda.',
              },
            ].map((step) => (
              <div
                key={step.title}
                className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-2.5"
              >
                <h3 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5]">
                  {step.title}
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Section 4: Interactive Module & Function Explorer */}
        <section
          id="modul"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329] space-y-8"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-medium text-[#4F46E5] dark:text-[#6366F1]">
                Fungsi Setiap Modul
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
                Kenali setiap modul di dalam workspace Anda.
              </h2>
            </div>

            {/* Segmented Interactive Switch */}
            <div
              role="tablist"
              aria-label="Pilih modul untuk melihat fungsinya"
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329]"
            >
              {MODULE_PREVIEWS.map((mod) => (
                <button
                  key={mod.id}
                  type="button"
                  role="tab"
                  aria-selected={activeShowcase === mod.id}
                  onClick={() => setActiveShowcase(mod.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeShowcase === mod.id
                      ? 'bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827]'
                      : 'text-[#6B7280] dark:text-[#A1A1AA] hover:text-[#111827] dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  {mod.tabLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <h3 className="text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  {selectedModule.heading}
                </h3>
                <p className="text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  {selectedModule.summary}
                </p>
                <ul className="space-y-2.5 pt-2">
                  {selectedModule.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className="flex items-start gap-2.5 text-xs text-[#111827] dark:text-[#F4F4F5]"
                    >
                      <Check className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1] shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-[#E6E8EC] dark:border-[#232329] flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={primaryAction}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <span>{isAuthenticated ? 'Buka Modul Ini' : 'Coba di Workspace'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#18181C] relative min-h-[260px] lg:min-h-[360px]">
              <img
                src={selectedModule.image}
                alt={selectedModule.imageAlt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 p-5 sm:p-6 text-white space-y-1">
                <p className="text-sm font-semibold">{selectedModule.captionTitle}</p>
                <p className="text-xs font-mono tabular-nums text-zinc-300">
                  {selectedModule.captionMeta}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Architecture & Security + Final Conversion */}
        <section
          id="keamanan"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-4">
              <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                <ShieldCheck className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                <span>Arsitektur Penyimpanan &amp; Keamanan Data</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                Terintegrasi Cloud Firestore &amp; Arsip Media Bot Telegram
              </h2>
              <p className="text-xs sm:text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                Akun cloud Anda menggunakan autentikasi Firebase (Email/Kata Sandi atau Google), menyimpan indeks metadata dan hak akses folder di Cloud Firestore, serta mengarsipkan foto resolusi penuh dan thumbnail di Bot Telegram pribadi Anda tanpa batasan kompresi media sosial. Tersedia pula mode workspace lokal yang langsung tersimpan di browser untuk pengujian cepat.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-xs">
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">Akses Terisolasi</p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Folder terproteksi PIN diverifikasi lewat hash SHA-256
                  </p>
                </div>
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">Watermark Opsional</p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Atur label workspace di pratinjau galeri publik lewat Pengaturan
                  </p>
                </div>
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">Light &amp; Dark Mode</p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Tampilan adaptif beserta grafik analitik yang nyaman di mata
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#111827] dark:bg-[#18181F] border border-[#232329] rounded-2xl p-6 sm:p-8 text-white flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <h2 className="text-xl font-semibold tracking-tight [text-wrap:balance]">
                  Siap mengelola dan membagikan galeri foto Anda?
                </h2>
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  Masuk ke workspace untuk membuat folder pertama, mengonversi file RAW kamera, atau memantau analitik tautan klien Anda.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={primaryAction}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{primaryLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E6E8EC] dark:border-[#232329] bg-white dark:bg-[#121215]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280] dark:text-[#71717A]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#111827] dark:text-[#F4F4F5]">
              Mighty Share Gallery
            </span>
            <span aria-hidden="true">·</span>
            <span>Ruang Kerja Fotografi &amp; Pengiriman Galeri Klien</span>
          </div>

          <div className="flex items-center gap-5">
            <a
              href="#fitur"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors"
            >
              Fitur
            </a>
            <a
              href="#cara-kerja"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors"
            >
              Cara Kerja
            </a>
            <button
              type="button"
              onClick={primaryAction}
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer"
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
