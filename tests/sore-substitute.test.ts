import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_PIN,
  at,
  callApi,
  createEmployee,
  createTestEnv,
  expectError,
  insertAdmin,
  loginAs,
  ok,
  type TestEnvironment,
} from './fakes';

let env: TestEnvironment;
let adminToken: string;
let siti: { id: string; token: string; pin: string; username: string };
let budi: { id: string; token: string; pin: string; username: string };

beforeEach(() => {
  env = createTestEnv(at('2026-01-05', '06:00'));
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
  siti = createEmployee(env, adminToken, { username: 'sitisore', nama: 'Siti Sore', shiftId: 'shift_sore' });
  budi = createEmployee(env, adminToken, { username: 'budipagi', nama: 'Budi Pagi', shiftId: 'shift_pagi' });
});

describe('Pengganti untuk cuti, izin, sakit karyawan shift Sore', () => {
  it('mewajibkan pengganti bagi karyawan Sore dan mengalihkan jadwal ke pengganti', () => {
    const options = ok<any>(callApi(env, 'requests.options', {}, siti.token));
    expect(options).toMatchObject({ wajibPengganti: true, shiftSaya: 'Sore' });
    expect(options.pengganti.map((person: any) => person.id)).toContain(budi.id);

    for (const jenis of ['cuti', 'izin', 'sakit']) {
      const tanggal = jenis === 'cuti' ? '2026-01-06' : jenis === 'izin' ? '2026-01-08' : '2026-01-09';
      const failed = expectError(callApi(env, 'requests.create', {
        jenis,
        tanggalMulai: tanggal,
        tanggalSelesai: tanggal,
        alasan: `Keperluan ${jenis}`,
      }, siti.token), 'PENGGANTI_WAJIB');
      expect(failed?.message).toMatch(/shift Sore/i);
    }

    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'cuti',
      tanggalMulai: '2026-01-06',
      tanggalSelesai: '2026-01-06',
      alasan: 'Keperluan keluarga',
      penggantiId: budi.id,
    }, siti.token));
    expect(env.store.list<any>('Pengajuan').find((row) => row.id === created.id)?.data.penggantiId).toBe(budi.id);
    const approved = ok<any>(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    expect(approved.pengajuan.pengganti).toMatchObject({ id: budi.id, nama: 'Budi Pagi' });

    const rows = env.store.list<any>('Jadwal');
    expect(rows.find((row) => row.userId === siti.id && row.tanggal === '2026-01-06')).toMatchObject({
      status: 'cuti',
      shiftNama: 'Sore',
      jamMasuk: '14:00',
      jamPulang: '20:00',
    });
    expect(rows.find((row) => row.userId === budi.id && row.tanggal === '2026-01-06')).toMatchObject({
      status: 'kerja',
      shiftNama: 'Full Day (Pagi + Sore)',
      shiftId: 'shift_pagi',
      jamMasuk: '07:00',
      jamPulang: '20:00',
    });
    expect(rows.filter((row) => row.userId === budi.id && row.tanggal === '2026-01-06')).toHaveLength(1);
    expect(rows.find((row) => row.userId === budi.id && row.tanggal === '2026-01-07')).toMatchObject({
      shiftNama: 'Pagi',
      jamMasuk: '07:00',
    });
    const attendance = env.store.list<any>('Absensi').find((row) => row.userId === siti.id && row.tanggal === '2026-01-06');
    expect(attendance?.status).toBe('cuti');
  });

  it('karyawan shift Pagi tidak wajib memilih pengganti', () => {
    const options = ok<any>(callApi(env, 'requests.options', {}, budi.token));
    expect(options.wajibPengganti).toBe(false);
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'cuti',
      tanggalMulai: '2026-01-07',
      tanggalSelesai: '2026-01-07',
      alasan: 'Keperluan pribadi',
    }, budi.token));
    expect(env.store.list<any>('Pengajuan').find((row) => row.id === created.id)?.data.penggantiId).toBeUndefined();
    expectError(callApi(env, 'requests.create', {
      jenis: 'cuti',
      tanggalMulai: '2026-01-06',
      tanggalSelesai: '2026-01-06',
      alasan: 'Coba admin sebagai pengganti',
      penggantiId: 'usr_admin',
    }, siti.token), 'PENGGANTI_TIDAK_TERSEDIA');
  });
});
