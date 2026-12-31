import { beforeEach, describe, expect, it } from 'vitest';
import { CoreBase } from '../apps-script/src/core/base';
import { notifyNewRequest, notifyRequestResult } from '../apps-script/src/core/notify';
import { runCleanup, runReminderTick } from '../apps-script/src/core/triggers';
import {
  ADMIN_PIN,
  addSchedule,
  at,
  callApi,
  createEmployee,
  createTestEnv,
  insertAdmin,
  insertAttendanceDirect,
  letterBase64,
  loginAs,
  ok,
  selfieBase64,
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

function core() {
  return new CoreBase(env.deps);
}

describe('Tahap 6 — pengingat email anti-duplikat dan pembersihan Drive', () => {
  it('mengirim pengingat masuk dan pulang sekali saja meski trigger dijalankan berulang', () => {
    const schedule = addSchedule(env, adminToken, employee.id, '2026-01-05');
    env.clock.set(at('2026-01-05', '06:35'));
    const first = runReminderTick(core());
    expect(first.pengingatMasuk).toBe(1);
    expect(first.pengingatPulang).toBe(0);
    expect(env.mail.sent).toHaveLength(1);
    expect(env.mail.sent[0].to).toBe('siti@klinik.test');
    expect(env.mail.sent[0].subject).toContain('Pengingat absen masuk');
    expect(env.store.list<any>('EmailLog')[0]).toMatchObject({ status: 'terkirim', percobaan: 1 });

    env.clock.set(at('2026-01-05', '06:50'));
    const second = runReminderTick(core());
    expect(second.pengingatMasuk).toBe(0);
    expect(env.mail.sent).toHaveLength(1);

    insertAttendanceDirect(env, { ...schedule, userId: employee.id, tanggal: '2026-01-05' }, {
      masukPada: at('2026-01-05', '06:55'),
    });
    env.clock.set(at('2026-01-05', '14:00'));
    const third = runReminderTick(core());
    expect(third.pengingatMasuk).toBe(0);
    expect(third.pengingatPulang).toBe(1);
    expect(env.mail.sent).toHaveLength(2);
    expect(env.mail.sent[1].subject).toContain('Pengingat absen pulang');
    const fourth = runReminderTick(core());
    expect(fourth.pengingatPulang).toBe(0);
    expect(env.mail.sent).toHaveLength(2);
  });

  it('tidak mengirim pengingat jika sudah absen masuk atau tanggalnya hari libur', () => {
    const schedule = addSchedule(env, adminToken, employee.id, '2026-01-05');
    insertAttendanceDirect(env, { ...schedule, userId: employee.id, tanggal: '2026-01-05' }, {
      masukPada: at('2026-01-05', '06:40'),
    });
    env.clock.set(at('2026-01-05', '06:45'));
    expect(runReminderTick(core()).pengingatMasuk).toBe(0);
    expect(env.mail.sent).toHaveLength(0);

    env.clock.set(at('2026-01-05', '14:00'));
    expect(runReminderTick(core()).pengingatPulang).toBe(1);
    env.clock.set(at('2026-01-06', '06:35'));
    adminToken = loginAs(env, 'admin', ADMIN_PIN);
    ok(callApi(env, 'holidays.save', { tanggal: '2026-01-06', nama: 'Libur Uji' }, adminToken));
    // Jadwal baru di hari libur tetap akan dilewati trigger.
    env.store.insert('Jadwal', {
      ...env.store.list<any>('Jadwal')[0],
      id: 'jdw_libur',
      tanggal: '2026-01-06',
    });
    const before = env.mail.sent.length;
    expect(runReminderTick(core()).pengingatMasuk).toBe(0);
    expect(env.mail.sent).toHaveLength(before);
  });

  it('mencatat kegagalan email dan mencoba ulang tanpa mengirim ganda', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    env.mail.failRemaining = 1;
    env.clock.set(at('2026-01-05', '06:35'));
    const failed = runReminderTick(core());
    expect(failed.gagal).toBe(1);
    expect(failed.pengingatMasuk).toBe(0);
    expect(env.mail.sent).toHaveLength(0);
    expect(env.store.list<any>('EmailLog')[0]).toMatchObject({ status: 'gagal', percobaan: 1 });

    env.clock.set(at('2026-01-05', '06:50'));
    const retried = runReminderTick(core());
    expect(retried.retry).toMatchObject({ dicoba: 1, berhasil: 1 });
    expect(retried.pengingatMasuk).toBe(0);
    expect(env.mail.sent).toHaveLength(1);
    expect(env.mail.attempts).toBe(2);
    const log = env.store.list<any>('EmailLog')[0];
    expect(log).toMatchObject({ status: 'terkirim', percobaan: 2 });
    runReminderTick(core());
    expect(env.mail.attempts).toBe(2);
    expect(env.mail.sent).toHaveLength(1);
  });

  it('notifikasi pengajuan dan hasilnya memakai kunci unik sehingga tidak dobel', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'cuti',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-05',
      alasan: 'Keperluan keluarga',
    }, employee.token));
    expect(env.mail.sent).toHaveLength(1);
    const request = env.store.list<any>('Pengajuan')[0];
    notifyNewRequest(core(), request);
    expect(env.mail.sent).toHaveLength(1);

    ok(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    expect(env.mail.sent).toHaveLength(2);
    const updated = env.store.list<any>('Pengajuan')[0];
    notifyRequestResult(core(), updated, 'usr_admin');
    expect(env.mail.sent).toHaveLength(2);
  });

  it('membersihkan foto dan surat lebih dari tiga bulan, tetapi mempertahankan baris absensi', () => {
    env.clock.set(at('2026-01-05', '10:00'));
    const schedule = addSchedule(env, adminToken, employee.id, '2026-01-05');
    const oldPhoto = env.drive.seedFile('foto', 'foto-lama.jpg', 'image/jpeg', selfieBase64(), at('2025-10-04', '23:59'));
    const boundaryPhoto = env.drive.seedFile('foto', 'foto-batas.jpg', 'image/jpeg', selfieBase64(), at('2025-10-05', '00:01'));
    const oldLetter = env.drive.seedFile('surat', 'surat-lama.pdf', 'application/pdf', letterBase64(), at('2025-09-30', '10:00'));
    const recentLetter = env.drive.seedFile('surat', 'surat-baru.pdf', 'application/pdf', letterBase64(), at('2025-12-01', '10:00'));
    const attendanceId = insertAttendanceDirect(env, { ...schedule, userId: employee.id, tanggal: '2026-01-05' }, {
      masukPada: at('2026-01-05', '07:00'),
    });
    env.store.update('Absensi', attendanceId, {
      fotoMasukId: oldPhoto,
      fotoPulangId: boundaryPhoto,
      fotoMasukDihapus: 0,
      fotoPulangDihapus: 0,
    });
    env.store.insert('Pengajuan', {
      id: 'req_lama',
      jenis: 'izin',
      pemohonId: employee.id,
      status: 'disetujui',
      data: {},
      alasan: 'Uji retensi',
      lampiranId: oldLetter,
      lampiranNama: 'surat-lama.pdf',
      lampiranMime: 'application/pdf',
      lampiranDihapus: 0,
      riwayat: [],
      dibuatPada: at('2025-09-30', '10:00'),
      diperbaruiPada: at('2025-09-30', '10:00'),
    });
    env.store.insert('Pengajuan', {
      id: 'req_baru',
      jenis: 'izin',
      pemohonId: employee.id,
      status: 'disetujui',
      data: {},
      alasan: 'Uji retensi baru',
      lampiranId: recentLetter,
      lampiranNama: 'surat-baru.pdf',
      lampiranMime: 'application/pdf',
      lampiranDihapus: 0,
      riwayat: [],
      dibuatPada: at('2025-12-01', '10:00'),
      diperbaruiPada: at('2025-12-01', '10:00'),
    });

    const result = runCleanup(core());
    expect(result.batasTanggal).toBe('2025-10-05');
    expect(result).toMatchObject({ dihapus: 2, gagal: 0 });
    expect(env.drive.files.has(oldPhoto)).toBe(false);
    expect(env.drive.files.has(oldLetter)).toBe(false);
    expect(env.drive.files.has(boundaryPhoto)).toBe(true);
    expect(env.drive.files.has(recentLetter)).toBe(true);

    const attendance = env.store.list<any>('Absensi')[0];
    expect(attendance).toBeDefined();
    expect(attendance.fotoMasukId).toBe(oldPhoto);
    expect(attendance.fotoPulangId).toBe(boundaryPhoto);
    expect(attendance.fotoMasukDihapus).toBeGreaterThan(0);
    expect(attendance.fotoPulangDihapus).toBe(0);
    const oldRequest = env.store.list<any>('Pengajuan').find((row) => row.id === 'req_lama');
    expect(oldRequest).toBeDefined();
    expect(oldRequest.lampiranId).toBe(oldLetter);
    expect(oldRequest.lampiranDihapus).toBeGreaterThan(0);
    expect(env.store.list<any>('Pengajuan').find((row) => row.id === 'req_baru').lampiranDihapus).toBe(0);

    const again = runCleanup(core());
    expect(again.dihapus).toBe(0);
    expect(env.store.list<any>('Absensi')).toHaveLength(1);
  });
});
