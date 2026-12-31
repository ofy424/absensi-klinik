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
  letterBase64,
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

function createLeave(payload: Record<string, unknown> = {}) {
  return callApi(env, 'requests.create', {
    jenis: 'cuti',
    tanggalMulai: '2026-01-05',
    tanggalSelesai: '2026-01-06',
    alasan: 'Keperluan keluarga',
    ...payload,
  }, employee.token);
}

describe('Tahap 4 — pengajuan, persetujuan, kuota, dan pembaruan otomatis', () => {
  it('menerapkan kuota cuti per bulan pada pengajuan pending, tetapi tidak menghitung pengajuan ditolak', () => {
    const dates = [
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
      '2026-01-10',
      '2026-02-02',
    ];
    dates.forEach((date) => addSchedule(env, adminToken, employee.id, date));
    const options = ok<any>(callApi(env, 'requests.options', {}, employee.token));
    expect(options.kuotaCutiBulanan).toBe(4);
    for (const date of dates.slice(0, 4)) {
      ok(createLeave({ tanggalMulai: date, tanggalSelesai: date }));
    }
    const pending = env.store.list<any>('Pengajuan').find((request) => request.data.tanggalMulai === dates[0]);
    ok(callApi(env, 'requests.decide', { id: pending.id, aksi: 'tolak', catatan: 'Jadwal belum memungkinkan.' }, adminToken));
    const toApprove = env.store.list<any>('Pengajuan').find((request) => request.data.tanggalMulai === dates[1]);
    ok(callApi(env, 'requests.decide', { id: toApprove.id, aksi: 'setujui' }, adminToken));
    ok(createLeave({ tanggalMulai: dates[4], tanggalSelesai: dates[4] }));
    expectError(createLeave({ tanggalMulai: dates[5], tanggalSelesai: dates[5] }), 'KUOTA_CUTI_BULANAN_TIDAK_CUKUP');
    expect(ok(createLeave({ tanggalMulai: dates[6], tanggalSelesai: dates[6] })).status).toBe('menunggu_kepala');
  });

  it('cuti menerima alasan dan surat opsional, sedangkan alasan izin tetap wajib', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    addSchedule(env, adminToken, employee.id, '2026-01-06');
    const withoutDocuments = ok<any>(
      createLeave({ tanggalSelesai: '2026-01-05', alasan: undefined }),
    );
    const stored = env.store.list<any>('Pengajuan').find((request) => request.id === withoutDocuments.id);
    expect(stored).toMatchObject({ alasan: '', lampiranId: '', lampiranNama: '' });
    const withLetter = ok<any>(
      createLeave({
        tanggalMulai: '2026-01-06',
        tanggalSelesai: '2026-01-06',
        alasan: '',
        lampiranNama: 'surat-cuti.pdf',
        lampiranMime: 'application/pdf',
        lampiranBase64: letterBase64(),
      }),
    );
    expect(env.store.list<any>('Pengajuan').find((request) => request.id === withLetter.id).lampiranId).toMatch(/^file_/);
    expectError(callApi(env, 'requests.create', {
      jenis: 'izin',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-05',
      alasan: '',
    }, employee.token), 'VALIDASI');
  });

  it('cuti disetujui mengubah jadwal dan absensi tanpa saldo tahunan', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    addSchedule(env, adminToken, employee.id, '2026-01-06');
    const created = ok<any>(createLeave());
    expect(created.status).toBe('menunggu_kepala');
    const requestId = created.id;
    const pending = ok<any>(callApi(env, 'requests.list', {}, adminToken)).pengajuan.find((item: any) => item.id === requestId);
    expect(pending.tahapSaya).toBe('kepala');
    expect(pending.bisaSetujui).toBe(true);
    expect(pending.saldoCuti).toBeUndefined();

    expectError(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, employee.token), 'AKSES_DITOLAK');
    const approved = ok<any>(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui', catatan: 'Disetujui, semoga lancar.' }, adminToken));
    expect(approved.pengajuan.status).toBe('disetujui');
    expect(approved.pesan).toContain('diperbarui otomatis');

    const schedules = env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id);
    expect(schedules.map((row) => row.status)).toEqual(['cuti', 'cuti']);
    expect(schedules.every((row) => row.pengajuanId === requestId)).toBe(true);
    const attendance = env.store.list<any>('Absensi');
    expect(attendance).toHaveLength(2);
    expect(attendance.every((row) => row.status === 'cuti' && row.masukPada === 0 && row.pulangPada === 0)).toBe(true);
    expect(env.store.list<any>('SaldoCuti')).toHaveLength(0);

    const mine = ok<any>(callApi(env, 'requests.list', {}, employee.token)).pengajuan[0];
    expect(mine.saldoCuti).toBeUndefined();
    expect(mine.riwayat.at(-1)).toMatchObject({ aksi: 'disetujui', nama: 'Admin Klinik' });
    expectError(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, adminToken), 'SUDAH_DIPUTUSKAN');
    expectError(callApi(env, 'schedules.delete', { id: schedules[0].id }, adminToken), 'JADWAL_TERKUNCI');

    env.clock.set(at('2026-01-06', '10:00'));
    employee.token = loginAs(env, 'siti', '246810');
    const history = ok<any>(callApi(env, 'attendance.history', { bulan: '2026-01' }, employee.token));
    const days = history.karyawan.hari.filter((day: any) => day.tanggal === '2026-01-05' || day.tanggal === '2026-01-06');
    expect(days.every((day: any) => day.cuti && !day.alpa)).toBe(true);
    expect(history.karyawan.ringkasan.cuti).toBe(2);
    expect(env.mail.sent.some((mail) => mail.to === 'admin@klinik.test' && mail.subject.includes('Pengajuan cuti baru'))).toBe(true);
    expect(env.mail.sent.some((mail) => mail.to === 'siti@klinik.test' && mail.subject.includes('disetujui'))).toBe(true);
  });

  it('kuota tahunan lama tidak membatasi cuti dan pengajuan dapat melewati pergantian tahun', () => {
    const dates = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
    dates.forEach((date) => addSchedule(env, adminToken, employee.id, date));
    env.store.insert('SaldoCuti', {
      id: `${employee.id}_2026`,
      userId: employee.id,
      tahun: 2026,
      kuota: 0,
      terpakai: 99,
      diperbaruiPada: env.clock.now(),
    });

    const created = ok<any>(createLeave({
      tanggalMulai: dates[0],
      tanggalSelesai: dates[dates.length - 1],
    }));
    expect(created.status).toBe('menunggu_kepala');
    ok(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    expect(env.store.list<any>('SaldoCuti')[0]).toMatchObject({ kuota: 0, terpakai: 99 });
    expect(env.store.list<any>('Jadwal').filter((row) => row.userId === employee.id).map((row) => row.status))
      .toEqual(Array(5).fill('cuti'));
  });

  it('izin/sakit mewajibkan surat, menyimpan file privat, dan hanya dapat dibaca pihak berwenang', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    expectError(callApi(env, 'requests.create', {
      jenis: 'izin',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-05',
      alasan: 'Ada keperluan keluarga',
    }, employee.token), 'LAMPIRAN_WAJIB');
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'izin',
      tanggalMulai: '2026-01-05',
      tanggalSelesai: '2026-01-05',
      alasan: 'Ada keperluan keluarga',
      lampiranNama: 'surat izin.pdf',
      lampiranMime: 'application/pdf',
      lampiranBase64: letterBase64(),
    }, employee.token));
    expect(created.status).toBe('menunggu_kepala');
    const request = env.store.list<any>('Pengajuan')[0];
    expect(request.lampiranId).toMatch(/^file_/);
    expect(env.drive.files.get(request.lampiranId)?.folder).toBe('surat');

    const mine = ok<any>(callApi(env, 'requests.list', {}, employee.token)).pengajuan[0];
    expect(mine.lampiran).toMatchObject({ nama: 'surat izin.pdf', mime: 'application/pdf', dihapus: false });
    const ownerFile = ok<any>(callApi(env, 'files.get', { id: mine.lampiran.id }, employee.token));
    expect(ownerFile.file.base64).toBe(letterBase64());
    ok(callApi(env, 'files.get', { id: mine.lampiran.id }, adminToken));
    const other = createEmployee(env, adminToken, { username: 'lain', nama: 'Karyawan Lain' });
    expectError(callApi(env, 'files.get', { id: mine.lampiran.id }, other.token), 'AKSES_DITOLAK');
    expectError(
      callApi(env, 'requests.create', {
        jenis: 'izin',
        tanggalMulai: '2026-01-05',
        tanggalSelesai: '2026-01-05',
        alasan: 'Pengajuan ganda',
        lampiranNama: 'surat.pdf',
        lampiranMime: 'application/pdf',
        lampiranBase64: letterBase64(),
      }, employee.token),
      'PENGAJUAN_BERTUMPANG',
    );
    const approved = ok<any>(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    expect(approved.pengajuan.status).toBe('disetujui');
    const schedule = env.store.list<any>('Jadwal').find((row) => row.id === mine.jadwalSaya?.id || row.userId === employee.id);
    expect(schedule.status).toBe('izin');
    expect(env.store.list<any>('Absensi')[0].status).toBe('izin');
  });

  it('sakit dan izin menolak pengajuan pada rentang tanpa hari kerja terjadwal', () => {
    expectError(callApi(env, 'requests.create', {
      jenis: 'sakit',
      tanggalMulai: '2026-01-04',
      tanggalSelesai: '2026-01-04',
      alasan: 'Demam tinggi',
      lampiranNama: 'surat sakit.pdf',
      lampiranMime: 'application/pdf',
      lampiranBase64: letterBase64(),
    }, employee.token), 'TIDAK_ADA_HARI_KERJA');
    expect(env.drive.files.size).toBe(0);
  });

  it('tukar shift harus disetujui rekan lebih dahulu, lalu Kepala klinik, baru jadwal bertukar', () => {
    const rekan = createEmployee(env, adminToken, { username: 'dewi', nama: 'Dewi Lestari' });
    const jadwalA = addSchedule(env, adminToken, employee.id, '2026-01-05', 'shift_pagi');
    const jadwalB = addSchedule(env, adminToken, rekan.id, '2026-01-05', 'shift_sore');
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'tukar',
      jadwalSayaId: jadwalA.id,
      jadwalRekanId: jadwalB.id,
      alasan: 'Sudah sepakat tukar jadwal',
    }, employee.token));
    expect(created.status).toBe('menunggu_rekan');
    const requestId = created.id;

    const peerView = ok<any>(callApi(env, 'requests.list', {}, rekan.token)).pengajuan[0];
    expect(peerView.tahapSaya).toBe('rekan');
    expect(peerView.bisaSetujui).toBe(true);
    expectError(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, adminToken), 'AKSES_DITOLAK');
    const peerApproved = ok<any>(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, rekan.token));
    expect(peerApproved.pengajuan.status).toBe('menunggu_kepala');

    const headView = ok<any>(callApi(env, 'requests.list', {}, adminToken)).pengajuan.find((item: any) => item.id === requestId);
    expect(headView.tahapSaya).toBe('kepala');
    expectError(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, rekan.token), 'AKSES_DITOLAK');

    env.clock.set(at('2026-01-05', '07:01'));
    expectError(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui' }, adminToken), 'SHIFT_SUDAH_DIMULAI');
    expect(env.store.list<any>('Jadwal').find((row) => row.id === jadwalA.id).userId).toBe(employee.id);
    env.clock.set(at('2026-01-05', '06:30'));

    const approved = ok<any>(callApi(env, 'requests.decide', { id: requestId, aksi: 'setujui', catatan: 'Silakan bertukar.' }, adminToken));
    expect(approved.pengajuan.status).toBe('disetujui');
    const after = env.store.list<any>('Jadwal');
    expect(after.find((row) => row.id === jadwalA.id)).toMatchObject({ userId: rekan.id, shiftNama: 'Pagi' });
    expect(after.find((row) => row.id === jadwalB.id)).toMatchObject({ userId: employee.id, shiftNama: 'Sore' });
    expect(env.store.list<any>('Jadwal').every((row) => row.pengajuanId === requestId)).toBe(true);
  });

  it('koreksi lupa absen yang disetujui mengisi jam yang hilang dan menghitung ulang lembur', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    env.clock.set(at('2026-01-05', '15:00'));
    expectError(callApi(env, 'requests.create', {
      jenis: 'koreksi',
      tanggal: '2026-01-05',
      jamMasuk: '07:05',
      jamPulang: '19:00',
      alasan: 'Lupa absen pulang',
    }, employee.token), 'VALIDASI');
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'koreksi',
      tanggal: '2026-01-05',
      jamMasuk: '07:05',
      jamPulang: '14:20',
      alasan: 'Lupa menekan tombol absen',
    }, employee.token));
    expect(created.status).toBe('menunggu_kepala');
    const approved = ok<any>(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    expect(approved.pengajuan.status).toBe('disetujui');
    const row = env.store.list<any>('Absensi')[0];
    expect(row).toMatchObject({ status: 'hadir', sumber: 'koreksi', masukPada: at('2026-01-05', '07:05'), pulangPada: at('2026-01-05', '14:20') });
    const history = ok<any>(callApi(env, 'attendance.history', { bulan: '2026-01' }, employee.token));
    const day = history.karyawan.hari.find((item: any) => item.tanggal === '2026-01-05');
    expect(day).toMatchObject({ hadir: true, terlambat: false, menitTerlambat: 0, lembur: true, menitLembur: 20 });
    expectError(callApi(env, 'requests.create', {
      jenis: 'koreksi',
      tanggal: '2026-01-05',
      jamMasuk: '07:05',
      alasan: 'Mengulang koreksi',
    }, employee.token), 'DATA_SUDAH_ADA');
  });

  it('koreksi menerima hanya jam pulang bila jam masuk sudah tercatat', () => {
    addSchedule(env, adminToken, employee.id, '2026-01-05');
    env.store.insert('Absensi', {
      id: 'abs_sudah_masuk',
      jadwalId: env.store.list<any>('Jadwal')[0].id,
      userId: employee.id,
      tanggal: '2026-01-05',
      status: 'hadir',
      masukPada: at('2026-01-05', '07:02'),
      pulangPada: 0,
      fotoMasukId: '',
      fotoPulangId: '',
      lokasiMasukId: '',
      lokasiPulangId: '',
      jarakMasuk: 0,
      jarakPulang: 0,
      qrMasuk: '',
      qrPulang: '',
      fotoMasukDihapus: 0,
      fotoPulangDihapus: 0,
      sumber: 'selfie',
      catatan: '',
      dibuatPada: at('2026-01-05', '07:02'),
      diperbaruiPada: at('2026-01-05', '07:02'),
    });
    env.clock.set(at('2026-01-05', '15:10'));
    const created = ok<any>(callApi(env, 'requests.create', {
      jenis: 'koreksi',
      tanggal: '2026-01-05',
      jamPulang: '14:05',
      alasan: 'Lupa absen pulang',
    }, employee.token));
    ok(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken));
    const row = env.store.list<any>('Absensi')[0];
    expect(row.masukPada).toBe(at('2026-01-05', '07:02'));
    expect(row.pulangPada).toBe(at('2026-01-05', '14:05'));
    expect(row.sumber).toBe('selfie');
  });

  it('pemohon dapat membatalkan pengajuan yang masih menunggu; keputusan tidak bisa diulang', () => {
    const schedule = addSchedule(env, adminToken, employee.id, '2026-01-05');
    const created = ok<any>(createLeave({ tanggalSelesai: '2026-01-05' }));
    expectError(callApi(env, 'schedules.delete', { id: schedule.id }, adminToken), 'JADWAL_TERKUNCI');
    const cancelled = ok<any>(callApi(env, 'requests.cancel', { id: created.id }, employee.token));
    expect(cancelled.pengajuan.status).toBe('dibatalkan');
    expectError(callApi(env, 'requests.decide', { id: created.id, aksi: 'setujui' }, adminToken), 'SUDAH_DIPUTUSKAN');
    ok(callApi(env, 'schedules.delete', { id: schedule.id }, adminToken));
  });

  it('Admin dan Kepala klinik dikecualikan dari jadwal dan kewajiban absensi', () => {
    const head = createEmployee(env, adminToken, { username: 'kepala', nama: 'Kepala Klinik', peran: ['kepala'] });
    expectError(
      callApi(env, 'schedules.save', { userId: head.id, tanggal: '2026-01-06', shiftId: 'shift_pagi' }, adminToken),
      'TIDAK_WAJIB_ABSEN',
    );
    const home = ok<any>(callApi(env, 'attendance.home', {}, head.token));
    expect(home).toMatchObject({ wajibAbsen: false, aksiUtama: null, bisaMasuk: false, bisaPulang: false });
    expect(home.pesanAksi).toMatch(/tidak diwajibkan/i);
    expectError(
      callApi(env, 'attendance.prepare', { jenis: 'masuk', lintang: 0, bujur: 0 }, head.token),
      'TIDAK_WAJIB_ABSEN',
    );
  });
});
