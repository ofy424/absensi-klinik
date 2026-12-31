import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADMIN_PIN,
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

beforeEach(() => {
  env = createTestEnv();
  insertAdmin(env);
  adminToken = loginAs(env, 'admin', ADMIN_PIN);
});

describe('Tahap 1 — login, sesi, peran, dan keamanan', () => {
  it('menyimpan PIN sebagai hash bersalt, bukan teks asli', () => {
    const users = env.store.list<any>('Pengguna');
    const admin = users.find((user) => user.id === 'usr_admin');
    expect(admin.pinHash).not.toContain(ADMIN_PIN);
    expect(admin.pinHash).toMatch(/^v1\$\d+\$[0-9a-f]{64}$/);
    expect(admin.pinSalt).toHaveLength(32);

    const first = createEmployee(env, adminToken, { username: 'siti', nama: 'Siti Rahma' });
    const second = createEmployee(env, adminToken, { username: 'dewi', nama: 'Dewi Lestari' });
    const stored = env.store.list<any>('Pengguna');
    expect(stored.find((user) => user.id === first.id).pinSalt).not.toBe(admin.pinSalt);
    expect(stored.find((user) => user.id === second.id).pinSalt).not.toBe(
      stored.find((user) => user.id === first.id).pinSalt,
    );
  });

  it('menolak permintaan tanpa kunci rahasia yang benar sebelum login', () => {
    expectError(callApi(env, 'auth.login', { username: 'admin', pin: ADMIN_PIN }, undefined, 'salah'), 'AKSES_DITOLAK');
    expectError(callApi(env, 'auth.login', { username: 'admin', pin: ADMIN_PIN }, undefined, ''), 'AKSES_DITOLAK');
    expectError(callApi(env, 'auth.me', {}, adminToken, 'kunci-lain'), 'AKSES_DITOLAK');
  });

  it('mengunci akun setelah lima PIN salah dan membuka kembali setelah masa kunci', () => {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expectError(callApi(env, 'auth.login', { username: 'admin', pin: '000000' }), 'LOGIN_GAGAL');
    }
    expectError(callApi(env, 'auth.login', { username: 'admin', pin: '000000' }), 'AKUN_TERKUNCI');
    expectError(callApi(env, 'auth.login', { username: 'admin', pin: ADMIN_PIN }), 'AKUN_TERKUNCI');

    env.clock.advance(15 * 60_000 + 1);
    const success = ok<any>(callApi(env, 'auth.login', { username: 'admin', pin: ADMIN_PIN }));
    expect(success.user.username).toBe('admin');
    const admin = env.store.list<any>('Pengguna').find((user) => user.id === 'usr_admin');
    expect(admin.gagalLogin).toBe(0);
    expect(admin.terkunciSampai).toBe(0);
  });

  it('mengunci akun untuk PIN yang salah meskipun username tidak membedakan huruf besar-kecil', () => {
    const first = callApi(env, 'auth.login', { username: 'ADMIN', pin: ADMIN_PIN });
    expect(first.ok).toBe(true);
    expectError(callApi(env, 'auth.login', { username: 'tidak-ada', pin: '123456' }), 'LOGIN_GAGAL');
    expectError(callApi(env, 'auth.login', { username: 'admin', pin: '123' }), 'LOGIN_GAGAL');
  });

  it('sesi kedaluwarsa setelah masa berlaku dan logout mencabut sesi', () => {
    const token = loginAs(env, 'admin', ADMIN_PIN);
    expect(ok<any>(callApi(env, 'auth.me', {}, token)).user.username).toBe('admin');
    env.clock.advance(12 * 3_600_000 + 1);
    expectError(callApi(env, 'auth.me', {}, token), 'SESI_BERAKHIR');

    env.clock.advance(60_000);
    const fresh = loginAs(env, 'admin', ADMIN_PIN);
    ok(callApi(env, 'auth.logout', {}, fresh));
    expectError(callApi(env, 'auth.me', {}, fresh), 'SESI_BERAKHIR');
  });

  it('Admin memegang kendali pengawasan; Kepala klinik tidak dapat mengelola pengguna', () => {
    const employee = createEmployee(env, adminToken, { username: 'karyawan', nama: 'Karyawan Biasa' });
    expectError(callApi(env, 'users.list', {}, employee.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'dashboard.today', {}, employee.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'reports.options', {}, employee.token), 'AKSES_DITOLAK');
    ok(callApi(env, 'attendance.home', {}, employee.token));

    const head = createEmployee(env, adminToken, { username: 'kepala', nama: 'Kepala Klinik', peran: ['kepala'] });
    expectError(callApi(env, 'users.list', {}, head.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'settings.get', {}, head.token), 'AKSES_DITOLAK');
    ok(callApi(env, 'dashboard.today', {}, head.token));
    ok(callApi(env, 'reports.options', {}, head.token));

    const adminOnly = createEmployee(env, adminToken, { username: 'admin2', nama: 'Admin Kedua', peran: ['admin'] });
    ok(callApi(env, 'users.list', {}, adminOnly.token));
    ok(callApi(env, 'dashboard.today', {}, adminOnly.token));
    ok(callApi(env, 'reports.options', {}, adminOnly.token));
    ok(callApi(env, 'requests.list', {}, adminOnly.token));
    ok(callApi(env, 'settings.get', {}, adminOnly.token));
  });

  it('mewajibkan ganti PIN sementara dan bisa dilanjutkan setelah diganti', () => {
    const created = ok<any>(
      callApi(env, 'users.create', {
        username: 'baru',
        nama: 'Karyawan Baru',
        email: 'baru@klinik.test',
        peran: [],
      }, adminToken),
    );
    const tempToken = loginAs(env, 'baru', created.pinSementara);
    expectError(callApi(env, 'attendance.home', {}, tempToken), 'PIN_WAJIB_DIGANTI');
    expectError(
      callApi(env, 'auth.changePin', { pinLama: '000000', pinBaru: '135790' }, tempToken),
      'PIN_LAMA_SALAH',
    );
    ok(callApi(env, 'auth.changePin', { pinLama: created.pinSementara, pinBaru: '135790' }, tempToken));
    expect(ok<any>(callApi(env, 'auth.me', {}, tempToken)).user.harusGantiPin).toBe(false);
    ok(callApi(env, 'attendance.home', {}, tempToken));
    expectError(callApi(env, 'auth.login', { username: 'baru', pin: created.pinSementara }), 'LOGIN_GAGAL');
    expect(callApi(env, 'auth.login', { username: 'baru', pin: '135790' }).ok).toBe(true);

    ok(callApi(env, 'users.resetPin', { id: created.pengguna.id }, adminToken));
    expectError(callApi(env, 'auth.me', {}, tempToken), 'SESI_BERAKHIR');
  });

  it('reset PIN mencabut semua sesi pengguna dan tidak dapat dijalankan untuk akun sendiri', () => {
    const employee = createEmployee(env, adminToken, { username: 'riset', nama: 'Riset Karyawan' });
    const otherSession = loginAs(env, 'riset', employee.pin);
    const reset = ok<any>(callApi(env, 'users.resetPin', { id: employee.id }, adminToken));
    expect(reset.pinSementara).toMatch(/^\d{6}$/);
    expectError(callApi(env, 'auth.me', {}, employee.token), 'SESI_BERAKHIR');
    expectError(callApi(env, 'auth.me', {}, otherSession), 'SESI_BERAKHIR');
    const tempToken = loginAs(env, 'riset', reset.pinSementara);
    expect(ok<any>(callApi(env, 'auth.me', {}, tempToken)).user.harusGantiPin).toBe(true);
    expectError(callApi(env, 'users.resetPin', { id: 'usr_admin' }, adminToken), 'AKSI_TIDAK_DIIZINKAN');
  });

  it('mengganti PIN mencabut sesi perangkat lain tetapi mempertahankan sesi saat ini', () => {
    const employee = createEmployee(env, adminToken, { username: 'putri', nama: 'Putri Ayu' });
    const secondToken = loginAs(env, 'putri', employee.pin);
    ok(callApi(env, 'auth.changePin', { pinLama: employee.pin, pinBaru: '864209' }, employee.token));
    expectError(callApi(env, 'auth.me', {}, secondToken), 'SESI_BERAKHIR');
    ok(callApi(env, 'auth.me', {}, employee.token));
    expectError(callApi(env, 'auth.changePin', { pinLama: '864209', pinBaru: '864209' }, employee.token), 'PIN_SAMA');
  });

  it('Admin dapat mengelola data karyawan, email, dan peran; akun sendiri dilindungi', () => {
    const employee = createEmployee(env, adminToken, { username: 'upah', nama: 'Nama Lama' });
    ok(callApi(env, 'users.update', {
      id: employee.id,
      nama: 'Nama Baru',
      email: 'email.baru@klinik.test',
      peran: ['kepala'],
      aktif: true,
    }, adminToken));
    const stored = env.store.list<any>('Pengguna').find((user) => user.id === employee.id);
    expect(stored.nama).toBe('Nama Baru');
    expect(stored.email).toBe('email.baru@klinik.test');
    expect(stored.peran).toEqual(['kepala']);
    ok(callApi(env, 'dashboard.today', {}, employee.token));
    ok(callApi(env, 'users.update', { id: employee.id, peran: [], aktif: true }, adminToken));
    expectError(callApi(env, 'dashboard.today', {}, employee.token), 'AKSES_DITOLAK');
    expectError(callApi(env, 'users.update', { id: 'usr_admin', nama: 'Admin', email: 'admin@klinik.test', peran: [], aktif: true }, adminToken), 'AKSI_TIDAK_DIIZINKAN');
    expectError(callApi(env, 'users.create', { username: 'admin', nama: 'Duplikat', email: 'x@y.test' }, adminToken), 'USERNAME_DIPAKAI');
  });

  it('Admin dapat mengatur kuota cuti bulanan per karyawan dengan default empat hari', () => {
    const employee = createEmployee(env, adminToken, { username: 'kuota', nama: 'Karyawan Kuota' });
    const initial = ok<any>(callApi(env, 'users.list', {}, adminToken)).pengguna.find(
      (user: any) => user.id === employee.id,
    );
    expect(initial.kuotaCutiBulanan).toBe(4);

    ok(callApi(env, 'users.update', { id: employee.id, kuotaCutiBulanan: 2 }, adminToken));
    const updated = ok<any>(callApi(env, 'users.list', {}, adminToken)).pengguna.find(
      (user: any) => user.id === employee.id,
    );
    expect(updated.kuotaCutiBulanan).toBe(2);
    expect(ok<any>(callApi(env, 'requests.options', {}, employee.token)).kuotaCutiBulanan).toBe(2);
    expectError(callApi(env, 'users.update', { id: employee.id, kuotaCutiBulanan: 32 }, adminToken), 'VALIDASI');
  });

  it('semua pengguna dapat mengubah nama, email, dan foto profilnya sendiri', () => {
    const employee = createEmployee(env, adminToken, { username: 'profile', nama: 'Nama Awal' });
    const other = createEmployee(env, adminToken, { username: 'rekan', nama: 'Rekan Kerja' });
    const first = ok<any>(
      callApi(env, 'profile.update', {
        nama: 'Nama Baru',
        email: 'nama.baru@klinik.test',
        fotoBase64: selfieBase64(),
      }, employee.token),
    );
    expect(first.pengguna).toMatchObject({ nama: 'Nama Baru', email: 'nama.baru@klinik.test' });
    expect(first.pengguna.fotoProfilId).toMatch(/^file_/);
    const stored = env.store.list<any>('Pengguna').find((user) => user.id === employee.id);
    expect(stored.nama).toBe('Nama Baru');
    expect(stored.email).toBe('nama.baru@klinik.test');
    expect(env.drive.files.get(stored.fotoProfilId)?.folder).toBe('foto');
    ok(callApi(env, 'files.get', { id: stored.fotoProfilId }, other.token));

    const replaced = ok<any>(
      callApi(env, 'profile.update', { nama: 'Nama Baru', email: 'nama.baru@klinik.test', fotoBase64: selfieBase64() }, employee.token),
    );
    expect(replaced.pengguna.fotoProfilId).not.toBe(first.pengguna.fotoProfilId);
    expect(env.drive.files.has(first.pengguna.fotoProfilId)).toBe(false);
    expect(env.drive.files.has(replaced.pengguna.fotoProfilId)).toBe(true);

    const removed = ok<any>(
      callApi(env, 'profile.update', { nama: 'Nama Baru', email: 'nama.baru@klinik.test', hapusFoto: true }, employee.token),
    );
    expect(removed.pengguna.fotoProfilId).toBe('');
    expect(env.drive.files.has(replaced.pengguna.fotoProfilId)).toBe(false);
    expectError(callApi(env, 'profile.update', { nama: 'X', email: 'nama.baru@klinik.test' }, employee.token), 'VALIDASI');
    expectError(callApi(env, 'profile.update', { nama: 'Nama Baru', email: 'bukan-email' }, employee.token), 'VALIDASI');
    expectError(
      callApi(env, 'profile.update', { nama: 'Nama Baru', email: 'nama.baru@klinik.test', fotoBase64: 'aGVsbG8=' }, employee.token),
      'FOTO_PROFIL_TIDAK_VALID',
    );
  });
});
