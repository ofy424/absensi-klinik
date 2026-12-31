import { handleApiRequest, type ApiResponse } from './router';
import type { Deps } from './ports';
import { GoogleDrive, GoogleLock, GoogleMail, googleCrypto, systemClock } from './google/adapters';
import { GoogleStore } from './google/store';
import { setupGoogle } from './google/setup';
import { CoreBase } from './core/base';
import { runCleanup, runReminderTick } from './core/triggers';
import { fillAutoSchedules } from './core/auto-schedule';
import { hashPin, makeSalt, randomPin } from './security';
import type { Session, User } from './models';
import { ScriptCachedStore } from './cached-store';

function jsonResponse(payload: ApiResponse): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function serverNotReady(message = 'Server belum disiapkan. Jalankan setup() melalui editor Apps Script.'): ApiResponse {
  return { ok: false, error: { code: 'SERVER_BELUM_SIAP', message } };
}

function buildDependencies(): Deps {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  const appSecret = properties.getProperty('APP_SHARED_SECRET') || '';
  const qrSecret = properties.getProperty('QR_SECRET') || '';
  const pinPepper = properties.getProperty('PIN_PEPPER') || '';
  const photoFolderId = properties.getProperty('PHOTO_FOLDER_ID') || '';
  const letterFolderId = properties.getProperty('LETTER_FOLDER_ID') || '';
  if (!spreadsheetId || !appSecret || !qrSecret || !pinPepper || !photoFolderId || !letterFolderId) {
    throw new Error('Konfigurasi server belum lengkap. Jalankan setup() melalui editor Apps Script.');
  }
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  return {
    store: new ScriptCachedStore(new GoogleStore(spreadsheet), CacheService.getScriptCache()),
    drive: new GoogleDrive(properties),
    mail: new GoogleMail(),
    lock: new GoogleLock(),
    clock: systemClock,
    crypto: googleCrypto,
    pinRounds: 12_000,
    appSecret,
    qrSecret,
    pinPepper,
  };
}

function safeHandleDependencies(): Deps | null {
  try {
    return buildDependencies();
  } catch (error) {
    try {
      console.error('[absensi-klinik] Gagal menyiapkan dependensi:', error);
    } catch {
      // abaikan
    }
    return null;
  }
}

function doGet(): GoogleAppsScript.Content.TextOutput {
  return jsonResponse({
    ok: true,
    data: {
      layanan: 'absensi-klinik API',
      pesan: 'Web App aktif. Permintaan dari aplikasi harus menggunakan metode POST.',
    },
  });
}

function doPost(event: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  const deps = safeHandleDependencies();
  if (!deps) return jsonResponse(serverNotReady());
  let request: unknown;
  try {
    request = JSON.parse(event.postData && event.postData.contents ? event.postData.contents : '{}');
  } catch {
    return jsonResponse({ ok: false, error: { code: 'VALIDASI', message: 'Format permintaan tidak valid.' } });
  }
  if (typeof request !== 'object' || request === null || Array.isArray(request)) {
    return jsonResponse({ ok: false, error: { code: 'VALIDASI', message: 'Format permintaan tidak valid.' } });
  }
  return jsonResponse(handleApiRequest(deps, request as Record<string, unknown>));
}

function setup(): { ok: boolean; data?: ReturnType<typeof setupGoogle>; error?: string } {
  try {
    const result = setupGoogle();
    const output = { ok: true, data: result };
    Logger.log(JSON.stringify(output, null, 2));
    return output;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    Logger.log(JSON.stringify({ ok: false, error: message }, null, 2));
    return { ok: false, error: message };
  }
}

function kirimPengingat(): void {
  try {
    const deps = safeHandleDependencies();
    if (!deps) return;
    const result = deps.lock.run(() => runReminderTick(new CoreBase(deps)));
    Logger.log(`Pengingat selesai: ${JSON.stringify(result)}`);
  } catch (error) {
    Logger.log(`Pengingat gagal: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function bersihkanFileLama(): void {
  try {
    const deps = safeHandleDependencies();
    if (!deps) return;
    const result = deps.lock.run(() => runCleanup(new CoreBase(deps)));
    Logger.log(`Pembersihan selesai: ${JSON.stringify(result)}`);
  } catch (error) {
    Logger.log(`Pembersihan gagal: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function pastikanJadwalOtomatis(): void {
  try {
    const deps = safeHandleDependencies();
    if (!deps) return;
    const core = new CoreBase(deps);
    const result = deps.lock.run(() => fillAutoSchedules(core.d.store, core.now(), core.getSettings()));
    Logger.log(`Jadwal otomatis selesai: ${JSON.stringify(result)}`);
  } catch (error) {
    Logger.log(`Jadwal otomatis gagal: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Pemulihan darurat dari editor Apps Script (hanya dapat dijalankan pemilik proyek).
 * Tidak diekspos melalui router /api. Mengatur ulang PIN admin aktif menjadi PIN acak
 * sementara dan mencabut semua sesinya.
 */
function pulihkanAdmin(): Record<string, unknown> {
  const deps = buildDependencies();
  return deps.lock.run(() => {
    const users = deps.store.list<User>('Pengguna');
    const target =
      users.find((user) => user.username === 'admin' && user.aktif && user.peran.includes('admin')) ||
      users.find((user) => user.aktif && user.peran.includes('admin'));
    if (!target) throw new Error('Tidak ada Admin aktif yang dapat dipulihkan.');
    const now = deps.clock.now();
    const pin = randomPin(deps.crypto);
    const salt = makeSalt(deps.crypto);
    deps.store.update('Pengguna', target.id, {
      pinHash: hashPin(deps.crypto, pin, salt, deps.pinPepper, deps.pinRounds),
      pinSalt: salt,
      harusGantiPin: true,
      gagalLogin: 0,
      terkunciSampai: 0,
      diperbaruiPada: now,
    });
    for (const session of deps.store.list<Session>('Sesi')) {
      if (session.userId === target.id && !session.dicabutPada) {
        deps.store.update('Sesi', session.id, { dicabutPada: now });
      }
    }
    return { username: target.username, pinSementara: pin, pesan: 'PIN admin dipulihkan. Semua sesi admin dicabut.' };
  });
}

const globalScope = globalThis as unknown as Record<string, unknown>;
// Build script menambahkan deklarasi function tingkat atas yang memanggil namespace ini.
// Dengan begitu editor Apps Script mengenali setup(), doPost(), dan fungsi trigger.
globalScope.__ABSEN_MOMMY_API__ = {
  doGet,
  doPost,
  setup,
  kirimPengingat,
  bersihkanFileLama,
  pastikanJadwalOtomatis,
  pulihkanAdmin: () => {
    try {
      const result = pulihkanAdmin();
      Logger.log(JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      Logger.log(JSON.stringify({ ok: false, error: message }, null, 2));
      return { ok: false, error: message };
    }
  },
};
