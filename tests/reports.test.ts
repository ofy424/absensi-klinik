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

describe('Tahap 5 — dasbor hari ini dan rekap bulanan', () => {
  it('dasbor hari ini mengikuti status absensi secara langsung', () => {
    const schedule = addSchedule(env, adminToken, employee.id, '2026-01-05');
    env.clock.set(at('2026-01-05', '07:15'));
    let dashboard = ok<any>(callApi(env, 'dashboard.today', {}, adminToken));
    expect(dashboard.summary ?? dashboard.ringkasan).toMatchObject({
      totalKaryawanAktif: 1,
      dijadwalkan: 1,
      hadir: 0,
      belumMasuk: 1,
      alpa: 0,
    });
    let row = dashboard.karyawan.find((item: any) => item.pengguna.id === employee.id);
    expect(row.absensi.status).toBe('Belum Masuk');
    expect(row.jadwal.shiftNama).toBe('Pagi');

    insertAttendanceDirect(env, { ...schedule, userId: employee.id, tanggal: '2026-01-05' }, {
      masukPada: at('2026-01-05', '07:12'),
    });
    env.clock.set(at('2026-01-05', '07:20'));
    dashboard = ok<any>(callApi(env, 'dashboard.today', {}, adminToken));
    expect(dashboard.ringkasan).toMatchObject({ dijadwalkan: 1, hadir: 1, terlambat: 1, belumMasuk: 0, selesai: 0 });
    row = dashboard.karyawan.find((item: any) => item.pengguna.id === employee.id);
    expect(row.absensi).toMatchObject({ hadir: true, terlambat: true, menitTerlambat: 12, status: 'Terlambat' });
  });

  it('rekap bulanan per karyawan menghitung hadir, terlambat, lembur, alpa, dan cuti', () => {
    const s1 = addSchedule(env, adminToken, employee.id, '2026-01-05');
    addSchedule(env, adminToken, employee.id, '2026-01-06');
    addSchedule(env, adminToken, employee.id, '2026-01-07');
    insertAttendanceDirect(env, { ...s1, userId: employee.id, tanggal: '2026-01-05' }, {
      masukPada: at('2026-01-05', '07:05'),
      pulangPada: at('2026-01-05', '14:25'),
    });
    const cuti = ok<any>(callApi(env, 'requests.create', {
      jenis: 'cuti',
      tanggalMulai: '2026-01-07',
      tanggalSelesai: '2026-01-07',
      alasan: 'Keperluan keluarga',
    }, employee.token));
    ok(callApi(env, 'requests.decide', { id: cuti.id, aksi: 'setujui' }, adminToken));
    env.clock.set(at('2026-01-08', '15:00'));
    adminToken = loginAs(env, 'admin', ADMIN_PIN);
    employee.token = loginAs(env, 'siti', '246810');

    const report = ok<any>(callApi(env, 'reports.monthly', { bulan: '2026-01', userId: 'semua' }, adminToken));
    expect(report).toMatchObject({ bulan: '2026-01', labelBulan: 'Januari 2026', perTanggal: '2026-01-08' });
    const empReport = report.karyawan.find((item: any) => item.id === employee.id);
    expect(empReport.ringkasan).toMatchObject({
      hariKerja: 2,
      hariTerjadwal: 3,
      hadir: 1,
      terlambat: 0,
      menitTerlambat: 0,
      lembur: 1,
      menitLembur: 25,
      pulangAwal: 0,
      alpa: 1,
      cuti: 1,
      tingkatKehadiran: 50,
    });
    const day5 = empReport.hari.find((day: any) => day.tanggal === '2026-01-05');
    expect(day5).toMatchObject({ hadir: true, lembur: true, menitLembur: 25, status: 'Hadir' });
    const day6 = empReport.hari.find((day: any) => day.tanggal === '2026-01-06');
    expect(day6).toMatchObject({ status: 'Alpa', alpa: true });
    const day7 = empReport.hari.find((day: any) => day.tanggal === '2026-01-07');
    expect(day7).toMatchObject({ status: 'Cuti', cuti: true });

    const single = ok<any>(callApi(env, 'reports.monthly', { bulan: '2026-01', userId: employee.id }, adminToken));
    expect(single.karyawan).toHaveLength(1);
    expect(single.karyawan[0].id).toBe(employee.id);
    const future = ok<any>(callApi(env, 'reports.monthly', { bulan: '2026-02', userId: employee.id }, adminToken));
    expect(future.karyawan[0].ringkasan.hariKerja).toBe(0);
    expect(future.karyawan[0].ringkasan.tingkatKehadiran).toBe(0);
  });

  it('laporan hanya untuk Kepala klinik dan opsi laporan tersedia untuknya', () => {
    expectError(callApi(env, 'reports.monthly', { bulan: '2026-01', userId: 'semua' }, employee.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'reports.options', {}, employee.token), 'AKSES_DITOLAK');
    const options = ok<any>(callApi(env, 'reports.options', {}, adminToken));
    expect(options.karyawan.map((item: any) => item.username)).toContain('siti');
    expect(options.bulanSekarang).toBe('2026-01');
    expectError(callApi(env, 'reports.monthly', { bulan: '2026-13' }, adminToken), 'VALIDASI');
  });

  it('hari libur tidak dihitung alpa di laporan bulanan', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    ok(callApi(env, 'holidays.save', { tanggal: '2026-01-05', nama: 'Libur Uji' }, adminToken));
    env.clock.set(at('2026-01-06', '09:00'));
    adminToken = loginAs(env, 'admin', ADMIN_PIN);
    const report = ok<any>(callApi(env, 'reports.monthly', { bulan: '2026-01', userId: employee.id }, adminToken));
    expect(report.karyawan[0].ringkasan).toMatchObject({ alpa: 0, hariKerja: 0 });
    const day = report.karyawan[0].hari.find((item: any) => item.tanggal === '2026-01-05');
    expect(day).toMatchObject({ status: 'Hari Libur', hariLibur: 'Libur Uji' });
  });
});
