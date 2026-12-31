import type { Attendance, Schedule, User } from '../models';
import { fail } from '../errors';
import {
  addDaysDate,
  localDate,
  localDateTimeToEpoch,
  monthLabel,
} from '../time';
import {
  dateValue,
  monthValue,
  optionalString,
  requiredString,
  timeValue,
} from '../validation';
import type { AuthContext } from './auth';
import type { CoreBase } from './base';
import { isAttendanceExempt } from './base';
import { buildEmployeeMonthly } from './reports';

export function listAdminAttendance(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const bulan = monthValue(payload.bulan);
  const settings = core.getSettings();
  const today = localDate(core.now(), settings.zonaWaktu);
  const users = core.d.store
    .list<User>('Pengguna')
    .filter((user) => !isAttendanceExempt(user))
    .map((user) => ({
      id: user.id,
      nama: user.nama,
      username: user.username,
      aktif: user.aktif,
    }))
    .sort((a, b) => Number(b.aktif) - Number(a.aktif) || a.nama.localeCompare(b.nama, 'id'));
  if (users.length === 0) fail('TIDAK_ADA_PENGGUNA', 'Belum ada pengguna yang dapat dikelola.');
  const requestedUserId = typeof payload.userId === 'string' && payload.userId ? payload.userId : '';
  const selected = requestedUserId
    ? users.find((user) => user.id === requestedUserId)
    : users.find((user) => user.aktif) || users[0];
  if (!selected) fail('TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan.');
  const user = core.findUserById(selected.id);
  if (!user) fail('TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan.');
  const report = buildEmployeeMonthly(core, user, bulan);
  const scheduleIds = new Set(report.karyawan.hari.map((day) => day.jadwalId).filter(Boolean));
  const attendanceBySchedule = new Map(
    core.d.store
      .list<Attendance>('Absensi')
      .filter((row) => row.userId === user.id && scheduleIds.has(row.jadwalId))
      .map((row) => [row.jadwalId, row]),
  );
  const hari = report.karyawan.hari.map((day) => {
    const row = day.jadwalId ? attendanceBySchedule.get(day.jadwalId) : undefined;
    return {
      ...day,
      absensiId: row?.id || '',
      absensiSumber: row?.sumber || '',
      absensiStatus: row?.status || '',
      absensiCatatan: row?.catatan || '',
    };
  });
  return {
    bulan,
    labelBulan: monthLabel(bulan),
    zonaWaktu: settings.zonaWaktu,
    hariIni: today,
    pengguna: users,
    userId: user.id,
    hari,
  };
}

export function saveAdminAttendance(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const userId = requiredString(payload.userId, 'userId', 'Karyawan');
  const tanggal = dateValue(payload.tanggal, 'tanggal', 'Tanggal absensi');
  if (tanggal > today) {
    fail('VALIDASI', 'Absensi tidak dapat ditambahkan untuk tanggal yang belum terjadi.');
  }
  const user = core.findUserById(userId);
  if (!user) fail('TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan.');
  if (isAttendanceExempt(user)) {
    fail('TIDAK_WAJIB_ABSEN', 'Admin dan Kepala klinik tidak diwajibkan melakukan absensi.');
  }
  const schedule = core.d.store
    .list<Schedule>('Jadwal')
    .find((row) => row.userId === userId && row.tanggal === tanggal);
  if (!schedule) {
    fail(
      'TIDAK_ADA_JADWAL',
      'Belum ada jadwal untuk karyawan pada tanggal tersebut. Tambahkan jadwal terlebih dahulu di menu Atur jadwal.',
    );
  }
  if (schedule.status !== 'kerja') {
    fail(
      'ABSENSI_TERKUNCI',
      'Tanggal ini tercatat cuti, izin, atau sakit. Kelola melalui persetujuan pengajuan, bukan absensi manual.',
    );
  }
  const existing = core.getAttendanceForSchedule(schedule.id);
  if (existing && existing.status !== 'hadir') {
    fail('ABSENSI_TERKUNCI', 'Absensi tanggal ini berasal dari pengajuan yang disetujui dan tidak dapat diubah dari sini.');
  }
  const masukJam = timeValue(
    typeof payload.masuk === 'string' ? payload.masuk.trim() : '',
    'masuk',
    'Jam masuk',
  );
  const pulangJamRaw = typeof payload.pulang === 'string' ? payload.pulang.trim() : '';
  const pulangJam = pulangJamRaw ? timeValue(pulangJamRaw, 'pulang', 'Jam pulang') : '';
  const masukPada = localDateTimeToEpoch(tanggal, masukJam, tz);
  if (masukPada > now) {
    fail('VALIDASI', 'Jam masuk tidak boleh melewati waktu sekarang.');
  }
  let pulangPada = 0;
  if (pulangJam) {
    pulangPada = localDateTimeToEpoch(tanggal, pulangJam, tz);
    if (pulangPada <= masukPada) {
      pulangPada = localDateTimeToEpoch(addDaysDate(tanggal, 1), pulangJam, tz);
    }
    if (pulangPada > now) {
      fail('VALIDASI', 'Jam pulang tidak boleh melewati waktu sekarang.');
    }
  }
  const catatan = optionalString(payload.catatan, 'catatan', 'Catatan', 500);
  let attendanceId: string;
  if (existing) {
    core.d.store.update('Absensi', existing.id, {
      masukPada,
      pulangPada,
      catatan,
      diperbaruiPada: now,
    });
    attendanceId = existing.id;
  } else {
    attendanceId = core.makeId('abs');
    const row: Attendance = {
      id: attendanceId,
      jadwalId: schedule.id,
      userId,
      tanggal,
      status: 'hadir',
      masukPada,
      pulangPada,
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
      sumber: 'admin',
      catatan,
      dibuatPada: now,
      diperbaruiPada: now,
    };
    core.d.store.insert('Absensi', row as unknown as Record<string, unknown>);
  }
  core.audit(auth.actor.id, existing ? 'UBAH_ABSENSI_ADMIN' : 'TAMBAH_ABSENSI_ADMIN', 'Absensi', attendanceId, {
    userId,
    tanggal,
    masukJam,
    pulangJam,
  });
  return {
    id: attendanceId,
    pesan: existing
      ? 'Data absensi berhasil diperbarui oleh Admin.'
      : 'Absensi berhasil ditambahkan oleh Admin.',
  };
}

export function deleteAdminAttendance(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID absensi');
  const attendance = core.d.store.list<Attendance>('Absensi').find((row) => row.id === id);
  if (!attendance) fail('TIDAK_DITEMUKAN', 'Data absensi tidak ditemukan.');
  if (attendance.status !== 'hadir') {
    fail('ABSENSI_TERKUNCI', 'Absensi cuti, izin, atau sakit berasal dari pengajuan dan tidak dapat dihapus dari menu ini.');
  }
  core.d.store.remove('Absensi', attendance.id);
  for (const fileId of [attendance.fotoMasukId, attendance.fotoPulangId]) {
    if (fileId) core.d.drive.deleteFile(fileId);
  }
  core.audit(auth.actor.id, 'HAPUS_ABSENSI_ADMIN', 'Absensi', attendance.id, {
    userId: attendance.userId,
    tanggal: attendance.tanggal,
    sumber: attendance.sumber,
  });
  return { pesan: 'Data absensi berhasil dihapus oleh Admin.' };
}
