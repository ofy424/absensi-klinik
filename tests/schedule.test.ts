import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_PIN,
  addSchedule,
  at,
  callApi,
  createEmployee,
  createTestEnv,
  expectError,
  insertAdmin,
  insertAttendanceDirect,
  loginAs,
  ok,
  type TestEnvironment,
} from './fakes';

let env: TestEnvironment;
let adminToken: string;
let employee: { id: string; token: string; pin: string; username: string };

beforeEach(() => {
  env = createTestEnv(at('2026-01-05', '06:00'));
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
  employee = createEmployee(env, adminToken, { username: 'siti', nama: 'Siti Rahma' });
});

describe('Tahap 3 — shift, jadwal, hari libur, dan snapshot', () => {
  it('menyimpan snapshot jam shift; perubahan master shift tidak mengubah jadwal lama', () => {
    const first = addSchedule(env, adminToken, employee.id, '2026-01-05', 'shift_pagi');
    expect(first).toMatchObject({ jamMasuk: '07:00', jamPulang: '14:00' });
    const updated = ok<any>(
      callApi(env, 'shifts.save', {
        id: 'shift_pagi',
        nama: 'Pagi',
        jamMasuk: '08:00',
        jamPulang: '15:00',
        toleransiTerlambat: 15,
        aktif: true,
      }, adminToken),
    );
    expect(updated.shift).toMatchObject({ jamMasuk: '08:00', jamPulang: '15:00', toleransiTerlambat: 15 });
    const mine = ok<any>(callApi(env, 'schedules.list', { bulan: '2026-01', scope: 'mine' }, employee.token));
    expect(mine.jadwal[0]).toMatchObject({ tanggal: '2026-01-05', jamMasuk: '07:00', jamPulang: '14:00', toleransiTerlambat: 10 });
    const second = addSchedule(env, adminToken, employee.id, '2026-01-06', 'shift_pagi');
    expect(second).toMatchObject({ jamMasuk: '08:00', jamPulang: '15:00' });
    expectError(
      callApi(env, 'shifts.save', { nama: 'Rusak', jamMasuk: '08:00', jamPulang: '08:00' }, adminToken),
      'VALIDASI',
    );
  });

  it('menolak jadwal ganda, hari libur, dan jadwal yang bertabrakan', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    expectError(callApi(env, 'schedules.save', { userId: employee.id, tanggal: '2026-01-05', shiftId: 'shift_sore' }, adminToken), 'JADWAL_SUDAH_ADA');
    ok(callApi(env, 'holidays.save', { tanggal: '2026-01-06', nama: 'Libur Uji' }, adminToken));
    expectError(callApi(env, 'schedules.save', { userId: employee.id, tanggal: '2026-01-06', shiftId: 'shift_pagi' }, adminToken), 'HARI_LIBUR');
    expectError(callApi(env, 'holidays.save', { tanggal: '2026-01-06', nama: 'Duplikat' }, adminToken), 'HARI_LIBUR_SUDAH_ADA');

    const night = ok<any>(callApi(env, 'shifts.save', {
      nama: 'Malam Panjang',
      jamMasuk: '22:00',
      jamPulang: '08:00',
      toleransiTerlambat: 10,
      aktif: true,
    }, adminToken)).shift;
    addSchedule(env, adminToken, employee.id, '2026-01-08', night.id);
    expectError(callApi(env, 'schedules.save', { userId: employee.id, tanggal: '2026-01-09', shiftId: 'shift_pagi' }, adminToken), 'JADWAL_BERTABRAKAN');
    const holidayList = ok<any>(callApi(env, 'holidays.list', { bulan: '2026-01' }, employee.token));
    expect(holidayList.hariLibur).toHaveLength(1);
    ok(callApi(env, 'holidays.delete', { id: holidayList.hariLibur[0].id }, adminToken));
    addSchedule(env, adminToken, employee.id, '2026-01-06');
  });

  it('menerapkan jadwal mingguan secara massal dan melewati hari libur, absensi, atau bentrok', () => {
    ok(callApi(env, 'holidays.save', { tanggal: '2026-01-07', nama: 'Libur Tengah Pekan' }, adminToken));
    const first = ok<any>(callApi(env, 'schedules.bulk', {
      userIds: [employee.id],
      shiftId: 'shift_pagi',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-11',
      hariDalamMinggu: [1, 2, 3, 4, 5],
    }, adminToken));
    expect(first.dibuat).toBe(4);
    expect(first.diperbarui).toBe(0);
    expect(first.dilewati).toHaveLength(1);
    expect(first.dilewati[0].alasan).toContain('Hari libur');
    const afterFirst = env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id);
    expect(afterFirst.map((row) => row.tanggal)).toEqual(['2026-01-05', '2026-01-06', '2026-01-08', '2026-01-09']);

    insertAttendanceDirect(env, afterFirst[0], { masukPada: at('2026-01-05', '07:05'), pulangPada: at('2026-01-05', '14:05') });
    const second = ok<any>(callApi(env, 'schedules.bulk', {
      userIds: [employee.id],
      shiftId: 'shift_sore',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-11',
      hariDalamMinggu: [1, 2, 3, 4, 5],
    }, adminToken));
    expect(second.dibuat).toBe(0);
    expect(second.diperbarui).toBe(3);
    expect(second.dilewati.length).toBe(2);
    expect(second.dilewati.map((item: any) => item.alasan).join(' ')).toMatch(/absensi|Hari libur/);

    const remaining = env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id);
    expect(remaining.find((row) => row.tanggal === '2026-01-05').shiftNama).toBe('Pagi');
    expect(remaining.find((row) => row.tanggal === '2026-01-06').shiftNama).toBe('Sore');
    expectError(callApi(env, 'schedules.delete', { id: afterFirst[0].id }, adminToken), 'JADWAL_TERKUNCI');

    const emptyDays = callApi(env, 'schedules.bulk', {
      userIds: [employee.id],
      shiftId: 'shift_pagi',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-11',
      hariDalamMinggu: [],
    }, adminToken);
    expectError(emptyDays, 'VALIDASI');
    expectError(callApi(env, 'schedules.bulk', {
      userIds: [employee.id],
      shiftId: 'shift_pagi',
      tanggalMulai: '2026-01-01',
      tanggalSelesai: '2026-04-01',
      hariDalamMinggu: [1],
    }, adminToken), 'VALIDASI');
  });

  it('membatasi pengelolaan jadwal hanya untuk Admin dan daftar semua hanya untuk Admin', () => {
    const head = createEmployee(env, adminToken, { username: 'kepala', nama: 'Kepala Klinik', peran: ['kepala'] });
    expectError(callApi(env, 'schedules.save', { userId: employee.id, tanggal: '2026-01-05', shiftId: 'shift_pagi' }, head.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'schedules.list', { bulan: '2026-01', scope: 'all' }, employee.token), 'AKSES_DITOLAK');
    ok(callApi(env, 'schedules.list', { bulan: '2026-01', scope: 'mine' }, employee.token));
    ok(callApi(env, 'shifts.list', {}, adminToken));
    expectError(callApi(env, 'shifts.list', {}, head.token), 'AKSES_DITOLAK');
  });

  it('menghapus jadwal yang belum punya absensi dan menyimpan ulang bila diperlukan', () => {
    const first = addSchedule(env, adminToken, employee.id, '2026-01-05');
    ok(callApi(env, 'schedules.delete', { id: first.id }, adminToken));
    expect(env.store.list<any>('Jadwal')).toHaveLength(0);
    const replacement = addSchedule(env, adminToken, employee.id, '2026-01-05', 'shift_sore');
    expect(replacement.jamMasuk).toBe('14:00');
  });
});
