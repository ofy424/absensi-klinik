import {
  DEFAULT_SETTINGS,
  SHEET_NAMES,
  type Settings,
  type Shift,
  type User,
} from '../models';
import { hashPin, makeSalt, randomPin } from '../security';
import { ensureSheetHeaders, GoogleStore } from './store';
import { googleCrypto } from './adapters';
import { fillAutoSchedules } from '../core/auto-schedule';
import { clearScriptStoreCache } from '../cached-store';

export interface SetupResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  folderId: string;
  photoFolderId: string;
  letterFolderId: string;
  adminPengguna: string;
  adminPinSementara?: string;
  appSecretBaru?: string;
  pengaturanAwal: Settings;
  warnings: string[];
}

const TRIGGER_HANDLERS = ['kirimPengingat', 'bersihkanFileLama', 'pastikanJadwalOtomatis'];

function resolveFolder(
  properties: GoogleAppsScript.Properties.Properties,
  key: string,
  parent: GoogleAppsScript.Drive.Folder,
  name: string,
): GoogleAppsScript.Drive.Folder {
  const existingId = properties.getProperty(key);
  if (existingId) {
    try {
      return DriveApp.getFolderById(existingId);
    } catch {
      // Folder pernah dihapus; buat ulang dan perbarui properti.
    }
  }
  const folder = parent.createFolder(name);
  properties.setProperty(key, folder.getId());
  return folder;
}

function ensureTriggers(): void {
  const triggers = ScriptApp.getProjectTriggers();
  for (const trigger of triggers) {
    if (TRIGGER_HANDLERS.includes(trigger.getHandlerFunction())) {
      ScriptApp.deleteTrigger(trigger);
    }
  }
  ScriptApp.newTrigger('kirimPengingat').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('bersihkanFileLama').timeBased().atHour(2).everyDays(1).create();
  ScriptApp.newTrigger('pastikanJadwalOtomatis').timeBased().atHour(1).everyDays(1).create();
}

export function setupGoogle(): SetupResult {
  const properties = PropertiesService.getScriptProperties();
  clearScriptStoreCache(CacheService.getScriptCache(), SHEET_NAMES);
  const warnings: string[] = [];

  let root: GoogleAppsScript.Drive.Folder;
  const rootId = properties.getProperty('ROOT_FOLDER_ID');
  if (rootId) {
    try {
      root = DriveApp.getFolderById(rootId);
    } catch {
      root = DriveApp.createFolder('Absensi Klinik — Data');
      properties.setProperty('ROOT_FOLDER_ID', root.getId());
      warnings.push('Folder data sebelumnya tidak ditemukan; folder baru dibuat.');
    }
  } else {
    root = DriveApp.createFolder('Absensi Klinik — Data');
    properties.setProperty('ROOT_FOLDER_ID', root.getId());
  }
  const photoFolder = resolveFolder(properties, 'PHOTO_FOLDER_ID', root, 'Foto Absensi');
  const letterFolder = resolveFolder(properties, 'LETTER_FOLDER_ID', root, 'Surat Pengajuan');

  let spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet;
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  if (spreadsheetId) {
    try {
      spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    } catch {
      throw new Error(
        `Spreadsheet dengan ID ${spreadsheetId} tidak dapat dibuka. Periksa izin dan Script Property SPREADSHEET_ID.`,
      );
    }
  } else {
    spreadsheet = SpreadsheetApp.create('Absensi Klinik — Database');
    properties.setProperty('SPREADSHEET_ID', spreadsheet.getId());
    DriveApp.getFileById(spreadsheet.getId()).moveTo(root);
  }

  for (const name of SHEET_NAMES) ensureSheetHeaders(spreadsheet, name);
  const defaultSheet = spreadsheet.getSheetByName('Sheet1');
  if (defaultSheet && spreadsheet.getSheets().length > 1) {
    const lastRow = defaultSheet.getLastRow();
    const lastColumn = defaultSheet.getLastColumn();
    if (
      lastRow === 0 ||
      (lastRow === 1 &&
        lastColumn === 1 &&
        (defaultSheet.getRange('A1').getValue() === '' || defaultSheet.getRange('A1').getValue() === null))
    ) {
      spreadsheet.deleteSheet(defaultSheet);
    }
  }

  let pinPepper = properties.getProperty('PIN_PEPPER');
  if (!pinPepper) {
    pinPepper = googleCrypto.randomHex(32);
    properties.setProperty('PIN_PEPPER', pinPepper);
  }
  let qrSecret = properties.getProperty('QR_SECRET');
  if (!qrSecret) {
    qrSecret = googleCrypto.randomHex(32);
    properties.setProperty('QR_SECRET', qrSecret);
  }
  let appSecret = properties.getProperty('APP_SHARED_SECRET');
  let appSecretBaru: string | undefined;
  if (!appSecret) {
    appSecret = googleCrypto.randomHex(32);
    properties.setProperty('APP_SHARED_SECRET', appSecret);
    appSecretBaru = appSecret;
    warnings.push(
      'APP_SHARED_SECRET baru dibuat. Salin nilainya (lihat kolom appSecretBaru pada log) ke environment variable Cloudflare Pages dengan nama yang sama.',
    );
  }

  const store = new GoogleStore(spreadsheet);
  const settingRows = store.list<{ id: string; nilai: unknown }>('Pengaturan');
  const settingKeys = new Set(settingRows.map((row) => row.id));
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!settingKeys.has(key)) {
      store.insert('Pengaturan', { id: key, nilai: DEFAULT_SETTINGS[key as keyof Settings] });
    }
  }

  let shifts = store.list<Shift>('Shift');
  if (shifts.length === 0) {
    const now = Date.now();
    const defaults: Omit<Shift, 'dibuatPada' | 'diperbaruiPada'>[] = [
      {
        id: 'shift_pagi',
        nama: 'Pagi',
        jamMasuk: '07:00',
        jamPulang: '14:00',
        toleransiTerlambat: 10,
        aktif: true,
      },
      {
        id: 'shift_sore',
        nama: 'Sore',
        jamMasuk: '14:00',
        jamPulang: '20:00',
        toleransiTerlambat: 10,
        aktif: true,
      },
    ];
    for (const shift of defaults) store.insert('Shift', { ...shift, dibuatPada: now, diperbaruiPada: now });
    shifts = store.list<Shift>('Shift');
  }

  let users = store.list<User>('Pengguna');
  let adminUsername = 'admin';
  let adminPinSementara: string | undefined;
  if (users.length === 0) {
    const fromProperty = (properties.getProperty('INITIAL_ADMIN_EMAIL') || '').trim().toLowerCase();
    const email =
      fromProperty && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromProperty) ? fromProperty : '';
    if (fromProperty && !email) {
      warnings.push('INITIAL_ADMIN_EMAIL tidak valid; admin awal dibuat tanpa email. Lengkapi melalui menu Karyawan.');
    }
    if (!email) {
      warnings.push(
        'Email admin awal belum diisi. Tambahkan melalui menu Karyawan agar notifikasi pengajuan dapat diterima.',
      );
    }
    const pin = randomPin(googleCrypto);
    const salt = makeSalt(googleCrypto);
    const hash = hashPin(googleCrypto, pin, salt, pinPepper, 12_000);
    const now = Date.now();
    const admin: User = {
      id: 'usr_admin',
      username: 'admin',
      nama: 'Admin Klinik',
      email,
      peran: ['admin', 'kepala'],
      aktif: true,
      pinHash: hash,
      pinSalt: salt,
      fotoProfilId: '',
      fotoProfilDihapus: 0,
      shiftId: 'shift_pagi',
      hariKerja: [1, 2, 3, 4, 5, 6, 0],
      tanggalDikecualikan: [],
      harusGantiPin: true,
      gagalLogin: 0,
      terkunciSampai: 0,
      dibuatPada: now,
      diperbaruiPada: now,
    };
    store.insert('Pengguna', admin as unknown as Record<string, unknown>);
    users = store.list<User>('Pengguna');
    adminUsername = admin.username;
    adminPinSementara = pin;
  } else {
    const admins = users.filter((user) => user.aktif && user.peran.includes('admin'));
    if (admins.length === 0) {
      warnings.push('Tidak ada Admin aktif. Tambahkan peran Admin melalui Spreadsheet atau akun admin lain.');
    }
    adminUsername = users.find((user) => user.peran.includes('admin'))?.username || 'admin';
  }

  const storedTimezone = settingRows.find((row) => row.id === 'zonaWaktu')?.nilai;
  const scheduleSettings: Settings = {
    ...DEFAULT_SETTINGS,
    zonaWaktu:
      storedTimezone === 'Asia/Makassar' || storedTimezone === 'Asia/Jayapura'
        ? storedTimezone
        : 'Asia/Jakarta',
  };
  fillAutoSchedules(store, Date.now(), scheduleSettings);
  ensureTriggers();
  return {
    spreadsheetId: spreadsheet.getId(),
    spreadsheetUrl: spreadsheet.getUrl(),
    folderId: root.getId(),
    photoFolderId: photoFolder.getId(),
    letterFolderId: letterFolder.getId(),
    adminPengguna: adminUsername,
    adminPinSementara,
    appSecretBaru,
    pengaturanAwal: { ...DEFAULT_SETTINGS },
    warnings,
  };
}
