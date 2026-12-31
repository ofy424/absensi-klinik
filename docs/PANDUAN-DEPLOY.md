# Panduan Deploy untuk Pemula

Panduan ini menjelaskan cara memasang **absensi-klinik** dengan akun Google dan Cloudflare milik Anda sendiri. Semua langkah dilakukan dari komputer Anda; jangan memasukkan kredensial produksi ke repository atau demo publik.

Perkiraan waktu pertama kali: 30–45 menit.

## 0. Yang perlu disiapkan

- [ ] Akun Google (pemilik data klinik). Disarankan akun Google Workspace agar kuota email lebih longgar, tetapi akun Gmail juga bisa.
- [ ] Akun Cloudflare gratis.
- [ ] Node.js 22 LTS atau versi lebih baru, serta npm.
- [ ] Chrome atau Edge terbaru di komputer dan browser HP untuk uji lapangan.
- [ ] Kode proyek ini di komputer Anda, berada di satu folder.

Cek di PowerShell:

```powershell
node --version
npm --version
```

Jika Node belum ada, pasang dari situs resmi Node.js (pilih LTS), tutup lalu buka kembali PowerShell.

## 1. Siapkan kode dan jalankan uji lokal

Dari folder proyek:

```powershell
npm install
npm test
npm run build
npm run build:gas
```

Artinya:

- `npm test` harus berakhir dengan semua tes lulus.
- `npm run build` membuat frontend di folder `dist`.
- `npm run build:gas` membuat bundel backend di `apps-script/dist/Code.gs` dan menyalin manifest. Ini pengganti build esbuild karena proyek memakai Vite untuk membundel Apps Script.

> Jalankan `npm run build:gas` lagi setiap kali kode backend diubah, sebelum `clasp push`.

## 2. Siapkan backend Google Apps Script

### 2.1 Buat proyek Apps Script

1. Buka [script.google.com](https://script.google.com), klik **New project** / **Proyek baru**.
2. Ganti nama proyek menjadi `absensi-klinik — API`.
3. Buka **Project Settings** (ikon roda gigi di kiri) lalu salin **Script ID**.

### 2.2 Hubungkan proyek lokal dengan clasp

`clasp` adalah alat resmi Google untuk mengunggah kode dari terminal.

```powershell
npm install -g @google/clasp
clasp login
```

Perintah `clasp login` membuka browser. Pilih akun Google yang akan menjadi pemilik data. Setujui permintaan izin yang muncul.

Masuk ke folder `apps-script`, salin contoh konfigurasi, lalu isi Script ID:

```powershell
Set-Location apps-script
Copy-Item .clasp.json.example .clasp.json
notepad .clasp.json
```

Contoh isi `.clasp.json`:

```json
{
  "scriptId": "SALIN_SCRIPT_ID_ANDA_DI_SINI",
  "rootDir": "dist"
}
```

Simpan, lalu kembali ke folder proyek:

```powershell
Set-Location ..
npm run build:gas
Set-Location apps-script
clasp push --force
Set-Location ..
```

`clasp push --force` mengganti isi proyek Apps Script dengan isi `apps-script/dist` (`Code.gs` dan `appsscript.json`).

### 2.3 Jalankan `setup()` sekali

1. Buka kembali editor Apps Script di browser.
2. Di panel **Editor**, pilih fungsi **`setup`** dari daftar fungsi, lalu klik **Run**.
3. Muncul layar izin. Klik **Review permissions** → pilih akun → **Advanced** → **Go to … (unsafe)** → izinkan. Ini normal untuk proyek yang Anda buat sendiri.
4. Tunggu hingga eksekusi selesai, lalu buka **Execution log**.

Log memuat objek JSON dengan kunci penting:

- `adminPengguna`: biasanya `admin`.
- `adminPinSementara`: PIN 6 digit sementara. Salin dan simpan sementara; Anda akan menggantinya saat login pertama.
- `appSecretBaru`: hanya muncul bila `APP_SHARED_SECRET` belum ada. Salin nilainya untuk Cloudflare nanti.
- `warnings`: peringatan, misalnya admin belum memiliki email.

`setup()` akan membuat:

1. Spreadsheet **Absensi Klinik — Database** dengan 13 sheet.
2. Folder Drive **Absensi Klinik — Data** berisi subfolder **Foto Absensi** dan **Surat Pengajuan**.
3. Pengaturan awal, shift **Pagi 07:00–14:00** dan **Sore 14:00–20:00** dengan toleransi 10 menit.
4. Akun `admin` dengan peran **Admin + Kepala klinik** dan PIN sementara acak.
5. Trigger `kirimPengingat` (tiap 15 menit), `bersihkanFileLama` (harian pukul 02.00), dan `pastikanJadwalOtomatis` (harian pukul 01.00 zona waktu proyek).

Fungsi ini aman dijalankan ulang: tidak menghapus data yang sudah ada, tidak membuat admin baru bila sudah ada pengguna, dan hanya menyinkronkan trigger milik aplikasi. Saat memperbarui dari versi sebelumnya, ikuti catatan migrasi dan jalankan `setup()` hanya bila perubahan backend memang memerlukannya.

> Opsional sebelum menjalankan `setup()`: tambahkan Script Property `INITIAL_ADMIN_EMAIL` berisi email admin. Caranya: **Project Settings → Script Properties → Add script property**. Bila tidak diisi, admin tetap dibuat tanpa email dan Anda dapat menambahkannya dari menu **Karyawan & cuti** setelah login.

### 2.4 Deploy sebagai Web App

1. Klik **Deploy → New deployment**.
2. Klik ikon roda gigi di sebelah **Select type**, pilih **Web app**.
3. Isi:
   - **Description:** `absensi-klinik v1`
   - **Execute as:** `Me` (akun pemilik)
   - **Who has access:** `Anyone` (disebut juga `Anyone with the link`).
4. Klik **Deploy**, lalu salin **Web app URL**. URL harus berakhiran `/exec`, bukan `/dev`.

Mengapa akses `Anyone`? Cloudflare Pages Functions perlu dapat menghubungi Web App tanpa login Google. Keamanan dijaga oleh `APP_SHARED_SECRET` di body setiap permintaan; permintaan tanpa kunci yang benar ditolak Apps Script sebelum menyentuh data. Jangan memberikan URL Web App tanpa kunci kepada publik.

Setelah deploy, buka URL `/exec` di browser. Anda semestinya melihat pesan JSON “Web App aktif. Permintaan dari aplikasi harus menggunakan metode POST.”

### 2.5 Catat kunci dan periksa Script Properties

Buka **Project Settings → Script Properties**. Pastikan ada:

| Properti | Fungsi |
|---|---|
| `SPREADSHEET_ID` | ID database Spreadsheet |
| `ROOT_FOLDER_ID`, `PHOTO_FOLDER_ID`, `LETTER_FOLDER_ID` | Folder Drive privat |
| `QR_SECRET` | Kunci tanda tangan QR layar, QR cetak, dan tantangan absensi |
| `PIN_PEPPER` | Pepper hash PIN |
| `APP_SHARED_SECRET` | Kunci bersama Cloudflare ↔ Apps Script |

Jika `appSecretBaru` muncul di log, itulah nilai `APP_SHARED_SECRET`. Jika tidak muncul, buka Script Properties dan salin nilai `APP_SHARED_SECRET` yang sudah ada. Jangan mengubah `PIN_PEPPER` setelah karyawan memiliki PIN: semua PIN lama menjadi tidak dapat diverifikasi. Jangan mengubah ID folder/sheet secara manual.

Periksa tab **Triggers** (ikon jam): harus ada dua trigger milik proyek, `kirimPengingat` dan `bersihkanFileLama`. Jangan membuat trigger manual tambahan.

## 3. Deploy frontend dan perantara ke Cloudflare Pages

Anda dapat memilih salah satu cara. Cara A cocok bila kode disimpan di GitHub; Cara B mengunggah langsung dari komputer.

### Cara A — GitHub + Cloudflare Pages (disarankan bila nyaman dengan Git)

1. Buat repositori GitHub baru dan unggah seluruh kode proyek (tanpa `node_modules`, `dist`, `.dev.vars`, `.clasp.json`, atau `apps-script/dist`).
2. Buka [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Pilih repositori.
4. Isi build:
   - **Framework preset:** `Vite` (atau None)
   - **Build command:** `npm run build:pages`
   - **Build output directory:** `dist`
   - **Root directory:** kosongkan atau `/`.
   Folder `functions/` di root akan otomatis dikenali sebagai Pages Functions.
5. Buka **Environment variables / Variables and Secrets**. Tambahkan untuk **Production** (dan **Preview** bila ingin pratinjau berfungsi):
   - `APPS_SCRIPT_URL` = URL Web App berakhiran `/exec` dari langkah 2.4.
   - `APP_SHARED_SECRET` = kunci yang sama dengan Script Property. Pilih tipe **Secret** bila tersedia.
6. Simpan. Bila variabel baru ditambahkan setelah deploy pertama, lakukan **Retry deployment** atau dorong commit baru agar nilainya terbaca.
7. Setelah status **Success**, buka alamat `https://nama-proyek.pages.dev`.

### Cara B — unggah langsung dengan Wrangler

```powershell
npx wrangler login
npm run build:pages
npx wrangler pages deploy dist --project-name absensi-klinik
```

Saat pertama kali, Wrangler dapat menawarkan membuat proyek Pages. Pilih nama unik (alamat menjadi `https://nama-unik.pages.dev`). Jalankan perintah dari **root proyek**, bukan dari dalam `dist`, agar folder `functions/` ikut terdeteksi dan dibundel.

Setelah deploy pertama:

1. Buka dashboard Cloudflare → proyek Pages → **Settings → Variables and Secrets** (nama menu dapat sedikit berbeda menurut tampilan).
2. Tambahkan `APPS_SCRIPT_URL` dan `APP_SHARED_SECRET` untuk lingkungan **Production**. Tandai kunci sebagai **Secret**.
3. Jalankan ulang:

```powershell
npm run build:pages
npx wrangler pages deploy dist --project-name absensi-klinik
```

Variabel lingkungan tidak disimpan di repositori dan tidak boleh memakai awalan `VITE_` karena kita tidak ingin nilainya masuk ke browser.

### 3.1 Uji local proxy (opsional)

Untuk menguji Cloudflare Function di komputer:

```powershell
Copy-Item .dev.vars.example .dev.vars
notepad .dev.vars
```

Isi `APPS_SCRIPT_URL` dan `APP_SHARED_SECRET` yang asli, simpan, lalu:

```powershell
npm run build:pages
npx wrangler pages dev dist --port 8788
```

Buka `http://127.0.0.1:8788`. File `.dev.vars` sudah masuk `.gitignore`; jangan pernah diunggah.

## 4. Pengaturan pertama di aplikasi

1. Buka alamat Cloudflare Pages Anda sendiri, misalnya `https://<nama-proyek>.pages.dev`.
2. Masuk sebagai `admin` dengan `adminPinSementara` dari log `setup()`. Anda akan langsung diminta membuat PIN baru 6 digit. PIN sementara tidak berlaku lagi setelah diganti.
3. Buka **Karyawan & cuti**. Klik **Edit** pada akun Admin, isi nama dan email admin yang benar, lalu simpan. Email ini dipakai untuk notifikasi pengajuan.
4. Tambahkan karyawan. Setiap karyawan menerima PIN sementara yang hanya tampil sekali. Catat dan serahkan langsung; karyawan wajib menggantinya saat login pertama.
5. Buka **Lokasi & QR → Tambah lokasi**. Isi nama dan alamat klinik. Cara termudah mengisi koordinat: buka halaman ini di HP di area klinik lalu klik **Ambil lokasi saat ini**, beri izin lokasi. Periksa kembali lintang/bujur, isi radius **100 meter**, simpan.
6. Di kartu lokasi, klik **Tampilkan QR layar** untuk membuka layar QR berotasi. Untuk QR cetak, klik **Buat QR cetak**, lalu **Cetak QR** atau **Unduh PNG** dan tempel di area klinik.
7. Buka **Karyawan & cuti** untuk menentukan **jenis shift** setiap karyawan (Pagi/Sore) dan **hari kerja**-nya. Default Pagi Senin–Minggu; default Sore Senin–Sabtu; Admin dapat mengubah centang hari kerja. Jadwal langsung dibuat otomatis untuk 62 hari ke depan dan disinkronkan ulang saat jenis shift/hari kerja diubah. Tambahkan tanggal merah nasional melalui **Atur jadwal → Hari libur klinik** agar tanggal tersebut dilewati. Buka **Shift kerja** untuk menambah/mengedit/menghapus shift; shift yang masih dipakai sebagai jenis shift karyawan tidak dapat dihapus sebelum dipindahkan.
8. Buka **Pengaturan**. Isi **URL publik aplikasi** dengan alamat Pages Anda agar tombol pada email mengarah ke tempat yang benar. Periksa zona waktu; default `Asia/Jakarta`. Anda dapat mengubah jam pengingat, masa sesi, kuota cuti, retensi file, dan lainnya di sini.
9. Masih di **Pengaturan → Metode absensi**, pilih salah satu: **QR saja** (karyawan memindai QR layar atau QR cetak, tanpa selfie) atau **Selfie saja** (karyawan mengambil selfie langsung, tanpa QR). Hanya Admin yang dapat mengubahnya. GPS dan radius lokasi tetap diverifikasi server pada kedua mode.
10. Setiap pengguna dapat membuka **Profil & keamanan** (ikon pengguna di sidebar, atau kartu pengguna di menu HP) untuk mengubah foto profil, nama, dan emailnya sendiri. Foto profil otomatis dipotong persegi, dikompres, dan disimpan privat di Drive. Username dan peran hanya dapat diubah Admin.
11. Admin memegang kendali penuh. Di menu **Absensi karyawan**, pilih bulan dan karyawan, lalu gunakan **Tambah absen**, **Edit**, atau **Hapus** pada hari kerja. Di menu **Karyawan & cuti**, tombol **Hapus** menghapus pengguna secara permanen beserta jadwal, absensi, pengajuan, saldo cuti, sesi, serta file terkait. Admin juga dapat membuka Dasbor, Laporan bulanan, dan Persetujuan.
12. Semua pengguna dapat membuka **Kehadiran tim** (sidebar, menu HP, atau pintasan beranda) untuk melihat status tim hari ini: sudah masuk, belum/tidak masuk, cuti/izin/sakit, atau tidak dijadwalkan. Halaman ini diperbarui otomatis setiap 60 detik dan dapat disegarkan manual.
13. **Jam kerja:** Admin/Kepala melihat total jam kerja seluruh karyawan hari ini di Dasbor dan total jam kerja bulanan di Laporan. Karyawan melihat jam kerja hari ini serta total bulan berjalan di beranda dan Riwayat. Ekspor Excel/PDF juga memuat jam kerja. Durasi dihitung dari jam masuk sampai pulang; absensi berjalan dihitung sampai sekarang, sedangkan absensi tanpa jam pulang tidak dihitung.
14. **Pengganti shift Sore:** saat karyawan Sore mengajukan cuti/izin/sakit, ia wajib memilih pengganti. Setelah disetujui, jadwal tanggal pengajuan dialihkan ke pengganti. Jika pengganti sebelumnya terjadwal **Pagi**, jadwalnya pada tanggal itu otomatis menjadi **Full Day (Pagi + Sore), 07:00–20:00**; jika tidak punya jadwal ia mendapat shift Sore. Karyawan Pagi tidak wajib memilih pengganti.
15. **PWA:** aplikasi bernama **absensi-klinik** dengan subjudul **Absen Studio - Absensi Karyawan Klinik Ibu dan Anak**. Klik **Install aplikasi** di halaman masuk, sidebar, atau menu HP. Di Android/desktop gunakan prompt install browser; di iPhone/iPad pilih Bagikan → Tambah ke Layar Utama. Aplikasi terbuka tanpa address bar (standalone/fullscreen).

Perangkat layar QR sebaiknya tetap menyala dan terhubung internet. Sesi Admin default 12 jam; setelah habis, masuk kembali untuk menampilkan QR.

## 5. Uji asap di produksi

Lakukan pengujian ini setelah deploy. Jangan memberitahukan PIN atau kunci rahasia di obrolan.

### Login dan keamanan

- [ ] Login Admin memakai PIN baru; salah PIN 5 kali mengunci akun sementara dan pesan masa tunggu muncul.
- [ ] Tambah satu karyawan uji. Login memakai PIN sementara memaksa halaman **Buat PIN baru**. Setelah diganti, login dengan PIN lama gagal.
- [ ] Karyawan biasa tidak melihat menu Admin; bila URL admin dibuka langsung, server menolak. Admin dapat membuka Dasbor, Laporan bulanan, Persetujuan, dan Pengaturan.
- [ ] Logout menghapus sesi; kembali ke halaman terlindungi akan dialihkan ke halaman masuk.
- [ ] Di ponsel, halaman masuk, beranda, dan menu bawah tampil rapi tanpa gulir horizontal.

### Absensi

- [ ] Sebagai Admin, buat jadwal untuk karyawan uji **hari ini**, aktifkan lokasi, dan pilih metode di **Pengaturan → Metode absensi**.
- [ ] **Mode QR saja:** di HP karyawan uji (HTTPS), buka beranda → tombol besar **Absen Masuk** → izinkan kamera & lokasi → pindai QR layar atau QR cetak → tunggu verifikasi dan pencatatan otomatis. Pastikan tidak ada permintaan selfie.
- [ ] **Mode Selfie saja:** ubah metode ke Selfie, muat ulang beranda karyawan, buka **Absen Masuk** → izinkan kamera & lokasi → ambil selfie → **Kirim absen**. Pastikan tidak ada permintaan QR dan foto tersimpan di Drive privat.
- [ ] Pastikan waktu tercatat sesuai waktu server/WIB dan status/terlambat/lembur tampil benar.
- [ ] Tekan absen masuk lagi: pesan “sudah absen masuk” muncul dan tidak ada baris kedua.
- [ ] Uji radius pada kedua mode: menjauh lebih dari radius lalu lakukan absen; server harus menolak dengan pesan jarak. Jangan mengandalkan pengaturan GPS tiruan.
- [ ] Pada mode QR: buat ulang QR cetak, lalu pindai QR lama: harus ditolak; QR baru harus berfungsi. Biarkan layar QR terbuka lebih dari 30 detik: gambar berganti otomatis dan hitung mundur berjalan.
- [ ] Hanya Admin yang dapat mengubah **Metode absensi**; akun Kepala klinik dan Karyawan tidak dapat mengubahnya.
- [ ] Sebagai Admin, buka **Shift kerja**, tambah satu shift baru, lalu hapus. Pastikan jadwal yang sudah ada tetap memakai snapshot jam lamanya.
- [ ] Pastikan akun Admin dan Kepala klinik tidak memiliki tombol Absen, tidak dapat dipanggil ke absensi, tidak muncul di daftar jadwal baru, dan tidak dihitung di Kehadiran tim/Dasbor/Laporan. Karyawan biasa tetap dapat absen.
- [ ] Periksa total jam kerja: buat absensi hadir dengan jam masuk/pulang, lalu cocokkan total jam kerja hari ini di Dasbor, total bulanan di Laporan, dan total di beranda/Riwayat karyawan. Saat masih terbuka, durasi berjalan dihitung sampai waktu sekarang.
- [ ] Buat karyawan uji dengan shift Pagi, lalu dengan shift Sore. Pastikan jadwal Pagi terisi Senin–Minggu, jadwal Sore terisi Senin–Sabtu, dan hari libur yang ditambahkan tidak dijadwalkan. Ubah centang hari kerja di menu Karyawan & cuti dan pastikan jadwal mendatang ikut berubah.
- [ ] Sebagai karyawan Sore, ajukan cuti/izin/sakit tanpa pengganti: harus ditolak. Pilih pengganti shift Pagi lalu setujui: jadwal pengganti pada tanggal tersebut harus menjadi **Full Day (Pagi + Sore), 07:00–20:00**, sedangkan riwayat karyawan Sore tetap tercatat cuti/izin/sakit dan jadwal paginya pada hari lain tidak berubah. Sebagai karyawan Pagi, pengajuan tanpa pengganti harus tetap bisa dikirim.
- [ ] Buka aplikasi di Chrome/Edge HTTPS atau layar utama iPhone. Pastikan tombol **Install aplikasi** membuka prompt/instruksi, manifest terbaca, dan setelah dipasang aplikasi terbuka layar penuh tanpa address bar.
- [ ] Sebagai Admin, buka **Absensi karyawan**: tambah absensi manual pada hari kerja yang belum ada absensinya, edit jam masuk/pulang, lalu hapus. Periksa perubahan pada rekap dan riwayat audit. Karyawan/Kepala tidak dapat memanggil menu ini.
- [ ] Sebagai karyawan, buka **Kehadiran tim**: daftar harus menampilkan siapa yang sudah masuk, belum masuk, cuti/izin/sakit, atau tidak dijadwalkan, tanpa memperlihatkan email karyawan.
- [ ] Hapus satu akun karyawan uji dari **Karyawan & cuti** dengan mengetik username-nya. Pastikan jadwal, absensi, saldo, pengajuan, dan file terkait ikut terhapus serta akun tidak dapat login lagi.

### Jadwal, pengajuan, laporan

- [ ] Tambahkan jadwal rentang satu minggu; pastikan hari libur yang sudah ditandai tidak dibuatkan jadwal.
- [ ] Sebagai karyawan, ajukan cuti 1 hari, izin dengan surat PDF/JPG, tukar shift dengan rekan, dan koreksi lupa absen.
- [ ] Tukar shift: rekan menerima notifikasi dan harus menyetujui lebih dahulu; setelah itu Kepala klinik menyetujui; jadwal kedua karyawan bertukar.
- [ ] Setelah cuti disetujui, jadwal berubah menjadi Cuti, absensi terkait tercatat, dan saldo cuti berkurang. Setelah ditolak, saldo tetap.
- [ ] Buka **Dasbor hari ini** dan **Laporan bulanan**; bandingkan dengan catatan absensi. Unduh Excel dan PDF, buka file, cocokkan angkanya.
- [ ] Karyawan biasa tidak dapat membuka `/api/reports.monthly` atau menu laporan.

### Email dan pembersihan

- [ ] Tambahkan email pada akun Kepala klinik. Buat pengajuan cuti; periksa kotak masuk pemilik peran Kepala klinik. Setujui; periksa email hasil di kotak masuk karyawan.
- [ ] Tunggu lebih dari 30 menit di sekitar jam masuk/pulang untuk melihat pengingat; atau buka Apps Script → **Triggers** → jalankan `kirimPengingat` secara manual untuk mempercepat pengujian. Pastikan satu jenis pengingat hanya terkirim sekali untuk shift yang sama (lihat sheet `EmailLog`).
- [ ] Periksa folder Drive **Foto Absensi** dan **Surat Pengajuan**: file ada dan tidak memiliki tautan berbagi publik.
- [ ] Opsional (jangan di produksi): buat salinan spreadsheet, isi sheet `EmailLog`/`Absensi` uji dengan file Drive bertanggal lama, lalu jalankan fungsi `bersihkanFileLama` dari editor. File lama hilang dari Drive, tetapi baris absensi tetap ada dan kolom penanda `*Dihapus` terisi.

Pengingat hanya dikirim ke alamat email yang terisi dan aktif. Trigger berjalan sesuai zona waktu proyek Apps Script (manifest `Asia/Jakarta`), sedangkan perhitungan absensi mengikuti Pengaturan aplikasi.

## 6. Merawat aplikasi

### Memperbarui kode

1. Unduh/ tarik pembaruan kode.
2. Jalankan `npm install`, `npm test`, `npm run build`, `npm run build:gas`.
3. `cd apps-script; clasp push --force; cd ..`.
4. Di Apps Script, buka **Deploy → Manage deployments → Edit (ikon pensil)** pada deployment Web App, pilih **New version**, lalu **Deploy**. Jangan membuat deployment baru setiap saat kecuali memang perlu; alamat `/exec` lama dapat berubah bila deployment baru dibuat.
5. Jalankan ulang `setup()` dari editor. Fungsi ini menambah sheet/kolom/properti yang belum ada tanpa menghapus data. Hapus `Sheet1` bawaan sudah ditangani otomatis.
6. Di Cloudflare, build ulang dan deploy ulang (otomatis via Git, atau `npm run build:pages` lalu `npx wrangler pages deploy dist --project-name ...`).

### Reset akses Admin

- Admin lain dapat membuka **Karyawan & cuti → Reset PIN** untuk akun mana pun selain dirinya.
- Bila tidak ada Admin yang dapat masuk, buka proyek Apps Script → pilih fungsi **`pulihkanAdmin`** → **Run**. Fungsi ini hanya ada di editor (tidak diekspos lewat `/api`), mengatur PIN sementara Admin aktif pertama, dan mencabut semua sesinya. Salin `pinSementara` dari log lalu login.
- Jangan menghapus baris admin dari sheet secara manual kecuali Anda benar-benar paham akibatnya.

### Mengganti kunci rahasia

1. Di Apps Script → Project Settings → Script Properties, ubah `APP_SHARED_SECRET`.
2. Di Cloudflare → Settings → Variables and Secrets, ubah `APP_SHARED_SECRET` ke nilai yang sama.
3. Deploy ulang/retry deployment Cloudflare agar nilai baru dipakai, lalu uji login.

Mengganti `APP_SHARED_SECRET` tidak mengeluarkan pengguna. Jangan mengganti `PIN_PEPPER` atau `QR_SECRET` tanpa rencana lanjutan: `PIN_PEPPER` membuat PIN lama tidak dapat diverifikasi; `QR_SECRET` membatalkan semua QR layar, QR cetak, dan tantangan yang sedang berjalan (QR cetak perlu dibuat ulang).

### Cadangan

Lakukan pencadangan berkala: buat salinan Spreadsheet database dan folder Drive, atau unduh salinan. Catat ID berkas. Jangan menyimpan kunci rahasia di dalam cadangan yang dibagikan.

### Performa dan cache

- Hasil bacaan di browser ditahan 20 detik dan cache dihapus setelah operasi tulis.
- Data sheet di Apps Script menggunakan `CacheService` selama 120 detik; penulisan dari aplikasi langsung meng-invalidasi sheet terkait. Cache dapat terhapus lebih awal, sehingga aplikasi selalu membaca ulang dari Spreadsheet saat cache miss.
- Perubahan yang dibuat langsung dari Spreadsheet dapat terlihat terlambat hingga sekitar 2 menit. Perubahan melalui aplikasi terlihat pada bacaan berikutnya.
- Pendekatan ini mengikuti [panduan performa Apps Script](https://developers.google.com/apps-script/guides/support/best-practices#use_the_cache_service) dan [batasan CacheService](https://developers.google.com/apps-script/reference/cache/cache).

## 7. Masalah umum

| Gejala | Penyebab dan perbaikan |
|---|---|
| “Server belum disiapkan” / “Server belum dikonfigurasi” | `setup()` belum selesai, atau environment variable Cloudflare belum diisi. Jalankan `setup()`, periksa kedua environment variable, deploy ulang. |
| Cloudflare mengembalikan “AKSES_DITOLAK” | `APP_SHARED_SECRET` di Cloudflare tidak sama dengan Script Property. Samakan, redeploy Cloudflare. Periksa juga spasi tersembunyi di URL. |
| URL `/exec` menampilkan halaman login Google | Deploy ulang sebagai Web App dengan **Execute as: Me** dan **Who has access: Anyone**, lalu pakai URL `/exec`. |
| Login gagal padahal PIN benar | Akun mungkin terkunci sementara. Tunggu masa kunci (default 15 menit) atau minta Admin lain reset PIN. Jangan mengubah `PIN_PEPPER`. |
| Kamera tidak terbuka | Situs harus HTTPS, izin kamera diberikan, tidak dipakai aplikasi lain. Di iPhone, periksa Settings → Safari → Camera. |
| GPS tidak ditemukan / jarak salah | Aktifkan lokasi presisi tinggi, izin lokasi untuk situs, berada di dekat titik lokasi. Periksa koordinat lokasi di menu Admin. Tidak bisa mengakali radius dari aplikasi. |
| QR dinyatakan kedaluwarsa | Pindai QR layar terbaru sebelum berganti; jangan memakai tangkapan layar lama. QR cetak hanya gagal bila dinonaktifkan/dibuat ulang atau lokasinya nonaktif. |
| QR layar berhenti berganti | Sesi Admin habis, layar terkunci, atau koneksi terputus. Login ulang di perangkat itu. |
| Email tidak sampai | Pastikan email karyawan/Kepala klinik terisi benar di menu Karyawan, periksa status di sheet `EmailLog` (`terkirim`/`gagal`), dan kuota MailApp. Periksa Spam. Gagal kirim dicoba ulang maksimal 3 kali oleh trigger pengingat. |
| Foto/surat hilang | File lebih dari 3 bulan memang dihapus oleh trigger harian. Baris absensi/pengajuan tetap tersimpan; kolom penanda `*Dihapus` terisi. Perpanjang retensi di Pengaturan bila perlu. |
| Tombol ekspor tidak menghasilkan file | Izinkan unduhan/pop-up untuk situs, coba Chrome/Edge terbaru. Laporan harus sudah tampil sebelum menekan Unduh. |
| Perubahan jam shift tidak mengubah jadwal lama | Disengaja. Snapshot jam disimpan per jadwal. Buat ulang jadwal mendatang dari menu Atur jadwal bila perlu. |

## 8. Batas keamanan dan operasional

- PIN 6 digit mudah diingat, tetapi secara alami memiliki ruang tebakan kecil. Lindungi dengan kunci akun, hash bersalt + pepper, dan jangan bagikan database. Untuk klinik dengan tuntutan lebih tinggi, pertimbangkan autentikasi organisasi.
- Aplikasi memeriksa radius GPS, jadwal, dan waktu server pada kedua mode; mode QR memeriksa QR resmi dan masa berlakunya, sedangkan mode Selfie mewajibkan foto dari kamera. Aplikasi tidak dapat mendeteksi pemalsuan GPS atau kamera virtual pada perangkat yang disusupi; itu batas semua absensi berbasis browser.
- `MailApp` mengirim dari akun Google pemilik proyek. Pastikan kebijakan privasi klinik mengizinkan isi email ringkas tentang jadwal dan pengajuan.
- File Drive bersifat privat dan hanya diambil melalui backend setelah pemeriksaan hak akses. Jangan mengubah setelan berbagi folder secara manual.
- Tampilan QR layar memerlukan Admin yang login dan perangkat tetap menyala.
- Ini adalah aplikasi untuk satu klinik dengan 1–10 karyawan, bukan multi-tenant. Satu deployment = satu database.
