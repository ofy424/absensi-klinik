import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { preview } from 'vite';

const outDir = resolve('ui-smoke');
mkdirSync(outDir, { recursive: true });
const base = process.env.UI_BASE_URL || '';
const cdpUrl = process.env.CDP_URL || '';
let server = null;
let browser = null;

function nowEpoch() {
  return Date.UTC(2026, 11, 25, 0, 15);
}

const publicSettings = {
  namaKlinik: 'Klinik Ibu dan Anak',
  urlPublik: 'https://absensi-klinik.test',
  zonaWaktu: 'Asia/Jayapura',
  metodeAbsensi: 'qr',
  qrRotasiDetik: 30,
};

const mockUser = {
  id: 'usr_admin',
  username: 'admin',
  nama: 'Siti Rahma',
  email: 'siti@klinik.demo',
  peran: ['admin', 'kepala'],
  aktif: true,
  harusGantiPin: false,
  fotoProfilId: '',
  fotoProfilDihapus: 0,
  shiftId: 'shift_pagi',
  hariKerja: [1, 2, 3, 4, 5, 6, 0],
  tanggalDikecualikan: [],
  terkunciSementara: false,
  terkunciSampai: 0,
  dibuatPada: 0,
  diperbaruiPada: 0,
};

function homeData() {
  return {
    sekarang: nowEpoch(),
    tanggal: '2026-12-25',
    tanggalLengkap: 'Jumat, 25 Desember 2026',
    namaHari: 'Jumat',
    zonaWaktu: 'Asia/Jayapura',
    sapaan: 'Selamat pagi',
    hariLibur: null,
    jadwal: {
      id: 'jdw_ui',
      tanggal: '2026-12-25',
      shiftId: 'shift_pagi',
      shiftNama: 'Pagi',
      jamMasuk: '07:00',
      jamPulang: '14:00',
      status: 'kerja',
      rencanaMulai: nowEpoch() - 15 * 60_000,
      rencanaSelesai: nowEpoch() + 6 * 3_600_000,
    },
    absensi: {
      tanggal: '2026-12-25',
      namaHari: 'Jumat',
      hariLibur: '',
      jadwalId: 'jdw_ui',
      shiftNama: 'Pagi',
      rencanaMasuk: '07:00',
      rencanaPulang: '14:00',
      rencanaMulai: nowEpoch() - 15 * 60_000,
      rencanaSelesai: nowEpoch() + 6 * 3_600_000,
      masukPada: 0,
      pulangPada: 0,
      status: 'Belum Masuk',
      rincian: [],
      hariKerja: true,
      terjadwal: true,
      hadir: false,
      terlambat: false,
      menitTerlambat: 0,
      pulangAwal: false,
      menitPulangAwal: 0,
      lembur: false,
      menitLembur: 0,
      alpa: false,
      cuti: false,
      izin: false,
      sakit: false,
      tanpaPulang: false,
      belumPulang: false,
      fotoMasukDihapus: 0,
      fotoPulangDihapus: 0,
    },
    aksiUtama: null,
    bisaMasuk: false,
    bisaPulang: false,
    perluKoreksi: false,
    pesanAksi: 'Admin dan Kepala klinik (pemilik/pengelola klinik) tidak diwajibkan melakukan absensi.',
    wajibAbsen: false,
    jamKerja: { hariIniMenit: 0, bulanIniMenit: 0, bulan: '2026-12', labelBulan: 'Desember 2026' },
    pengaturan: publicSettings,
  };
}

function mockDay(tanggal, overrides = {}) {
  return {
    ...homeData().absensi,
    tanggal,
    namaHari: tanggal === '2026-12-25' ? 'Jumat' : 'Kamis',
    jadwalId: `jdw_${tanggal}`,
    ...overrides,
  };
}

function teamToday() {
  const day = homeData().absensi;
  return {
    tanggal: '2026-12-25',
    tanggalLengkap: 'Jumat, 25 Desember 2026',
    namaHari: 'Jumat',
    hariLibur: '',
    zonaWaktu: 'Asia/Jayapura',
    waktuServer: nowEpoch(),
    ringkasan: {
      totalKaryawanAktif: 3,
      dijadwalkan: 2,
      hadir: 1,
      terlambat: 1,
      belumMasuk: 1,
      cuti: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      selesai: 0,
      belumPulang: 1,
      tanpaPulang: 0,
      lemburMenit: 0,
      totalMenitKerja: 90,
    },
    karyawan: [
      {
        pengguna: { id: 'usr_siti', nama: 'Siti Rahma', username: 'siti', fotoProfilId: '' },
        jadwal: { id: 'jdw_ui', tanggal: '2026-12-25', shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00', status: 'kerja', lanjutan: false },
        absensi: { ...day, status: 'Terlambat', hadir: true, terlambat: true, menitTerlambat: 12, masukPada: nowEpoch() - 20 * 60_000, durasiMenit: 90 },
      },
      {
        pengguna: { id: 'usr_budi', nama: 'Budi Santoso', username: 'budi', fotoProfilId: '' },
        jadwal: { id: 'jdw_budi', tanggal: '2026-12-25', shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00', status: 'kerja', lanjutan: false },
        absensi: { ...day, jadwalId: 'jdw_budi', status: 'Belum Masuk' },
      },
      {
        pengguna: { id: 'usr_andi', nama: 'Andi Pratama', username: 'andi', fotoProfilId: '' },
        jadwal: null,
        absensi: { ...day, jadwalId: '', shiftNama: '', hariKerja: false, terjadwal: false, status: 'Libur' },
      },
    ],
  };
}

function adminAttendanceList() {
  return {
    bulan: '2026-12',
    labelBulan: 'Desember 2026',
    zonaWaktu: 'Asia/Jayapura',
    hariIni: '2026-12-25',
    pengguna: [
      { id: 'usr_siti', nama: 'Siti Rahma', username: 'siti', aktif: true },
      { id: 'usr_budi', nama: 'Budi Santoso', username: 'budi', aktif: true },
    ],
    userId: 'usr_siti',
    hari: [
      { ...mockDay('2026-12-24'), status: 'Hadir', hadir: true, masukPada: nowEpoch() - 24 * 3_600_000, pulangPada: nowEpoch() - 15 * 3_600_000, absensiId: 'abs_ui_1', absensiSumber: 'qr', absensiStatus: 'hadir', absensiCatatan: '' },
      { ...mockDay('2026-12-25'), status: 'Belum Masuk', absensiId: '', absensiSumber: '', absensiStatus: '', absensiCatatan: '' },
      { ...mockDay('2026-12-26'), status: 'Libur', hariKerja: false, terjadwal: false, jadwalId: '', shiftNama: '', absensiId: '', absensiSumber: '', absensiStatus: '', absensiCatatan: '' },
    ],
  };
}

let loggedIn = false;
const pageErrors = [];
const consoleErrors = [];
const apiCalls = [];

async function main() {
  if (!base) {
    server = await preview({
      preview: { host: '127.0.0.1', port: 4173, strictPort: true },
      logLevel: 'silent',
    });
  }
  const baseUrl = (base || server.resolvedUrls.local[0]).replace(/\/$/, '');

  if (cdpUrl) {
    browser = await chromium.connectOverCDP(cdpUrl);
  } else {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  const context = browser.contexts()[0] || (await browser.newContext({ locale: 'id-ID' }));
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  await page.route('**/api', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'POST' || url.pathname !== '/api') {
      await route.fallback();
      return;
    }
    let body = {};
    try {
      body = JSON.parse(request.postData() || '{}');
    } catch {
      body = {};
    }
    const action = String(body.action || '');
    const payload = body.payload || {};
    apiCalls.push(action);
    let data;
    let error;
    if (action === 'auth.me') {
      if (loggedIn) {
        data = {
          user: mockUser,
          settings: publicSettings,
          serverNow: nowEpoch(),
          sesiBerakhirPada: nowEpoch() + 12 * 3_600_000,
          izin: { admin: true, kepala: true },
        };
      } else {
        error = { code: 'SESI_BERAKHIR', message: 'Silakan masuk terlebih dahulu.' };
      }
    } else if (action === 'auth.login') {
      if (payload.username === 'admin.demo' && payload.pin === '123456') {
        loggedIn = true;
        data = {
          user: mockUser,
          settings: publicSettings,
          serverNow: nowEpoch(),
          sesiBerakhirPada: nowEpoch() + 12 * 3_600_000,
          izin: { admin: true, kepala: true },
        };
      } else {
        error = { code: 'LOGIN_GAGAL', message: 'Username atau PIN salah.' };
      }
    } else if (action === 'auth.logout') {
      loggedIn = false;
      data = { pesan: 'Anda telah keluar.' };
    } else if (action === 'attendance.home') {
      data = homeData();
    } else if (action === 'attendance.team.today') {
      data = teamToday();
    } else if (action === 'attendance.admin.list') {
      data = adminAttendanceList();
    } else {
      error = { code: 'AKSI_TIDAK_DIKENAL', message: `Aksi ${action} belum dimock.` };
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(error ? { ok: false, error } : { ok: true, data }),
    });
  });

  const overflow = {};
  async function capture(name, width, height, fullPage = true) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(350);
    await page.screenshot({ path: resolve(outDir, `${name}.png`), fullPage });
    overflow[name] = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${baseUrl}/masuk?demo=1`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Masuk ke akun Anda' }).waitFor();
  await capture('01-login-desktop', 1440, 1000);
  await capture('02-login-mobile', 390, 844);

  await page.getByLabel('Username').fill('admin.demo');
  await page.getByLabel('PIN', { exact: true }).fill('12345');
  await page.getByRole('button', { name: 'Masuk ke aplikasi' }).click();
  await page.getByText('PIN harus terdiri dari 6 angka.').waitFor();
  await page.getByLabel('PIN', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Masuk ke aplikasi' }).click();
  await page.getByRole('heading', { name: /Selamat pagi, Admin/ }).waitFor({ timeout: 10_000 });
  await page.locator('.bottom-attend-button').waitFor();
  await capture('03-home-desktop', 1440, 1100);
  await capture('04-home-mobile', 390, 844);

  await page.goto(`${baseUrl}/kehadiran`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Kehadiran hari ini' }).waitFor();
  await capture('06-kehadiran-desktop', 1440, 1100);
  await capture('07-kehadiran-mobile', 390, 900);
  await page.goto(`${baseUrl}/admin/absensi`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Kelola absensi karyawan' }).waitFor();
  await capture('08-admin-absensi-desktop', 1440, 1100);
  await capture('09-admin-absensi-mobile', 390, 900);
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: /Selamat pagi, Admin/ }).waitFor();

  // Tutup sesi lewat menu mobile untuk memastikan drawer dan logout dapat dipakai.
  await page.getByRole('button', { name: 'Buka menu navigasi' }).click();
  await page.getByRole('dialog', { name: 'Menu navigasi' }).waitFor();
  await capture('05-drawer-mobile', 390, 844, false);
  await page.getByRole('dialog', { name: 'Menu navigasi' }).getByRole('button', { name: 'Keluar' }).click();
  await page.getByRole('heading', { name: 'Masuk ke akun Anda' }).waitFor();

  const pwa = await page.evaluate(async () => {
    const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
    const manifest = href ? await fetch(href).then((response) => response.json()).catch(() => null) : null;
    const registrations = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistrations() : [];
    return {
      manifestName: manifest?.name || null,
      display: manifest?.display || null,
      icons: manifest?.icons?.length || 0,
      serviceWorkerRegistered: registrations.length > 0,
    };
  });

  const result = {
    ok: pageErrors.length === 0 && consoleErrors.length === 0 && !Object.values(overflow).some((item) => item.overflow),
    pageErrors,
    consoleErrors,
    overflow,
    pwa,
    apiCalls,
    screenshots: [
      '01-login-desktop.png',
      '02-login-mobile.png',
      '03-home-desktop.png',
      '04-home-mobile.png',
      '05-drawer-mobile.png',
      '06-kehadiran-desktop.png',
      '07-kehadiran-mobile.png',
      '08-admin-absensi-desktop.png',
      '09-admin-absensi-mobile.png',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
}
