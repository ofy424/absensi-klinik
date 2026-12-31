# absensi-klinik

**Absen Studio - Karyawan Klinik Ibu dan Anak**

Demo interaktif berbasis React untuk absensi, jadwal, pengajuan, dan laporan klinik. Aplikasi produksi dan demo publik dipisahkan: GitHub Pages hanya memakai data simulasi di browser, sedangkan backend produksi tetap dikonfigurasi terpisah.

[![Buka Live Demo](docs/demo-button.png)](https://ofy424.github.io/absensi-klinik/)

![Showcase desktop dan mobile](docs/showcase-promo.jpg)

## Galeri tampilan fitur

Tangkapan layar berikut menampilkan fitur utama dalam mockup laptop dan ponsel. Data di gambar bersifat ilustratif dan hanya untuk demo.

| Dasbor Admin | Kehadiran Tim |
|---|---|
| ![Dasbor Admin di laptop dan ponsel](docs/showcase-admin-dashboard.jpg) | ![Kehadiran Tim di laptop dan ponsel](docs/showcase-team-attendance.jpg) |

| Jadwal & Shift | Manajemen Karyawan |
|---|---|
| ![Jadwal dan shift di laptop dan ponsel](docs/showcase-admin-schedules.jpg) | ![Manajemen karyawan di laptop dan ponsel](docs/showcase-admin-employees.jpg) |

| Absensi Karyawan |
|---|
| ![Absensi karyawan di laptop dan ponsel](docs/showcase-admin-attendance.jpg) |

## Akun demo

| Peran | Nama contoh | Username | PIN |
|---|---|---|---|
| Admin Klinik | Admin Demo | `admin.demo` | `123456` |
| Karyawan | Siti Rahma | `karyawan.demo` | `123456` |

Halaman login menyediakan tombol **Isi Otomatis Akun Demo** untuk kedua akun. Demo Pages aktif otomatis di `*.github.io`; data contoh dan perubahan yang didukung hanya disimpan di `localStorage` browser Anda. Tidak ada koneksi ke atau perubahan pada database produksi. Perubahan absensi manual oleh Admin dan pengelolaan QR cetak dinonaktifkan di demo, dengan pesan jelas dan tanpa perubahan palsu. Gunakan **Reset data simulasi di browser ini** di halaman masuk untuk mengembalikan seed.

## Fitur utama

- Login berbasis username dan PIN, dengan peran Admin/Kepala Klinik serta karyawan.
- Absensi QR atau selfie dengan pemeriksaan lokasi pada instalasi produksi.
- Beranda, jadwal dan shift, riwayat, kehadiran tim, pengajuan cuti/izin/sakit, profil, dasbor, serta laporan bulanan.
- Pengelolaan karyawan, lokasi, pengaturan, dan absensi manual oleh Admin.
- Ekspor laporan ke Excel dan PDF, notifikasi email, serta instalasi PWA.

Mode demo memvisualisasikan UI dengan data contoh lokal; fitur kamera, GPS, email, penyimpanan Drive, dan server produksi tidak dijalankan oleh demo publik.

## Teknologi

React, TypeScript, Vite, React Router, Vitest, Cloudflare Pages Functions, Google Apps Script, Google Sheets, Google Drive, dan MailApp.

## Menjalankan lokal

Prasyarat: Node.js 22+ dan npm.

```powershell
npm install
npm test
npm run build
npm run build:gas
npm run dev
```

Buka URL Vite dengan `?demo=1` untuk mengaktifkan simulasi lokal, misalnya `http://127.0.0.1:5173/?demo=1`. Gunakan salah satu akun pada tabel di atas. Mode demo tidak memerlukan `.dev.vars` dan tidak mengirim permintaan API.

Pemeriksaan opsional UI headless:

```powershell
npm run test:ui
```

## GitHub Pages

Workflow `.github/workflows/pages.yml` membangun dan menerbitkan versi demo secara otomatis saat perubahan masuk ke branch `main`. Build menggunakan base path `/absensi-klinik/` dan `VITE_DEMO_MODE=true`. Tidak ada secret produksi yang diperlukan oleh workflow.

Jika Pages belum aktif, buka **Settings → Pages**, pilih **GitHub Actions** sebagai build and deployment source, lalu jalankan ulang workflow. Demo tersedia di [ofy424.github.io/absensi-klinik](https://ofy424.github.io/absensi-klinik/).

## Instalasi produksi

Backend Google Apps Script dan Cloudflare Pages Functions merupakan instalasi terpisah dari demo GitHub Pages. Untuk membuat backend Anda sendiri, lihat [Panduan Deploy](docs/PANDUAN-DEPLOY.md). URL Apps Script dan `APP_SHARED_SECRET` harus disimpan sebagai konfigurasi privat di lingkungan deployment—jangan pernah memasukkannya ke source frontend, workflow publik, atau nilai `VITE_*`.

Contoh file environment hanya berisi placeholder. Jangan mengunggah `.env`, `.dev.vars`, `.clasp.json`, token, kunci, atau database produksi ke repository ini.

## Pengujian

```powershell
npm run typecheck
npm test
npm run build
```
