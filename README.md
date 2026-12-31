# absensi-klinik

Aplikasi web React + TypeScript untuk absensi karyawan klinik (QR dan selfie), pengelolaan jadwal shift, pengajuan cuti/izin, serta laporan bulanan.

**Live Demo:** [ofy424.github.io/absensi-klinik](https://ofy424.github.io/absensi-klinik/)

![Tampilan utama absensi-klinik pada laptop dan ponsel dalam Mode Demo](docs/images/absensi-klinik-hero.png)

## Daftar Isi

- [Mode Demo dan Kredensial](#mode-demo-dan-kredensial)
- [Fitur Aplikasi](#fitur-aplikasi)
- [Teknologi yang Dipakai](#teknologi-yang-dipakai)
- [Struktur Proyek](#struktur-proyek)
- [Cara Menjalankan dan Menguji di Lokal](#cara-menjalankan-dan-menguji-di-lokal)
- [Deploy GitHub Pages dan Produksi](#deploy-github-pages-dan-produksi)
- [Keterbatasan yang Diketahui](#keterbatasan-yang-diketahui)
- [Lisensi](#lisensi)

## Mode Demo dan Kredensial

Halaman GitHub Pages berjalan dalam **Mode Demo Terisolasi** (`VITE_DEMO_MODE=true`) menggunakan data simulasi lokal di `localStorage` browser, tanpa terhubung ke backend atau database produksi. Klik **"Isi Otomatis Akun Demo"** pada halaman login atau gunakan akun berikut:

| Peran | Nama Contoh | Username | PIN |
|---|---|---|---|
| Admin Klinik | Admin Demo | `admin.demo` | `123456` |
| Karyawan | Siti Rahma | `karyawan.demo` | `123456` |

## Fitur Aplikasi

### 1. Dasbor Admin dan Kepala Klinik

![Halaman Dasbor absensi-klinik dengan ringkasan statistik kehadiran](docs/images/absensi-klinik-fitur-dasbor.png)

Dasbor menampilkan ringkasan kehadiran karyawan, keterlambatan, izin/cuti, serta kondisi shift pada periode berjalan. Pengguna dengan peran Kepala Klinik atau Admin dapat memantau kondisi harian klinik sebelum membuka rincian per menu.

### 2. Kehadiran Tim dan Absensi Karyawan

![Halaman Kehadiran Tim absensi-klinik pada tampilan laptop](docs/images/absensi-klinik-fitur-kehadiran.png)

Karyawan mencatat absensi masuk dan pulang melalui pemindaian QR atau selfie dengan pemeriksaan lokasi pada mode produksi, sedangkan tim dan pimpinan memantau status hadir harian pada menu **Kehadiran Tim**. Halaman **Riwayat** dan **Pengajuan** mencatat rekap absensi pribadi serta pengajuan cuti, izin, atau sakit.

### 3. Jadwal, Shift, dan Manajemen Karyawan

![Halaman Jadwal dan Shift Admin di absensi-klinik](docs/images/absensi-klinik-fitur-jadwal.png)

Admin dapat mengatur daftar karyawan, lokasi absensi beserta radiusnya, definisi shift (misalnya Pagi dan Sore), serta pembagian jadwal bulanan. Perubahan jadwal atau penugasan pengganti dapat dilakukan langsung dari panel admin.

### 4. Laporan Bulanan, Ekspor Excel, dan PDF

![Halaman Laporan Bulanan absensi-klinik dengan opsi ekspor Excel dan PDF](docs/images/absensi-klinik-fitur-laporan.png)

Menu **Laporan** menyusun rekap kehadiran bulanan per karyawan untuk dievaluasi atau diarsipkan. Data rekap dapat diekspor ke file Excel (`.xlsx`) menggunakan SheetJS maupun dicetak ke format PDF menggunakan `jsPDF` dan `jspdf-autotable`.

## Teknologi yang Dipakai

- **Frontend:** React `19.2.0`, TypeScript `5.9.3`, Vite `8.4.6`, React Router `7.18.8`
- **QR, Dokumen & Utilitas:** `qrcode`, `jsqr`, `xlsx`, `jspdf`, `jspdf-autotable`
- **API Proxy:** Cloudflare Pages Functions (`functions/api/[[path]].ts`)
- **Backend Produksi (Opsional):** Google Apps Script (`apps-script/`), Google Sheets, Google Drive, dan `MailApp`
- **Pengujian:** Vitest `5.1.2`, Testing Library (`@testing-library/react`, `@testing-library/user-event`), `jsdom`

## Struktur Proyek

```text
.
├── .github/workflows/pages.yml   # Workflow build & deploy demo ke GitHub Pages
├── apps-script/                  # Backend TypeScript yang dibundel ke Google Apps Script
├── docs/
│   ├── PANDUAN-DEPLOY.md         # Panduan instalasi produksi langkah demi langkah
│   ├── images/                   # Gambar showcase utama dan fitur (1600x900)
│   ├── screenshots/              # Screenshot sumber Mode Demo (1440x900 & 390x844)
│   └── templates/                # Template HTML & script render PNG
├── functions/                    # Proxy Cloudflare Pages Functions ke Apps Script
├── public/                       # Ikon PWA, manifest, service worker, dan _headers
├── scripts/                      # Script build Apps Script, Pages, dan UI smoke test
├── src/                          # Kode React (components, context, lib, pages)
├── tests/                        # 17 file unit & integration test Vitest
├── package.json
└── vite.config.ts
```

## Cara Menjalankan dan Menguji di Lokal

Prasyarat: **Node.js 22+** dan **npm**.

1. Pasang dependency dan jalankan pengujian:
   ```powershell
   npm ci
   npm test
   ```
2. Jalankan pemeriksaan tipe dan build:
   ```powershell
   npm run typecheck
   npm run build
   npm run build:gas
   ```
3. Jalankan server pengembangan lokal:
   ```powershell
   npm run dev
   ```
   Buka `http://127.0.0.1:5173/?demo=1` untuk mengaktifkan Mode Demo lokal tanpa `.dev.vars` atau backend.

## Deploy GitHub Pages dan Produksi

- **GitHub Pages (Demo):** Workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) otomatis membangun versi demo (`VITE_DEMO_MODE='true'`, `VITE_BASE_PATH=/absensi-klinik/`) dan memublikasikan `dist/` setiap push ke `main`.
- **Produksi (Cloudflare Pages + Google Apps Script):** Lihat panduan lengkap di [Panduan Deploy](docs/PANDUAN-DEPLOY.md). Jangan memasukkan URL Apps Script atau `APP_SHARED_SECRET` ke kode frontend atau workflow publik.

## Keterbatasan yang Diketahui

- **Fitur perangkat & server dinonaktifkan di Mode Demo:** Kamera QR/selfie, verifikasi lokasi GPS, pengiriman email, penyimpanan Google Drive, serta perubahan absensi manual/QR cetak oleh Admin dinonaktifkan pada demo publik dan hanya berjalan di instalasi produksi.
- **Data demo tersimpan lokal:** Perubahan di Mode Demo disimpan di `localStorage` browser; gunakan tombol **Reset data simulasi di browser ini** di halaman masuk untuk mengembalikan data awal.

## Lisensi

Repository ini tidak menggunakan lisensi open-source (hak cipta dilindungi pemilik). Kode dan aset disediakan sebagai portofolio publik untuk keperluan peninjauan karya, bukan untuk disalin atau didistribusikan ulang tanpa izin.
