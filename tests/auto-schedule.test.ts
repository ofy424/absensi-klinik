import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fillAutoSchedules } from '../apps-script/src/core/auto-schedule';
import {
  ADMIN_PIN,
  addSchedule,
  at,
  callApi,
  createEmployee,
  createTestEnv,
  insertAdmin,
  loginAs,
  ok,
  type TestEnvironment,
} from './fakes';

let env: TestEnvironment;
let adminToken: string;

beforeEach(() => {
  env = createTestEnv(at('2026-01-05', '07:30'));
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
});

describe('Jadwal otomatis karyawan', () => {
  it('menulis semua jadwal otomatis karyawan dalam satu batch', () => {
    const insertMany = vi.spyOn(env.store, 'insertMany');
    const employee = createEmployee(env, adminToken, {
      username: 'batchjadwal',
      nama: 'Karyawan Batch',
      shiftId: 'shift_pagi',
    });

    expect(insertMany).toHaveBeenCalledTimes(1);
    expect(insertMany).toHaveBeenCalledWith('Jadwal', expect.any(Array));
    expect(insertMany.mock.calls[0][1]).toHaveLength(
      env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id).length,
    );
    expect(env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id).length).toBeGreaterThan(50);
  });

  it('Pagi mendapat Senin–Minggu, Sore mendapat Senin–Sabtu, dan hari libur dilewati', () => {
    ok(callApi(env, 'holidays.save', { tanggal: '2026-01-07', nama: 'Libur Uji' }, adminToken));
    const pagi = createEmployee(env, adminToken, { username: 'pagiotomatis', nama: 'Karyawan Pagi', shiftId: 'shift_pagi' });
    const sore = createEmployee(env, adminToken, { username: 'soreotomatis', nama: 'Karyawan Sore', shiftId: 'shift_sore' });
    const all = env.store.list<any>('Jadwal');
    const p = all.filter((row) => row.userId === pagi.id);
    const s = all.filter((row) => row.userId === sore.id);
    expect(p.length).toBeGreaterThan(50);
    expect(s.length).toBeGreaterThan(40);
    expect(p.find((row) => row.tanggal === '2026-01-05')).toMatchObject({ shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00' });
    expect(s.find((row) => row.tanggal === '2026-01-05')).toMatchObject({ shiftNama: 'Sore', jamMasuk: '14:00', jamPulang: '20:00' });
    expect(p.find((row) => row.tanggal === '2026-01-11')).toBeDefined();
    expect(s.find((row) => row.tanggal === '2026-01-11')).toBeUndefined();
    expect(p.find((row) => row.tanggal === '2026-01-07')).toBeUndefined();
    expect(s.find((row) => row.tanggal === '2026-01-07')).toBeUndefined();
  });

  it('Admin dapat mengubah hari kerja Sore; jadwal mendatang disinkronkan dan pengecualian tanggal dihormati', () => {
    const sore = createEmployee(env, adminToken, { username: 'soreedit', nama: 'Sore Bisa Diedit', shiftId: 'shift_sore' });
    ok(callApi(env, 'users.update', {
      id: sore.id,
      shiftId: 'shift_sore',
      hariKerja: [1, 2, 3, 4, 5, 6, 0],
    }, adminToken));
    let rows = env.store.list<any>('Jadwal').filter((row) => row.userId === sore.id);
    expect(rows.find((row) => row.tanggal === '2026-01-11')).toBeDefined();

    ok(callApi(env, 'users.update', {
      id: sore.id,
      shiftId: 'shift_sore',
      hariKerja: [1, 2, 3],
    }, adminToken));
    rows = env.store.list<any>('Jadwal').filter((row) => row.userId === sore.id);
    expect(rows.find((row) => row.tanggal === '2026-01-07')).toBeDefined();
    expect(rows.find((row) => row.tanggal === '2026-01-08')).toBeUndefined();
    expect(rows.find((row) => row.tanggal === '2026-01-11')).toBeUndefined();

    const target = rows.find((row) => row.tanggal === '2026-01-12');
    expect(target).toBeDefined();
    ok(callApi(env, 'schedules.delete', { id: target.id }, adminToken));
    const settings = ok<any>(callApi(env, 'settings.get', {}, adminToken)).pengaturan;
    fillAutoSchedules(env.store, env.clock.now(), settings, { userId: sore.id });
    expect(env.store.list<any>('Jadwal').find((row) => row.userId === sore.id && row.tanggal === '2026-01-12')).toBeUndefined();
  });
});
