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
  loginAs,
  ok,
  selfieBase64,
  type TestEnvironment,
} from './fakes';

let env: TestEnvironment;
let adminToken: string;
let siti: { id: string; token: string; pin: string; username: string };
let budi: { id: string; token: string; pin: string; username: string };
let sitiScheduleId: string;

beforeEach(() => {
  env = createTestEnv(at('2026-01-05', '07:30'));
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
  siti = createEmployee(env, adminToken, { username: 'siti', nama: 'Siti Rahma' });
  budi = createEmployee(env, adminToken, { username: 'budi', nama: 'Budi Santoso' });
  sitiScheduleId = addSchedule(env, adminToken, siti.id, '2026-01-05').id;
  addSchedule(env, adminToken, budi.id, '2026-01-05');
});

describe('Admin memegang kendali absensi karyawan', () => {
  it('Admin dapat menambah, mengubah, dan menghapus absensi manual; peran lain ditolak', () => {
    const created = ok<any>(
      callApi(env, 'attendance.admin.save', {
        userId: siti.id,
        tanggal: '2026-01-05',
        masuk: '07:10',
        pulang: '',
        catatan: 'Ditambahkan dari catatan Admin',
      }, adminToken),
    );
    let rows = env.store.list<any>('Absensi');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: created.id,
      userId: siti.id,
      jadwalId: sitiScheduleId,
      status: 'hadir',
      sumber: 'admin',
      masukPada: at('2026-01-05', '07:10'),
      pulangPada: 0,
      catatan: 'Ditambahkan dari catatan Admin',
    });

    env.clock.set(at('2026-01-05', '16:00'));
    const edited = ok<any>(
      callApi(env, 'attendance.admin.save', {
        userId: siti.id,
        tanggal: '2026-01-05',
        masuk: '07:10',
        pulang: '14:05',
        catatan: 'Diperbarui Admin',
      }, adminToken),
    );
    expect(edited.id).toBe(created.id);
    rows = env.store.list<any>('Absensi');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      pulangPada: at('2026-01-05', '14:05'),
      catatan: 'Diperbarui Admin',
      sumber: 'admin',
    });

    const listed = ok<any>(callApi(env, 'attendance.admin.list', { bulan: '2026-01', userId: siti.id }, adminToken));
    const day = listed.hari.find((row: any) => row.tanggal === '2026-01-05');
    expect(day).toMatchObject({ absensiId: created.id, absensiSumber: 'admin', hadir: true });
    expect(day.lembur).toBe(true);
    expect(day.menitLembur).toBe(5);

    const head = createEmployee(env, adminToken, { username: 'kepalaabsensi', nama: 'Kepala Absensi', peran: ['kepala'] });
    for (const token of [siti.token, head.token]) {
      expectError(callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '07:10' }, token), 'AKSES_DITOLAK');
      expectError(callApi(env, 'attendance.admin.delete', { id: created.id }, token), 'AKSES_DITOLAK');
      expectError(callApi(env, 'attendance.admin.list', { bulan: '2026-01' }, token), 'AKSES_DITOLAK');
    }

    ok(callApi(env, 'attendance.admin.delete', { id: created.id }, adminToken));
    expect(env.store.list('Absensi')).toHaveLength(0);
    expectError(callApi(env, 'attendance.admin.delete', { id: created.id }, adminToken), 'TIDAK_DITEMUKAN');
  });

  it('menolak absensi manual untuk tanggal tanpa jadwal, waktu masa depan, dan hari cuti terkunci', () => {
    expectError(
      callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-04', masuk: '07:00' }, adminToken),
      'TIDAK_ADA_JADWAL',
    );
    expectError(
      callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '08:00' }, adminToken),
      'VALIDASI',
    );
    expectError(
      callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '' }, adminToken),
      'VALIDASI',
    );
    env.store.update('Jadwal', sitiScheduleId, { status: 'cuti' });
    env.store.insert('Absensi', {
      id: 'abs_cuti_kunci',
      jadwalId: sitiScheduleId,
      userId: siti.id,
      tanggal: '2026-01-05',
      status: 'cuti',
      masukPada: 0,
      pulangPada: 0,
      sumber: 'pengajuan',
      catatan: '',
    });
    expectError(callApi(env, 'attendance.admin.delete', { id: 'abs_cuti_kunci' }, adminToken), 'ABSENSI_TERKUNCI');
    expectError(
      callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '07:00' }, adminToken),
      'ABSENSI_TERKUNCI',
    );
  });

  it('Admin dapat menambah dan menghapus shift; shift yang dihapus tidak merusak jadwal yang sudah ada', () => {
    const created = ok<any>(
      callApi(env, 'shifts.save', {
        nama: 'Shift Malam',
        jamMasuk: '22:00',
        jamPulang: '06:00',
        toleransiTerlambat: 5,
        aktif: true,
      }, adminToken),
    );
    expect(created.shift).toMatchObject({ nama: 'Shift Malam', jamMasuk: '22:00', jamPulang: '06:00' });
    expect(env.store.list('Shift').some((row: any) => row.id === created.shift.id)).toBe(true);
    expectError(callApi(env, 'shifts.delete', { id: created.shift.id }, budi.token), 'AKSES_DITOLAK');
    ok(callApi(env, 'shifts.delete', { id: created.shift.id }, adminToken));
    expect(env.store.list('Shift').some((row: any) => row.id === created.shift.id)).toBe(false);

    expectError(callApi(env, 'shifts.delete', { id: 'shift_pagi' }, adminToken), 'SHIFT_DIPAKAI_KARYAWAN');
    const before = env.store.list<any>('Jadwal').find((row) => row.id === sitiScheduleId);
    ok(callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '07:02' }, adminToken));
    ok(callApi(env, 'users.update', { id: siti.id, shiftId: 'shift_sore', hariKerja: [1, 2, 3, 4, 5, 6] }, adminToken));
    ok(callApi(env, 'users.update', { id: budi.id, shiftId: 'shift_sore', hariKerja: [1, 2, 3, 4, 5, 6] }, adminToken));
    ok(callApi(env, 'shifts.delete', { id: 'shift_pagi' }, adminToken));
    const after = env.store.list<any>('Jadwal').find((row) => row.id === sitiScheduleId);
    expect(after).toMatchObject({ shiftNama: before.shiftNama, jamMasuk: before.jamMasuk, jamPulang: before.jamPulang });
    expectError(callApi(env, 'shifts.delete', { id: 'shift_pagi' }, adminToken), 'TIDAK_DITEMUKAN');
  });
});

describe('Insight total jam kerja', () => {
  it('menampilkan total jam kerja hari ini dan bulan ini untuk karyawan serta laporan', () => {
    addSchedule(env, adminToken, siti.id, '2026-01-06');
    env.clock.set(at('2026-01-05', '16:00'));
    ok(callApi(env, 'attendance.admin.save', {
      userId: siti.id, tanggal: '2026-01-05', masuk: '07:05', pulang: '15:05',
    }, adminToken));

    env.clock.set(at('2026-01-06', '08:30'));
    adminToken = loginAs(env, 'admin', ADMIN_PIN);
    siti.token = loginAs(env, 'siti', siti.pin);
    ok(callApi(env, 'attendance.admin.save', {
      userId: siti.id, tanggal: '2026-01-06', masuk: '07:00', pulang: '',
    }, adminToken));
    const home = ok<any>(callApi(env, 'attendance.home', {}, siti.token));
    expect(home.wajibAbsen).toBe(true);
    expect(home.jamKerja).toMatchObject({ hariIniMenit: 90, bulanIniMenit: 570 });
    expect(home.absensi.durasiMenit).toBe(90);

    const dashboard = ok<any>(callApi(env, 'dashboard.today', {}, adminToken));
    expect(dashboard.ringkasan.totalMenitKerja).toBe(90);
    const boardRow = dashboard.karyawan.find((row: any) => row.pengguna.id === siti.id);
    expect(boardRow.absensi.durasiMenit).toBe(90);

    const report = ok<any>(callApi(env, 'reports.monthly', { bulan: '2026-01', userId: siti.id }, adminToken));
    expect(report.totalMenitKerja).toBe(570);
    expect(report.karyawan[0].ringkasan.totalMenitKerja).toBe(570);
    expect(report.karyawan[0].hari.find((day: any) => day.tanggal === '2026-01-05').durasiMenit).toBe(480);
    expect(report.karyawan[0].hari.find((day: any) => day.tanggal === '2026-01-06').durasiMenit).toBe(90);
  });
});

describe('Semua karyawan dapat melihat kehadiran tim hari ini', () => {
  it('daftar terbuka untuk karyawan biasa tanpa membocorkan email', () => {
    ok(callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '07:05' }, adminToken));
    env.clock.set(at('2026-01-05', '07:25'));
    const team = ok<any>(callApi(env, 'attendance.team.today', {}, budi.token));
    expect(team.ringkasan.hadir).toBe(1);
    const byId = new Map<string, any>(team.karyawan.map((row: any) => [row.pengguna.id, row]));
    expect(byId.get(siti.id)).toMatchObject({
      pengguna: { id: siti.id, nama: 'Siti Rahma', username: 'siti' },
      jadwal: { shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00' },
    });
    expect(byId.get(siti.id).absensi).toMatchObject({ hadir: true, masukPada: at('2026-01-05', '07:05') });
    expect(byId.get(budi.id).absensi).toMatchObject({ hadir: false });
    expect(byId.get(budi.id).absensi.status).toMatch(/Belum Masuk/i);
    expect(JSON.stringify(team)).not.toContain('@klinik.test');
    expect(JSON.stringify(team)).not.toContain('email');
  });
});

describe('Admin dapat menghapus karyawan beserta seluruh datanya', () => {
  it('menghapus pengguna, jadwal, absensi, foto profil, dan menolak selain Admin', () => {
    const profile = ok<any>(
      callApi(env, 'profile.update', { nama: 'Siti Rahma', email: 'siti@klinik.test', fotoBase64: selfieBase64() }, siti.token),
    );
    ok(callApi(env, 'attendance.admin.save', { userId: siti.id, tanggal: '2026-01-05', masuk: '07:05' }, adminToken));
    expect(env.drive.files.has(profile.pengguna.fotoProfilId)).toBe(true);
    expect(env.store.list('Absensi')).toHaveLength(1);
    expect(env.store.list('Jadwal').some((row: any) => row.id === sitiScheduleId)).toBe(true);

    expectError(callApi(env, 'users.delete', { id: siti.id, konfirmasiUsername: 'siti' }, budi.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'users.delete', { id: siti.id, konfirmasiUsername: 'salah' }, adminToken), 'KONFIRMASI_TIDAK_COCOK');
    const me = ok<any>(callApi(env, 'auth.me', {}, adminToken));
    expectError(callApi(env, 'users.delete', { id: me.user.id, konfirmasiUsername: 'admin' }, adminToken), 'AKSI_TIDAK_DIIZINKAN');

    const removed = ok<any>(callApi(env, 'users.delete', { id: siti.id, konfirmasiUsername: 'siti' }, adminToken));
    expect(removed.pesan).toContain('Siti Rahma');
    expect(env.store.list<any>('Pengguna').some((row) => row.id === siti.id)).toBe(false);
    expect(env.store.list<any>('Jadwal').some((row) => row.userId === siti.id)).toBe(false);
    expect(env.store.list<any>('Absensi').some((row) => row.userId === siti.id)).toBe(false);
    expect(env.drive.files.has(profile.pengguna.fotoProfilId)).toBe(false);
    expectError(callApi(env, 'auth.me', {}, siti.token), 'SESI_BERAKHIR');
  });

  it('Admin dapat memakai halaman pengawasan tim dan laporan', () => {
    const admin = createEmployee(env, adminToken, { username: 'adminpengawas', nama: 'Admin Pengawas', peran: ['admin'] });
    ok(callApi(env, 'dashboard.today', {}, admin.token));
    ok(callApi(env, 'reports.monthly', { bulan: '2026-01' }, admin.token));
    ok(callApi(env, 'attendance.team.today', {}, admin.token));
  });
});
