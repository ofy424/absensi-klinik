import { beforeEach, describe, expect, it } from 'vitest';
import { haversineMeters } from '../apps-script/src/core/attendance';
import {
  ADMIN_PIN,
  JAKARTA,
  addLocation,
  addSchedule,
  at,
  callApi,
  createEmployee,
  createTestEnv,
  expectError,
  insertAdmin,
  loginAs,
  ok,
  prepareAttendance,
  scanScreenToken,
  selfieBase64,
  type TestEnvironment,
} from './fakes';

let env: TestEnvironment;
let adminToken: string;
let employee: { id: string; token: string; pin: string; username: string };
let locationId: string;
let scheduleId: string;

const DEGREE_METERS = (Math.PI * 6_371_000) / 180;

beforeEach(() => {
  env = createTestEnv(at('2026-01-05', '06:30'));
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
  employee = createEmployee(env, adminToken, { username: 'siti', nama: 'Siti Rahma' });
  locationId = addLocation(env, adminToken).id;
  scheduleId = addSchedule(env, adminToken, employee.id, '2026-01-05', 'shift_pagi').id;
});

describe('Tahap 2 — absensi metode QR, selfie, GPS server, dan pencegahan ganda', () => {
  it('mode QR saja: pindai QR → verifikasi lokasi server → absen masuk dan pulang tanpa selfie', () => {
    env.clock.set(at('2026-01-05', '07:12'));
    const qr = scanScreenToken(env, adminToken, locationId);
    expect(qr.intervalDetik).toBe(30);
    expect(qr.token.split('.')[0]).toBe('S1');
    const prepared = ok<any>(prepareAttendance(env, employee.token, 'masuk', qr.token));
    expect(prepared.qrTipe).toBe('layar');
    expect(prepared.metode).toBe('qr');
    expect(prepared.jarakMeter).toBe(0);
    expect(prepared.radiusMeter).toBe(100);
    expect(prepared.jadwal).toMatchObject({ id: scheduleId, shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00' });

    const submitted = ok<any>(
      callApi(env, 'attendance.submit', { tantangan: prepared.tantangan }, employee.token),
    );
    expect(submitted.absensi).toMatchObject({
      hadir: true,
      terlambat: true,
      menitTerlambat: 12,
      pulangPada: 0,
      status: 'Terlambat',
    });
    expect(submitted.pesan).toContain('terlambat 12 menit');
    const row = env.store.list<any>('Absensi')[0];
    expect(row.masukPada).toBe(env.clock.now());
    expect(row.lokasiMasukId).toBe(locationId);
    expect(row.jarakMasuk).toBe(0);
    expect(row.fotoMasukId).toBe('');
    expect(row.fotoPulangId).toBe('');
    expect(row.sumber).toBe('qr');
    expect(env.drive.files.size).toBe(0);

    env.clock.set(at('2026-01-05', '07:15'));
    const duplicateQr = scanScreenToken(env, adminToken, locationId);
    expectError(prepareAttendance(env, employee.token, 'masuk', duplicateQr.token), 'SUDAH_ABSEN');

    env.clock.set(at('2026-01-05', '14:20'));
    const qrOut = scanScreenToken(env, adminToken, locationId);
    const preparedOut = ok<any>(prepareAttendance(env, employee.token, 'pulang', qrOut.token));
    const submittedOut = ok<any>(
      callApi(env, 'attendance.submit', { tantangan: preparedOut.tantangan }, employee.token),
    );
    expect(submittedOut.absensi).toMatchObject({
      hadir: true,
      pulangPada: env.clock.now(),
      lembur: true,
      menitLembur: 20,
      pulangAwal: false,
    });
    expect(env.drive.files.size).toBe(0);
    expect(ok<any>(callApi(env, 'attendance.home', {}, employee.token)).aksiUtama).toBeNull();

    env.clock.advance(60_000);
    const qrAgain = scanScreenToken(env, adminToken, locationId);
    expectError(prepareAttendance(env, employee.token, 'pulang', qrAgain.token), 'TIDAK_ADA_ABSEN_MASUK');
  });

  it('menghitung radius GPS di server: 99 meter lolos dan 101 meter ditolak', () => {
    env.clock.set(at('2026-01-05', '06:45'));
    const qr = scanScreenToken(env, adminToken, locationId);
    const offset99 = 99 / DEGREE_METERS;
    const offset101 = 101 / DEGREE_METERS;
    expect(haversineMeters(0, 0, offset99, 0)).toBeCloseTo(99, 5);
    expect(haversineMeters(0, 0, offset101, 0)).toBeCloseTo(101, 5);
    ok(prepareAttendance(env, employee.token, 'masuk', qr.token, offset99, 0));
    const rejected = expectError(
      prepareAttendance(env, employee.token, 'masuk', qr.token, offset101, 0),
      'DI_LUAR_RADIUS',
    );
    expect(rejected?.message).toMatch(/101 m.*batas 100 m/);
  });

  it('menolak QR layar yang kedaluwarsa, tetapi memberi toleransi singkat di pergantian periode', () => {
    env.clock.set(at('2026-01-05', '06:45'));
    const qr = scanScreenToken(env, adminToken, locationId);
    env.clock.set(at('2026-01-05', '06:45') + 31_000);
    ok(prepareAttendance(env, employee.token, 'masuk', qr.token));
    env.clock.set(at('2026-01-05', '06:45') + 35_000);
    expectError(prepareAttendance(env, employee.token, 'masuk', qr.token), 'QR_KEDALUWARSA');
    expectError(
      prepareAttendance(env, employee.token, 'masuk', 'bukan-token-qr'),
      'QR_TIDAK_DIKENAL',
    );
  });

  it('mendukung QR cetak tetap dan membatalkan versi lama setelah dibuat ulang', () => {
    env.clock.set(at('2026-01-05', '06:45'));
    const created = ok<any>(callApi(env, 'qr.print.create', { lokasiId: locationId, nama: 'Resepsionis' }, adminToken));
    expect(created.qr.payload.startsWith('P1.')).toBe(true);
    expectError(callApi(env, 'qr.print.create', { lokasiId: locationId }, adminToken), 'QR_CETAK_SUDAH_ADA');
    ok(prepareAttendance(env, employee.token, 'masuk', created.qr.payload));

    const regenerated = ok<any>(callApi(env, 'qr.print.regenerate', { id: created.qr.id }, adminToken));
    expect(regenerated.qr.versi).toBe(2);
    expectError(prepareAttendance(env, employee.token, 'masuk', created.qr.payload), 'QR_TIDAK_BERLAKU');
    ok(prepareAttendance(env, employee.token, 'masuk', regenerated.qr.payload));
  });

  it('mencegah kirim ganda pada mode QR', () => {
    env.clock.set(at('2026-01-05', '07:00'));
    const qr = scanScreenToken(env, adminToken, locationId);
    const prepared = ok<any>(prepareAttendance(env, employee.token, 'masuk', qr.token));
    ok(callApi(env, 'attendance.submit', { tantangan: prepared.tantangan }, employee.token));
    expectError(
      callApi(env, 'attendance.submit', { tantangan: prepared.tantangan }, employee.token),
      'SUDAH_ABSEN',
    );
    expect(env.store.list<any>('Absensi')).toHaveLength(1);
    expect(env.store.list<any>('Pengajuan')).toHaveLength(0);
  });

  it('mode selfie saja: tanpa QR, selfie wajib, lokasi diverifikasi, dan foto disimpan privat', () => {
    ok(callApi(env, 'settings.update', { metodeAbsensi: 'selfie' }, adminToken));
    env.clock.set(at('2026-01-05', '07:00'));
    const prepared = ok<any>(prepareAttendance(env, employee.token, 'masuk'));
    expect(prepared.metode).toBe('selfie');
    expect(prepared.qrTipe).toBe('');
    expect(prepared.lokasi.id).toBe(locationId);
    expectError(
      callApi(env, 'attendance.submit', { tantangan: prepared.tantangan, fotoBase64: 'aGVsbG8=' }, employee.token),
      'FOTO_TIDAK_VALID',
    );
    expectError(
      callApi(env, 'attendance.submit', { tantangan: `${prepared.tantangan}x`, fotoBase64: selfieBase64() }, employee.token),
      'TOKEN_TIDAK_VALID',
    );
    const masuk = ok<any>(
      callApi(env, 'attendance.submit', { tantangan: prepared.tantangan, fotoBase64: selfieBase64() }, employee.token),
    );
    expect(masuk.absensi.hadir).toBe(true);
    expect(env.drive.files.size).toBe(1);
    expect([...env.drive.files.values()][0]).toMatchObject({ folder: 'foto', mime: 'image/jpeg' });
    expect(env.store.list<any>('Absensi')[0]).toMatchObject({ sumber: 'selfie', lokasiMasukId: locationId });

    const home = ok<any>(callApi(env, 'attendance.home', {}, employee.token));
    expect(home.pengaturan.metodeAbsensi).toBe('selfie');
    expect(home.aksiUtama).toBe('pulang');

    env.clock.set(at('2026-01-05', '14:20'));
    const preparedOut = ok<any>(prepareAttendance(env, employee.token, 'pulang'));
    expect(preparedOut.metode).toBe('selfie');
    expect(preparedOut.lokasi.id).toBe(locationId);
    const pulang = ok<any>(
      callApi(env, 'attendance.submit', { tantangan: preparedOut.tantangan, fotoBase64: selfieBase64() }, employee.token),
    );
    expect(pulang.absensi).toMatchObject({ lembur: true, menitLembur: 20, pulangPada: env.clock.now() });
    expect(env.drive.files.size).toBe(2);
  });

  it('mode selfie menolak radius lebih dari 100 meter dan memakai lokasi aktif terdekat', () => {
    ok(callApi(env, 'settings.update', { metodeAbsensi: 'selfie' }, adminToken));
    env.clock.set(at('2026-01-05', '06:45'));
    const offset101 = 101 / DEGREE_METERS;
    const rejected = expectError(prepareAttendance(env, employee.token, 'masuk', undefined, offset101, 0), 'DI_LUAR_RADIUS');
    expect(rejected?.message).toMatch(/101 m.*batas 100 m/);
    ok(prepareAttendance(env, employee.token, 'masuk', undefined, 99 / DEGREE_METERS, 0));
  });

  it('hanya Admin yang dapat mengganti metode absensi di pengaturan', () => {
    const head = createEmployee(env, adminToken, { username: 'kepala', nama: 'Kepala Klinik', peran: ['kepala'] });
    expectError(callApi(env, 'settings.update', { metodeAbsensi: 'selfie' }, employee.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'settings.update', { metodeAbsensi: 'selfie' }, head.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'settings.update', { metodeAbsensi: 'wajah' }, adminToken), 'VALIDASI');
    ok(callApi(env, 'settings.update', { metodeAbsensi: 'selfie' }, adminToken));
    expect(ok<any>(callApi(env, 'auth.me', {}, employee.token)).settings.metodeAbsensi).toBe('selfie');
    const home = ok<any>(callApi(env, 'attendance.home', {}, employee.token));
    expect(home.pesanAksi).toMatch(/selfie/i);
    expect(home.pesanAksi).not.toMatch(/pindai QR/i);
  });

  it('mewajibkan absen pulang di lokasi yang sama dengan absen masuk', () => {
    const location2 = addLocation(env, adminToken, { nama: 'Klinik Cabang', radiusMeter: 100 }).id;
    env.clock.set(at('2026-01-05', '07:00'));
    const qrIn = scanScreenToken(env, adminToken, locationId);
    const prepared = ok<any>(prepareAttendance(env, employee.token, 'masuk', qrIn.token));
    ok(callApi(env, 'attendance.submit', { tantangan: prepared.tantangan }, employee.token));
    env.clock.set(at('2026-01-05', '14:00'));
    const qrOut = scanScreenToken(env, adminToken, location2);
    const mismatch = expectError(prepareAttendance(env, employee.token, 'pulang', qrOut.token), 'LOKASI_BERBEDA');
    expect(mismatch?.message).toContain('Klinik Uji');
  });

  it('memberi pesan jelas saat tidak ada jadwal atau sudah di luar jendela absen', () => {
    env.clock.set(at('2026-01-05', '06:45'));
    const qr = scanScreenToken(env, adminToken, locationId);
    const exempt = expectError(prepareAttendance(env, adminToken, 'masuk', qr.token), 'TIDAK_WAJIB_ABSEN');
    expect(exempt?.message).toMatch(/tidak diwajibkan/i);
    const noSchedule = createEmployee(env, adminToken, { username: 'tanpajadwal', nama: 'Tanpa Jadwal' });
    expectError(prepareAttendance(env, noSchedule.token, 'masuk', qr.token), 'TIDAK_ADA_JADWAL');
    env.clock.set(at('2026-01-05', '05:30'));
    const earlyQr = scanScreenToken(env, adminToken, locationId);
    const tooEarly = expectError(prepareAttendance(env, employee.token, 'masuk', earlyQr.token), 'TERLALU_AWAL');
    expect(tooEarly?.message).toContain('06:00');
    env.clock.set(at('2026-01-05', '14:00') + 1_000);
    const endedQr = scanScreenToken(env, adminToken, locationId);
    const ended = expectError(prepareAttendance(env, employee.token, 'masuk', endedQr.token), 'SHIFT_SELESAI');
    expect(ended?.message).toContain('koreksi');
  });

  it('beranda menampilkan aksi utama yang sesuai dan waktu memakai zona Jakarta', () => {
    env.clock.set(at('2026-01-05', '06:30'));
    let home = ok<any>(callApi(env, 'attendance.home', {}, employee.token));
    expect(home.aksiUtama).toBe('masuk');
    expect(home.bisaMasuk).toBe(true);
    expect(home.bisaPulang).toBe(false);
    expect(home.jadwal.shiftNama).toBe('Pagi');
    expect(home.zonaWaktu).toBe(JAKARTA);
    expect(home.sapaan).toBe('Selamat pagi');
  });
});
