import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  Camera,
  Check,
  Download,
  FileImage,
  Grid2x2,
  Heart,
  KeyRound,
  Moon,
  QrCode,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  Users,
} from 'lucide-react';
import type { ThemeMode } from '../services/workspaceService';

type ModuleShowcaseId = 'delivery' | 'team' | 'raw' | 'analytics' | 'bot';

interface LandingPageProps {
  theme: ThemeMode;
  isAuthenticated: boolean;
  onToggleTheme: () => void;
  onEnterLogin: () => void;
  onOpenDashboard: () => void;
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
    tabLabel: 'Galeri & Proofing',
    heading: 'Pengiriman galeri klien dengan tampilan 4×4 Grid, Full Grid, List & Proofing',
    summary:
      'Setiap folder memiliki tautan berbagi (/f/:slug) dan QR Code instan yang langsung terbuka di browser klien tanpa login. Klien dapat menekan lama untuk memilih banyak foto, mengunduh langsung atau via arsip ZIP, serta mengirim pilihan foto favorit beserta catatan revisi.',
    bullets: [
      'Tiga tingkat akses folder: Publik, Terproteksi Kata Sandi (PIN SHA-256), dan Privat',
      'Sampul folder dapat dipilih langsung dari foto mana pun dan jadwal kedaluwarsa otomatis',
      'Lightbox resolusi penuh dengan metadata kamera EXIF lengkap dan kontrol unduhan/watermark',
    ],
    image: '/src/assets/images/gallery_brutalist_light_1797514961243.jpg',
    imageAlt: 'Contoh tampilan foto arsitektur dalam galeri Mighty Share',
    captionTitle: 'Arsitektur Beton Minimalis',
    captionMeta: 'FUJIFILM GFX 100 II · 30 mm · f/11 · ISO 100',
  },
  {
    id: 'team',
    tabLabel: 'Manajemen Tim',
    heading: 'Halaman Manajemen Tim terpisah untuk kolaborasi studio dan migrasi folder',
    summary:
      'Undang fotografer, editor, maupun klien peninjau ke dalam satu workspace studio melalui Kode Undangan Tim (MSG-XXXX-XXXX) atau tautan gabung langsung. Ketua Tim dapat mengatur batas anggota, masa berlaku kode, mode persetujuan otomatis atau manual, serta peran tiap kolaborator.',
    bullets: [
      'Tiga peran terstruktur: Ketua Tim (penuh), Editor (kelola folder & media), dan Peninjau (lihat saja)',
      'Gabung atau pindah ke tim lain dengan memindahkan seluruh folder yang pernah diunggah secara otomatis',
      'Foto pada folder pindahan tetap terbaca aman melalui kunci baca workspace asal',
    ],
    image: '/src/assets/images/team_studio_collaboration_1798883985062.jpg',
    imageAlt: 'Dua fotografer studio meninjau hasil foto bersama di monitor kalibrasi',
    captionTitle: 'Kolaborasi Tim Studio Terpusat',
    captionMeta: 'Ketua Tim · Editor · Peninjau · Kode Undangan MSG-XXXX-XXXX',
  },
  {
    id: 'raw',
    tabLabel: 'Konverter RAW + EXIF',
    heading: 'Unggah batch hingga 100 berkas dengan konversi RAW ke JPG otomatis',
    summary:
      'Baca berkas mentah kamera seperti DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, hingga HEIC langsung di browser. Sistem mengubahnya menjadi JPG kualitas 100% (4:4:4) tanpa merusak metadata EXIF dan orientasi, sekaligus membuat thumbnail 320px ringan agar galeri tetap cepat.',
    bullets: [
      'Mempertahankan merek kamera, lensa, focal length, aperture, shutter speed, ISO, dan koordinat GPS',
      'Modul Konverter RAW mandiri untuk konversi cepat di tempat tanpa perlu mengunggah',
      'Pengunduhan berkas klien otomatis menyematkan kembali data EXIF JPEG asli',
    ],
    image: '/src/assets/images/gallery_street_monochrome_1797514960763.jpg',
    imageAlt: 'Contoh potret monokrom hasil konversi RAW dengan detail tajam',
    captionTitle: 'ILCE-7RV_0319.ARW → JPG',
    captionMeta: 'SONY ILCE-7RM5 · 50 mm · f/2.0 · 1/320 s · ISO 400',
  },
  {
    id: 'analytics',
    tabLabel: 'Analitik, Sampah & Pengaturan',
    heading: 'Pantau performa tautan, pulihkan data di Sampah, dan kelola kebijakan workspace',
    summary:
      'Amati tren kunjungan dan unduhan per folder dalam rentang 7 Hari, 30 Hari, hingga 12 Bulan beserta rekap kiriman Client Proofing. Item yang dihapus masuk ke Sampah terlebih dahulu dengan masa retensi 7–60 hari, sementara Pengaturan Workspace menyinkronkan kebijakan berbagi ke seluruh tim.',
    bullets: [
      'Pengaturan tersinkron cloud: Domain berbagi kustom, izin unduhan asli, watermark pratinjau, & proofing',
      'Diagnostik koneksi langsung untuk memeriksa latensi Cloud Firestore dan status Bot Telegram',
      'Pemulihan item di Sampah satu klik atau pembersihan otomatis sesuai retensi yang dipilih',
    ],
    image: '/src/assets/images/gallery_coastal_horizon_1797514961084.jpg',
    imageAlt: 'Contoh foto lanskap pesisir dengan data analitik dan kurasi',
    captionTitle: 'Ekspedisi Kaldera & Retensi Terjadwal',
    captionMeta: 'Analitik 7H–12B · Client Proofing · Retensi Sampah 7–60 Hari',
  },
  {
    id: 'bot',
    tabLabel: 'Bot Telegram Pribadi',
    heading: 'Setup Bot Database Telegram Pribadi 4 langkah tanpa token plaintext di browser',
    summary:
      'Setiap workspace studio menyiapkan Bot Database Telegram pribadinya sendiri saat onboarding—mulai dari saran username bot ringkas, pairing QR Code @BotFather atau input token terenkripsi server, hingga memilih arsip ke Obrolan Pribadi maupun Grup/Channel khusus tim.',
    bullets: [
      'Tanpa bergantung pada bot default publik—arsip media sepenuhnya berada di bot dan ruang Telegram Anda',
      'Kredensial bot disegel di server (uploadSeal & readSeal) dan tidak pernah disimpan terbuka di browser',
      'Foto tersimpan dalam resolusi asli tanpa kompresi ulang seperti halnya media sosial biasa',
    ],
    image: '/src/assets/images/hero_bromo_dawn_1797514958027.jpg',
    imageAlt: 'Dokumentasi fajar Kaldera Bromo dalam arsip Bot Telegram pribadi',
    captionTitle: 'Arsip Media Bot Telegram Studio',
    captionMeta: 'Obrolan Pribadi atau Channel · Resolusi Asli · Sealed Server Relay',
  },
];

export function LandingPage({
  theme,
  isAuthenticated,
  onToggleTheme,
  onEnterLogin,
  onOpenDashboard,
}: LandingPageProps) {
  const [activeShowcase, setActiveShowcase] = useState<ModuleShowcaseId>('delivery');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [moduleImgFailed, setModuleImgFailed] = useState<Record<string, boolean>>({});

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
              Fitur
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
              Modul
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <span>Workspace Fotografi</span>
                  <span aria-hidden="true">·</span>
                  <span>Bot Telegram Pribadi</span>
                  <span aria-hidden="true">·</span>
                  <span>Manajemen Tim &amp; RAW</span>
                </div>

                <h1 className="text-[clamp(2.15rem,4vw,3.35rem)] font-semibold tracking-tight leading-[1.1] text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
                  Kelola arsip foto tim, Bot Telegram pribadi, dan galeri klien dari satu tempat.
                </h1>

                <p className="text-[15px] text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed max-w-xl">
                  Mighty Share menyatukan setup Bot Database Telegram pribadi, manajemen tim studio berbasis peran dengan kode undangan, konversi RAW ke JPG ber-EXIF utuh, serta pengiriman tautan galeri berproteksi PIN, QR Code, dan Client Proofing dalam satu workspace terstruktur.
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

                  <a
                    href="#fitur"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] text-[#111827] dark:text-[#F4F4F5] hover:bg-zinc-50 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Lihat Konfigurasi</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-5 border-t border-[#E6E8EC] dark:border-[#232329]">
                <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                  Mendukung login Email/Google, tautan undangan tim <span className="font-mono">/?join=</span>, serta galeri publik tanpa akun klien.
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
                    alt="Dokumentasi fajar di Kaldera Bromo yang dikelola melalui Mighty Share Workspace"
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
                    <p className="text-sm font-semibold">
                      Arsip Resolusi Penuh di Bot Telegram Pribadi dengan EXIF Utuh
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Capability Strip Below Hero Split */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8">
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                Bot Pribadi
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Setup 4 langkah terenkripsi via @BotFather QR &amp; target Obrolan Pribadi atau Channel
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#4F46E5] dark:text-[#6366F1]">
                3 Peran Tim
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Ketua Tim, Editor, dan Peninjau dengan kode undangan MSG &amp; migrasi folder otomatis
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                100 File + RAW
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Unggah batch dan konversi DNG, CR3, NEF, ARW, RAF ke JPG 100% dengan EXIF terjaga
              </p>
            </div>
            <div className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-5 space-y-1">
              <p className="text-xl font-semibold tracking-tight tabular-nums text-[#111827] dark:text-[#F4F4F5]">
                7–60 Hari
              </p>
              <p className="text-xs text-[#6B7280] dark:text-[#71717A]">
                Retensi Sampah terjadwal plus auto-logout sesi 30 menit dan kontrol akses 3 tingkat
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: Fitur & Konfigurasi Utama (Asymmetric Bento Grid) */}
        <section
          id="fitur"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329] space-y-8"
        >
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-medium text-[#4F46E5] dark:text-[#6366F1]">
              Fitur &amp; Konfigurasi Terbaru
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
              Infrastruktur studio dari setup bot pribadi hingga pengiriman galeri tim.
            </h2>
            <p className="text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
              Setiap pembaruan dirancang untuk kolaborasi studio foto—mulai dari halaman Manajemen Tim khusus, setup Bot Telegram mandiri, konverter RAW otomatis, hingga pengaturan keamanan workspace yang tersinkron di cloud.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Marquee Card 1 (2 cols): Team Management & Folder Migration */}
            <article className="md:col-span-2 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <Users className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Halaman Manajemen Tim Terpisah</span>
                </div>
                <h3 className="text-lg font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  Kolaborasi studio dengan kode undangan MSG-XXXX-XXXX dan migrasi folder otomatis
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Kelola anggota tim dari halaman khusus Manajemen Tim. Bagikan kode atau tautan undangan dengan masa berlaku (7 hari, 30 hari, atau tanpa batas), pilih persetujuan otomatis maupun manual, tetapkan peran Ketua Tim, Editor, atau Peninjau, serta pindahkan seluruh folder unggahan anggota saat bergabung atau berpindah ke tim baru tanpa memutus foto yang sudah diarsipkan.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[#E6E8EC] dark:border-[#232329] text-xs">
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Format Undangan</p>
                  <p className="font-mono font-medium mt-0.5">MSG-XXXX-XXXX</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Mode Gabung</p>
                  <p className="font-medium mt-0.5">Auto-Join / Manual</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Batas &amp; Durasi</p>
                  <p className="font-mono tabular-nums font-medium mt-0.5">5–50 · 7H / 30H / ∞</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280] dark:text-[#71717A]">Pindah Tim</p>
                  <p className="font-medium mt-0.5">Auto-Migrasi Folder</p>
                </div>
              </div>
            </article>

            {/* Card 2 (1 col): Personal Telegram Bot Setup */}
            <article className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <Bot className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Setup Bot Telegram Pribadi</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  Wizard 4 langkah untuk bot database milik studio sendiri
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Buat bot dengan saran username ringkas (<span className="font-mono">ms_*_bot</span>), hubungkan via pairing @BotFather/QR atau token terenkripsi server, lalu pilih tujuan arsip di Obrolan Pribadi maupun Grup/Channel—tanpa bergantung pada bot default server.
                </p>
              </div>
              <div className="flex items-center gap-3 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-[11px] text-[#6B7280] dark:text-[#71717A]">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Token disegel server · Nol plaintext di browser</span>
              </div>
            </article>

            {/* Card 3 (1 col): RAW Converter & Batch Upload */}
            <article className="bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                  <FileImage className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                  <span>Konverter RAW + Batch 100</span>
                </div>
                <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                  JPG 4:4:4 kualitas penuh dengan metadata EXIF &amp; GPS terjaga
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                  Unggah hingga 100 berkas DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, atau HEIC sekaligus, maupun konversi cepat di modul Konverter RAW mandiri. Thumbnail 320px otomatis dibuat untuk memuat galeri ringan.
                </p>
              </div>
              <div className="flex items-center gap-3 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-[11px] text-[#6B7280] dark:text-[#71717A]">
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Unduhan klien tetap menyertakan EXIF asli</span>
              </div>
            </article>

            {/* Marquee Card 4 (2 cols): Client Gallery, Proofing & Workspace Settings */}
            <article className="md:col-span-2 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                    <Heart className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                    <span>Pengalaman Klien &amp; Proofing</span>
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                    Multi-select ZIP, QR Code &amp; pilihan favorit
                  </h3>
                  <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                    Klien membuka <span className="font-mono">/f/:slug</span> tanpa akun dengan tampilan 4×4 Grid, Full Grid, atau List, menekan lama untuk unduh langsung/ZIP, serta mengirim pilihan favorit dan catatan revisi ke tab Analitik.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                    <SlidersHorizontal className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                    <span>Pengaturan &amp; Sampah Aman</span>
                  </div>
                  <h3 className="text-base font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                    Kebijakan cloud &amp; pemulihan Soft Delete
                  </h3>
                  <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                    Atur domain berbagi kustom, izin unduh asli, watermark pratinjau, kedaluwarsa default, serta retensi Sampah 7–60 hari lengkap dengan diagnostik Firestore &amp; Telegram di halaman Pengaturan.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-4 border-t border-[#E6E8EC] dark:border-[#232329] text-xs text-[#6B7280] dark:text-[#71717A]">
                <span className="inline-flex items-center gap-1.5">
                  <Grid2x2 className="w-3.5 h-3.5" />
                  <span>4×4 Grid · Full · List</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Code &amp; PIN SHA-256</span>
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
              Empat langkah dari persiapan bot studio hingga foto diterima klien.
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                title: '01. Setup Bot atau Gabung Tim',
                desc: 'Masuk dengan Email/Google, siapkan Bot Telegram pribadi lewat wizard 4 langkah, atau masukkan Kode Tim MSG-XXXX-XXXX untuk bergabung ke workspace studio.',
              },
              {
                title: '02. Buat Folder & Konversi RAW',
                desc: 'Buat folder dengan slug /f/:slug, atur status Publik, PIN, atau Privat, lalu unggah hingga 100 berkas RAW/JPG lengkap dengan EXIF utuh dan thumbnail otomatis.',
              },
              {
                title: '03. Bagikan Tautan, QR & Proofing',
                desc: 'Bagikan tautan atau QR Code ke klien. Klien memilih foto favorit, mengirim catatan revisi, serta mengunduh langsung atau dikemas ke ZIP.',
              },
              {
                title: '04. Kelola Tim, Analitik & Kebijakan',
                desc: 'Atur peran Editor/Peninjau atau pindah tim di Manajemen Tim, pantau grafik kunjungan dan unduhan, serta sesuaikan retensi Sampah di Pengaturan.',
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
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-medium text-[#4F46E5] dark:text-[#6366F1]">
                Fungsi Setiap Modul
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5] [text-wrap:balance]">
                Kenali seluruh modul dan konfigurasi terbaru di workspace Anda.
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
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#111827] dark:bg-[#F4F4F5] text-white dark:text-[#111827] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{isAuthenticated ? 'Buka Modul Ini' : 'Coba di Workspace'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-[#18181C] relative min-h-[260px] lg:min-h-[360px]">
              {!moduleImgFailed[selectedModule.id] ? (
                <img
                  src={selectedModule.image}
                  alt={selectedModule.imageAlt}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setModuleImgFailed((prev) => ({ ...prev, [selectedModule.id]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-zinc-400">
                  <Camera className="w-8 h-8 mb-2 opacity-60" />
                  <p className="text-xs">{selectedModule.captionTitle}</p>
                </div>
              )}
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

        {/* Section 5: Architecture, Security Configurations & Final Conversion */}
        <section
          id="keamanan"
          className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 border-t border-[#E6E8EC] dark:border-[#232329]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7 bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 sm:p-8 space-y-4">
              <div className="flex items-center gap-2 text-xs text-[#6B7280] dark:text-[#71717A]">
                <ShieldCheck className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1]" />
                <span>Arsitektur Keamanan &amp; Konfigurasi Workspace</span>
              </div>
              <h2 className="text-xl font-semibold tracking-tight text-[#111827] dark:text-[#F4F4F5]">
                Terisolasi di Cloud Firestore dengan Kredensial Bot Tersegel Server
              </h2>
              <p className="text-xs sm:text-sm text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                Autentikasi Firebase (Email/Kata Sandi &amp; Google) menjaga setiap workspace beserta hak akses Ketua Tim, Editor, dan Peninjau di Cloud Firestore. Token bot Telegram disegel di server (<span className="font-mono">uploadSeal</span> &amp; <span className="font-mono">readSeal</span>) sehingga tidak pernah terekspos di klien, sementara folder yang berpindah tim tetap dapat diakses melalui kunci baca sumbernya.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[#E6E8EC] dark:border-[#232329] text-xs">
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                    PIN SHA-256 &amp; Auto-Logout
                  </p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Folder terproteksi PIN diverifikasi lewat hash SHA-256 dan sesi keluar otomatis setelah 30 menit nonaktif
                  </p>
                </div>
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                    Domain, Watermark &amp; Proofing
                  </p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Atur custom share domain, izin unduhan asli, label watermark, serta diagnostik koneksi live di Pengaturan
                  </p>
                </div>
                <div>
                  <p className="font-medium text-[#111827] dark:text-[#F4F4F5]">
                    Tema Terang &amp; Gelap
                  </p>
                  <p className="text-[#6B7280] dark:text-[#71717A] mt-0.5">
                    Antarmuka dan grafik analitik beradaptasi konsisten pada mode Terang maupun Gelap
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#111827] dark:bg-[#18181F] border border-[#232329] rounded-2xl p-6 sm:p-8 text-white flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <h2 className="text-xl font-semibold tracking-tight [text-wrap:balance]">
                  Siap menyiapkan bot pribadi atau bergabung ke tim studio Anda?
                </h2>
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                  Masuk ke workspace untuk menjalankan wizard Bot Telegram pribadi, mengelola kolaborator di Manajemen Tim, atau mengonversi dan membagikan galeri foto pertama Anda.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={primaryAction}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111827] dark:text-[#F4F4F5]">
              Mighty Share Workspace
            </span>
            <span aria-hidden="true">·</span>
            <span>Arsip Bot Pribadi, Manajemen Tim &amp; Pengiriman Galeri Klien</span>
          </div>

          <div className="flex items-center gap-5">
            <a
              href="#fitur"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors whitespace-nowrap"
            >
              Fitur
            </a>
            <a
              href="#cara-kerja"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors whitespace-nowrap"
            >
              Cara Kerja
            </a>
            <a
              href="#modul"
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors whitespace-nowrap"
            >
              Modul
            </a>
            <button
              type="button"
              onClick={primaryAction}
              className="hover:text-[#111827] dark:hover:text-[#F4F4F5] transition-colors cursor-pointer whitespace-nowrap"
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
