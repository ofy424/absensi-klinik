import {
  SETTING_LIMITS,
  type Holiday,
  type Location,
  type PrintQr,
  type Schedule,
  type Settings,
  type Shift,
  type User,
} from '../models';
import { fail } from '../errors';
import { isAttendanceExempt } from './base';
import { effectiveUserShift } from './auto-schedule';
import { addDaysDate, daysBetweenInclusive, localDate, scheduleBounds, TIMEZONE_OPTIONS, weekdayOf } from '../time';
import {
  attendanceMethodValue,
  booleanValue,
  dateValue,
  isObject,
  monthValue,
  optionalString,
  requiredNumber,
  requiredString,
  timeValue,
  timezoneValue,
} from '../validation';
import type { AuthContext } from './auth';
import type { CoreBase } from './base';
import { secureEqual } from '../security';

// ---------------------------------------------------------------------------
// Pengaturan
// ---------------------------------------------------------------------------

export function getSettingsAdmin(core: CoreBase, auth: AuthContext) {
  core.requireAdmin(auth.actor);
  return {
    pengaturan: core.getSettings(true),
    opsiZonaWaktu: TIMEZONE_OPTIONS,
    batas: SETTING_LIMITS,
  };
}

export function updateSettings(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  if (!isObject(payload)) fail('VALIDASI', 'Format pengaturan tidak valid.');
  const current = core.getSettings(true);
  const next: Settings = { ...current };
  if ('namaKlinik' in payload) {
    next.namaKlinik = requiredString(payload.namaKlinik, 'namaKlinik', 'Nama klinik', { min: 2, max: 80 });
  }
  if ('urlPublik' in payload) {
    const raw = optionalString(payload.urlPublik, 'urlPublik', 'URL publik aplikasi', 220).replace(/\/+$/, '');
    if (raw && !/^https:\/\/[^\s]+$/i.test(raw)) {
      fail('VALIDASI', 'URL publik harus diawali https:// dan tidak mengandung spasi.', {
        urlPublik: 'Gunakan alamat https://…',
      });
    }
    next.urlPublik = raw;
  }
  if ('zonaWaktu' in payload) next.zonaWaktu = timezoneValue(payload.zonaWaktu);
  if ('metodeAbsensi' in payload) next.metodeAbsensi = attendanceMethodValue(payload.metodeAbsensi);
  const labels: Record<string, string> = {
    qrRotasiDetik: 'Rotasi QR layar (detik)',
    jendelaMasukSebelumMenit: 'Jendela absen masuk sebelum shift (menit)',
    jendelaPulangSetelahMenit: 'Jendela absen pulang setelah shift (menit)',
    sesiJam: 'Masa berlaku sesi (jam)',
    maksGagalLogin: 'Maksimum PIN salah',
    kunciMenit: 'Lama kunci akun (menit)',
    pengingatMasukMenit: 'Pengingat masuk sebelum shift (menit)',
    pengingatPulangMenit: 'Pengingat pulang sebelum shift berakhir (menit)',
    retensiBulan: 'Retensi file Drive (bulan)',
  };
  for (const key of Object.keys(SETTING_LIMITS) as (keyof typeof SETTING_LIMITS)[]) {
    if (!(key in payload)) continue;
    const limits = SETTING_LIMITS[key];
    const value = requiredNumber(payload[key], key, labels[key] || key, {
      min: limits.min,
      max: limits.max,
      integer: true,
    });
    (next as unknown as Record<string, unknown>)[key] = value;
  }
  const rows = core.d.store.list<{ id: string; nilai: unknown }>('Pengaturan');
  for (const key of Object.keys(next) as (keyof Settings)[]) {
    if (current[key] === next[key]) continue;
    const existing = rows.find((row) => row.id === key);
    if (existing) core.d.store.update('Pengaturan', key, { nilai: next[key] });
    else core.d.store.insert('Pengaturan', { id: key, nilai: next[key] });
  }
  core.getSettings(true);
  core.audit(auth.actor.id, 'UBAH_PENGATURAN', 'Pengaturan', 'umum', { ...next });
  return { pengaturan: next, pesan: 'Pengaturan berhasil disimpan.' };
}

// ---------------------------------------------------------------------------
// Shift
// ---------------------------------------------------------------------------

export function listShifts(core: CoreBase, auth: AuthContext) {
  core.requireAdmin(auth.actor);
  return {
    shift: core.d.store
      .list<Shift>('Shift')
      .map((row) => ({ ...row }))
      .sort((a, b) => Number(b.aktif) - Number(a.aktif) || a.jamMasuk.localeCompare(b.jamMasuk)),
  };
}

export function saveShift(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const id = typeof payload.id === 'string' && payload.id ? payload.id : '';
  const rows = core.d.store.list<Shift>('Shift');
  const existing = id ? rows.find((row) => row.id === id) : undefined;
  if (id && !existing) fail('TIDAK_DITEMUKAN', 'Shift tidak ditemukan.');
  const nama = requiredString(payload.nama, 'nama', 'Nama shift', { min: 2, max: 40 });
  const jamMasuk = timeValue(payload.jamMasuk, 'jamMasuk', 'Jam masuk');
  const jamPulang = timeValue(payload.jamPulang, 'jamPulang', 'Jam pulang');
  if (jamMasuk === jamPulang) {
    fail('VALIDASI', 'Jam masuk dan jam pulang tidak boleh sama.', {
      jamPulang: 'Pilih jam pulang yang berbeda.',
    });
  }
  if (rows.some((row) => row.id !== id && row.nama.toLowerCase() === nama.toLowerCase())) {
    fail('NAMA_SHIFT_DIPAKAI', 'Nama shift sudah digunakan.', { nama: 'Nama shift sudah digunakan.' });
  }
  const toleransi = requiredNumber(payload.toleransiTerlambat ?? 10, 'toleransiTerlambat', 'Toleransi terlambat', {
    min: 0,
    max: 120,
    integer: true,
  });
  const aktif = payload.aktif === undefined ? (existing?.aktif ?? true) : booleanValue(payload.aktif, true);
  let saved: Shift;
  if (existing) {
    core.d.store.update('Shift', existing.id, {
      nama,
      jamMasuk,
      jamPulang,
      toleransiTerlambat: toleransi,
      aktif,
      diperbaruiPada: now,
    });
    saved = { ...existing, nama, jamMasuk, jamPulang, toleransiTerlambat: toleransi, aktif, diperbaruiPada: now };
  } else {
    saved = {
      id: core.makeId('shift'),
      nama,
      jamMasuk,
      jamPulang,
      toleransiTerlambat: toleransi,
      aktif,
      dibuatPada: now,
      diperbaruiPada: now,
    };
    core.d.store.insert('Shift', saved as unknown as Record<string, unknown>);
  }
  core.audit(auth.actor.id, existing ? 'UBAH_SHIFT' : 'TAMBAH_SHIFT', 'Shift', saved.id, saved as unknown as Record<string, unknown>);
  return {
    shift: saved,
    pesan: existing
      ? 'Shift diperbarui. Perubahan jam hanya berlaku untuk jadwal baru; jadwal lama tetap memakai snapshot semula.'
      : 'Shift berhasil ditambahkan.',
  };
}

export function deleteShift(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID shift');
  const shifts = core.d.store.list<Shift>('Shift');
  const existing = shifts.find((row) => row.id === id);
  if (!existing) fail('TIDAK_DITEMUKAN', 'Shift tidak ditemukan.');
  const assigned = core.d.store
    .list<User>('Pengguna')
    .filter((user) => user.aktif && !isAttendanceExempt(user))
    .filter((user) => effectiveUserShift(user, shifts)?.id === id);
  if (assigned.length > 0) {
    fail(
      'SHIFT_DIPAKAI_KARYAWAN',
      `Shift ${existing.nama} masih dipakai sebagai jenis shift ${assigned.map((user) => user.nama).join(', ')}. Pindahkan jenis shift karyawan tersebut terlebih dahulu.`,
    );
  }
  core.d.store.remove('Shift', id);
  core.audit(auth.actor.id, 'HAPUS_SHIFT', 'Shift', id, {
    nama: existing.nama,
    jamMasuk: existing.jamMasuk,
    jamPulang: existing.jamPulang,
  });
  return {
    pesan: `Shift ${existing.nama} berhasil dihapus. Jadwal yang sudah dibuat tetap memakai jam shift saat jadwal dibuat.`,
  };
}

// ---------------------------------------------------------------------------
// Jadwal dan hari libur
// ---------------------------------------------------------------------------

export function listSchedules(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const bulan = monthValue(payload.bulan);
  const scope = payload.scope === 'all' ? 'all' : 'mine';
  if (scope === 'all') core.requireAdmin(auth.actor);
  const rows = core.d.store
    .list<Schedule>('Jadwal')
    .filter(
      (row) =>
        row.tanggal.slice(0, 7) === bulan && (scope === 'all' || row.userId === auth.actor.id),
    )
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.jamMasuk.localeCompare(b.jamMasuk));
  const hariLibur = core.d.store
    .list<Holiday>('HariLibur')
    .filter((row) => row.tanggal.slice(0, 7) === bulan)
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  const result: Record<string, unknown> = { bulan, scope, jadwal: rows, hariLibur };
  if (scope === 'all') {
    result.pengguna = core.d.store.list<User>('Pengguna').map((user) => ({
      id: user.id,
      nama: user.nama,
      username: user.username,
      aktif: user.aktif,
    }));
  }
  return result;
}

function overlapsOtherSchedule(
  rows: Schedule[],
  userId: string,
  tanggal: string,
  jamMasuk: string,
  jamPulang: string,
  excludeId: string,
  tz: Settings['zonaWaktu'],
): boolean {
  const candidate = scheduleBounds({ tanggal, jamMasuk, jamPulang }, tz);
  const from = addDaysDate(tanggal, -1);
  const to = addDaysDate(tanggal, 1);
  for (const row of rows) {
    if (row.userId !== userId || row.id === excludeId) continue;
    if (row.tanggal < from || row.tanggal > to) continue;
    const other = scheduleBounds(row, tz);
    if (candidate.mulai < other.selesai && other.mulai < candidate.selesai) return true;
  }
  return false;
}

function assertScheduleEditable(
  core: CoreBase,
  schedule: Schedule,
  attendanceRows: { jadwalId: string }[],
  pendingRequests: ReturnType<CoreBase['pendingRequests']>,
): void {
  if (schedule.status !== 'kerja') {
    fail(
      'JADWAL_TERKUNCI',
      'Jadwal ini sudah terkait cuti, izin, atau sakit yang disetujui dan tidak dapat diubah dari menu jadwal.',
    );
  }
  if (attendanceRows.some((row) => row.jadwalId === schedule.id)) {
    fail('JADWAL_TERKUNCI', 'Jadwal sudah memiliki data absensi sehingga tidak dapat diubah atau dihapus.');
  }
  if (core.hasPendingRequestForSchedule(schedule, pendingRequests)) {
    fail('JADWAL_TERKUNCI', 'Jadwal sedang dipakai pengajuan yang belum diputuskan. Selesaikan pengajuan terlebih dahulu.');
  }
}

export function saveSchedule(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const settings = core.getSettings();
  const now = core.now();
  const id = typeof payload.id === 'string' && payload.id ? payload.id : '';
  const tanggal = dateValue(payload.tanggal, 'tanggal', 'Tanggal');
  const userId = requiredString(payload.userId, 'userId', 'Karyawan');
  const shiftId = requiredString(payload.shiftId, 'shiftId', 'Shift');
  const users = core.d.store.list<User>('Pengguna');
  const user = core.findUserById(userId, users);
  if (!user) fail('TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan.');
  if (!user.aktif) fail('KARYAWAN_NONAKTIF', 'Karyawan yang dinonaktifkan tidak dapat dijadwalkan.');
  if (isAttendanceExempt(user)) {
    fail('TIDAK_WAJIB_ABSEN', 'Admin dan Kepala klinik tidak diwajibkan melakukan absensi sehingga tidak perlu dijadwalkan.');
  }
  const shift = core.d.store.list<Shift>('Shift').find((row) => row.id === shiftId);
  if (!shift) fail('TIDAK_DITEMUKAN', 'Shift tidak ditemukan.');
  if (!shift.aktif) fail('SHIFT_NONAKTIF', 'Shift yang dinonaktifkan tidak dapat dipakai untuk jadwal baru.');
  const holidays = core.getHolidayMap();
  const holiday = holidays.get(tanggal);
  if (holiday) {
    fail('HARI_LIBUR', `${tanggal} adalah hari libur (${holiday.nama}) dan tidak dapat dijadwalkan.`);
  }
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const attendance = core.d.store.list<{ jadwalId: string }>('Absensi');
  const pending = core.pendingRequests();
  const existing = id ? schedules.find((row) => row.id === id) : undefined;
  if (id && !existing) fail('TIDAK_DITEMUKAN', 'Jadwal tidak ditemukan.');
  if (existing) {
    assertScheduleEditable(core, existing, attendance, pending);
  }
  const conflict = schedules.find((row) => row.id !== id && row.userId === userId && row.tanggal === tanggal);
  if (conflict) {
    fail('JADWAL_SUDAH_ADA', 'Karyawan ini sudah memiliki jadwal pada tanggal tersebut.');
  }
  if (
    overlapsOtherSchedule(schedules, userId, tanggal, shift.jamMasuk, shift.jamPulang, id, settings.zonaWaktu)
  ) {
    fail('JADWAL_BERTABRAKAN', 'Jadwal bertabrakan dengan shift lain milik karyawan tersebut.');
  }
  const snapshot = {
    tanggal,
    userId,
    shiftId: shift.id,
    shiftNama: shift.nama,
    jamMasuk: shift.jamMasuk,
    jamPulang: shift.jamPulang,
    toleransiTerlambat: shift.toleransiTerlambat,
    status: 'kerja' as const,
    pengajuanId: '',
    diperbaruiPada: now,
  };
  let saved: Schedule;
  if (existing) {
    core.d.store.update('Jadwal', existing.id, snapshot);
    saved = { ...existing, ...snapshot };
  } else {
    saved = {
      id: core.makeId('jdw'),
      ...snapshot,
      dibuatPada: now,
    };
    core.d.store.insert('Jadwal', saved as unknown as Record<string, unknown>);
  }
  core.audit(auth.actor.id, existing ? 'UBAH_JADWAL' : 'TAMBAH_JADWAL', 'Jadwal', saved.id, snapshot);
  setUserScheduleException(core, userId, tanggal, false);
  return { jadwal: saved, pesan: existing ? 'Jadwal berhasil diperbarui.' : 'Jadwal berhasil ditambahkan.' };
}

function setUserScheduleException(
  core: CoreBase,
  userId: string,
  tanggal: string,
  excluded: boolean,
): void {
  const user = core.findUserById(userId);
  if (!user) return;
  const current = Array.isArray(user.tanggalDikecualikan)
    ? user.tanggalDikecualikan.filter((value): value is string => typeof value === 'string')
    : [];
  const next = excluded
    ? [...new Set([...current, tanggal])].sort()
    : current.filter((value) => value !== tanggal);
  if (
    next.length === current.length &&
    next.every((value, index) => value === current[index]) &&
    Array.isArray(user.tanggalDikecualikan)
  ) {
    return;
  }
  core.d.store.update('Pengguna', userId, { tanggalDikecualikan: next });
}

export function bulkSchedules(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const settings = core.getSettings();
  const now = core.now();
  const mulai = dateValue(payload.tanggalMulai, 'tanggalMulai', 'Tanggal mulai');
  const selesai = dateValue(payload.tanggalSelesai, 'tanggalSelesai', 'Tanggal selesai');
  if (selesai < mulai) fail('VALIDASI', 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
  const totalDays = daysBetweenInclusive(mulai, selesai);
  if (totalDays > 62) fail('VALIDASI', 'Satu kali terapkan jadwal maksimal 62 hari.');
  if (!Array.isArray(payload.userIds) || payload.userIds.length === 0 || payload.userIds.length > 20) {
    fail('VALIDASI', 'Pilih minimal satu karyawan.');
  }
  const userIds = [...new Set(payload.userIds.map((id) => String(id)))];
  const users = core.d.store.list<User>('Pengguna');
  for (const userId of userIds) {
    const user = core.findUserById(userId, users);
  if (!user) fail('VALIDASI', 'Ada karyawan yang tidak ditemukan.');
  if (!user.aktif) fail('KARYAWAN_NONAKTIF', `Karyawan ${user.nama} sedang nonaktif dan tidak dapat dijadwalkan.`);
  if (isAttendanceExempt(user)) {
    fail('TIDAK_WAJIB_ABSEN', `Admin/Kepala klinik ${user.nama} tidak diwajibkan melakukan absensi sehingga tidak perlu dijadwalkan.`);
  }
  }
  const shiftId = requiredString(payload.shiftId, 'shiftId', 'Shift');
  const shift = core.d.store.list<Shift>('Shift').find((row) => row.id === shiftId);
  if (!shift) fail('TIDAK_DITEMUKAN', 'Shift tidak ditemukan.');
  if (!shift.aktif) fail('SHIFT_NONAKTIF', 'Shift yang dinonaktifkan tidak dapat dipakai untuk jadwal baru.');
  let weekdays: number[] | null = null;
  if (payload.hariDalamMinggu !== undefined) {
    if (!Array.isArray(payload.hariDalamMinggu) || payload.hariDalamMinggu.length === 0) {
      fail('VALIDASI', 'Pilih minimal satu hari dalam minggu.');
    }
    weekdays = [...new Set(payload.hariDalamMinggu.map((value) => Number(value)))];
    if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
      fail('VALIDASI', 'Hari dalam minggu tidak valid.');
    }
  }
  const holidays = core.getHolidayMap();
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const attendance = core.d.store.list<{ jadwalId: string }>('Absensi');
  const pending = core.pendingRequests();
  let dibuat = 0;
  let diperbarui = 0;
  const clearedExceptions = new Map<string, Set<string>>();
  const dilewati: { tanggal: string; userId: string; nama: string; alasan: string }[] = [];
  const userName = (userId: string) => users.find((user) => user.id === userId)?.nama || '-';
  for (let offset = 0; offset < totalDays; offset += 1) {
    const tanggal = addDaysDate(mulai, offset);
    if (weekdays && !weekdays.includes(weekdayOf(tanggal))) continue;
    const holiday = holidays.get(tanggal);
    if (holiday) {
      for (const userId of userIds) {
        dilewati.push({ tanggal, userId, nama: userName(userId), alasan: `Hari libur: ${holiday.nama}` });
      }
      continue;
    }
    for (const userId of userIds) {
      const existingIndex = schedules.findIndex((row) => row.userId === userId && row.tanggal === tanggal);
      const existing = existingIndex >= 0 ? schedules[existingIndex] : undefined;
      if (existing) {
        if (existing.status !== 'kerja') {
          dilewati.push({ tanggal, userId, nama: userName(userId), alasan: 'Sudah ada cuti/izin/sakit' });
          continue;
        }
        if (attendance.some((row) => row.jadwalId === existing.id)) {
          dilewati.push({ tanggal, userId, nama: userName(userId), alasan: 'Sudah ada absensi' });
          continue;
        }
        if (core.hasPendingRequestForSchedule(existing, pending)) {
          dilewati.push({ tanggal, userId, nama: userName(userId), alasan: 'Ada pengajuan yang belum diputuskan' });
          continue;
        }
      }
      if (
        overlapsOtherSchedule(
          schedules,
          userId,
          tanggal,
          shift.jamMasuk,
          shift.jamPulang,
          existing?.id || '',
          settings.zonaWaktu,
        )
      ) {
        dilewati.push({ tanggal, userId, nama: userName(userId), alasan: 'Bertabrakan dengan shift lain' });
        continue;
      }
      const snapshot = {
        tanggal,
        userId,
        shiftId: shift.id,
        shiftNama: shift.nama,
        jamMasuk: shift.jamMasuk,
        jamPulang: shift.jamPulang,
        toleransiTerlambat: shift.toleransiTerlambat,
        status: 'kerja' as const,
        pengajuanId: '',
        diperbaruiPada: now,
      };
      if (existing) {
        core.d.store.update('Jadwal', existing.id, snapshot);
        schedules[existingIndex] = { ...existing, ...snapshot };
        diperbarui += 1;
      } else {
        const created: Schedule = { id: core.makeId('jdw'), ...snapshot, dibuatPada: now };
        core.d.store.insert('Jadwal', created as unknown as Record<string, unknown>);
        schedules.push(created);
        dibuat += 1;
      }
      const dates = clearedExceptions.get(userId) || new Set<string>();
      dates.add(tanggal);
      clearedExceptions.set(userId, dates);
    }
  }
  for (const [userId, dates] of clearedExceptions) {
    const user = core.findUserById(userId);
    if (!user) continue;
    const current = Array.isArray(user.tanggalDikecualikan)
      ? user.tanggalDikecualikan.filter((value): value is string => typeof value === 'string')
      : [];
    const next = current.filter((value) => !dates.has(value));
    if (next.length !== current.length) {
      core.d.store.update('Pengguna', userId, { tanggalDikecualikan: next });
    }
  }
  core.audit(auth.actor.id, 'TERAPKAN_JADWAL', 'Jadwal', 'massal', {
    mulai,
    selesai,
    userIds,
    shiftId,
    dibuat,
    diperbarui,
    dilewati: dilewati.length,
  });
  const skippedMessage =
    dilewati.length > 0
      ? ` ${dilewati.length} jadwal dilewati karena hari libur, sudah ada absensi, pengajuan, atau bentrok.`
      : '';
  return {
    dibuat,
    diperbarui,
    dilewati,
    pesan: `${dibuat} jadwal ditambahkan dan ${diperbarui} diperbarui.${skippedMessage}`,
  };
}

export function deleteSchedule(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID jadwal');
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const existing = schedules.find((row) => row.id === id);
  if (!existing) fail('TIDAK_DITEMUKAN', 'Jadwal tidak ditemukan.');
  assertScheduleEditable(
    core,
    existing,
    core.d.store.list<{ jadwalId: string }>('Absensi'),
    core.pendingRequests(),
  );
  const today = localDate(core.now(), core.getSettings().zonaWaktu);
  core.d.store.remove('Jadwal', id);
  if (existing.tanggal >= today) setUserScheduleException(core, existing.userId, existing.tanggal, true);
  core.audit(auth.actor.id, 'HAPUS_JADWAL', 'Jadwal', id, { ...existing });
  return { pesan: 'Jadwal berhasil dihapus.' };
}

export function listHolidays(core: CoreBase, _auth: AuthContext, payload: Record<string, unknown>) {
  const bulan = payload.bulan === undefined || payload.bulan === '' ? '' : monthValue(payload.bulan);
  return {
    hariLibur: core.d.store
      .list<Holiday>('HariLibur')
      .filter((row) => !bulan || row.tanggal.slice(0, 7) === bulan)
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal)),
  };
}

export function saveHoliday(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const id = typeof payload.id === 'string' && payload.id ? payload.id : '';
  const rows = core.d.store.list<Holiday>('HariLibur');
  const existing = id ? rows.find((row) => row.id === id) : undefined;
  if (id && !existing) fail('TIDAK_DITEMUKAN', 'Hari libur tidak ditemukan.');
  const tanggal = dateValue(payload.tanggal, 'tanggal', 'Tanggal libur');
  const nama = requiredString(payload.nama, 'nama', 'Nama hari libur', { min: 2, max: 80 });
  if (rows.some((row) => row.id !== id && row.tanggal === tanggal)) {
    fail('HARI_LIBUR_SUDAH_ADA', 'Tanggal tersebut sudah terdaftar sebagai hari libur.');
  }
  let saved: Holiday;
  if (existing) {
    core.d.store.update('HariLibur', existing.id, { tanggal, nama, diperbaruiPada: now });
    saved = { ...existing, tanggal, nama, diperbaruiPada: now };
  } else {
    saved = { id: core.makeId('libur'), tanggal, nama, dibuatPada: now, diperbaruiPada: now };
    core.d.store.insert('HariLibur', saved as unknown as Record<string, unknown>);
  }
  core.audit(auth.actor.id, existing ? 'UBAH_HARI_LIBUR' : 'TAMBAH_HARI_LIBUR', 'HariLibur', saved.id, { tanggal, nama });
  return {
    hariLibur: saved,
    pesan: 'Hari libur disimpan. Jadwal yang sudah ada pada tanggal tersebut tidak dihitung alpa.',
  };
}

export function deleteHoliday(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID hari libur');
  if (!core.d.store.list<Holiday>('HariLibur').some((row) => row.id === id)) {
    fail('TIDAK_DITEMUKAN', 'Hari libur tidak ditemukan.');
  }
  core.d.store.remove('HariLibur', id);
  core.audit(auth.actor.id, 'HAPUS_HARI_LIBUR', 'HariLibur', id, {});
  return { pesan: 'Hari libur dihapus.' };
}

// ---------------------------------------------------------------------------
// Lokasi
// ---------------------------------------------------------------------------

export function listLocations(core: CoreBase, auth: AuthContext) {
  core.requireAdmin(auth.actor);
  return {
    lokasi: core.d.store
      .list<Location>('Lokasi')
      .sort((a, b) => Number(b.aktif) - Number(a.aktif) || a.nama.localeCompare(b.nama, 'id')),
  };
}

export function saveLocation(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const id = typeof payload.id === 'string' && payload.id ? payload.id : '';
  const rows = core.d.store.list<Location>('Lokasi');
  const existing = id ? rows.find((row) => row.id === id) : undefined;
  if (id && !existing) fail('TIDAK_DITEMUKAN', 'Lokasi tidak ditemukan.');
  const nama = requiredString(payload.nama, 'nama', 'Nama lokasi', { min: 2, max: 80 });
  const alamat = optionalString(payload.alamat, 'alamat', 'Alamat', 250);
  const lintang = requiredNumber(payload.lintang, 'lintang', 'Lintang', { min: -90, max: 90, integer: false });
  const bujur = requiredNumber(payload.bujur, 'bujur', 'Bujur', { min: -180, max: 180, integer: false });
  const radiusMeter = requiredNumber(payload.radiusMeter ?? 100, 'radiusMeter', 'Radius GPS', {
    min: 20,
    max: 2000,
    integer: true,
  });
  const aktif = payload.aktif === undefined ? (existing?.aktif ?? true) : booleanValue(payload.aktif, true);
  let saved: Location;
  if (existing) {
    core.d.store.update('Lokasi', existing.id, { nama, alamat, lintang, bujur, radiusMeter, aktif, diperbaruiPada: now });
    saved = { ...existing, nama, alamat, lintang, bujur, radiusMeter, aktif, diperbaruiPada: now };
  } else {
    saved = {
      id: core.makeId('lok'),
      nama,
      alamat,
      lintang,
      bujur,
      radiusMeter,
      aktif,
      dibuatPada: now,
      diperbaruiPada: now,
    };
    core.d.store.insert('Lokasi', saved as unknown as Record<string, unknown>);
  }
  let qrCetakDinonaktifkan = 0;
  if (!aktif) {
    for (const qr of core.d.store.list<PrintQr>('QRCetak')) {
      if (qr.lokasiId === saved.id && qr.aktif) {
        core.d.store.update('QRCetak', qr.id, { aktif: false, diperbaruiPada: now });
        qrCetakDinonaktifkan += 1;
      }
    }
  }
  core.audit(auth.actor.id, existing ? 'UBAH_LOKASI' : 'TAMBAH_LOKASI', 'Lokasi', saved.id, {
    nama,
    lintang,
    bujur,
    radiusMeter,
    aktif,
  });
  return {
    lokasi: saved,
    qrCetakDinonaktifkan,
    pesan: aktif ? 'Lokasi berhasil disimpan.' : 'Lokasi dinonaktifkan. QR cetak terkait juga dinonaktifkan.',
  };
}

// ---------------------------------------------------------------------------
// QR layar dan QR cetak
// ---------------------------------------------------------------------------

function hmacQr(core: CoreBase, data: string): string {
  return core.d.crypto.hmacSha256Hex(data, core.d.qrSecret);
}

function printQrPayload(core: CoreBase, row: PrintQr): string {
  const data = `P1.${row.id}.${row.versi}`;
  return `${data}.${hmacQr(core, data)}`;
}

export function screenQrToken(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const settings = core.getSettings();
  const now = core.now();
  const lokasiId = requiredString(payload.lokasiId, 'lokasiId', 'Lokasi');
  const location = core.d.store.list<Location>('Lokasi').find((row) => row.id === lokasiId);
  if (!location) fail('TIDAK_DITEMUKAN', 'Lokasi tidak ditemukan.');
  if (!location.aktif) fail('LOKASI_NONAKTIF', 'Lokasi sedang nonaktif. Aktifkan lokasi terlebih dahulu.');
  const interval = settings.qrRotasiDetik;
  const periodMs = interval * 1000;
  const period = Math.floor(now / periodMs);
  const data = `S1.${location.id}.${period}.${interval}`;
  return {
    token: `${data}.${hmacQr(core, data)}`,
    waktuServer: now,
    berlakuSampai: (period + 1) * periodMs,
    intervalDetik: interval,
    lokasi: { id: location.id, nama: location.nama },
  };
}

function printQrView(core: CoreBase, row: PrintQr, locations: Location[]) {
  const location = locations.find((item) => item.id === row.lokasiId);
  return {
    ...row,
    lokasiNama: location?.nama || 'Lokasi tidak ditemukan',
    lokasiAktif: Boolean(location?.aktif),
    payload: row.aktif ? printQrPayload(core, row) : '',
  };
}

export function listPrintQr(core: CoreBase, auth: AuthContext) {
  core.requireAdmin(auth.actor);
  const locations = core.d.store.list<Location>('Lokasi');
  return {
    qr: core.d.store
      .list<PrintQr>('QRCetak')
      .map((row) => printQrView(core, row, locations))
      .sort((a, b) => Number(b.aktif) - Number(a.aktif) || a.lokasiNama.localeCompare(b.lokasiNama, 'id')),
  };
}

export function createPrintQr(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const lokasiId = requiredString(payload.lokasiId, 'lokasiId', 'Lokasi');
  const locations = core.d.store.list<Location>('Lokasi');
  const location = locations.find((row) => row.id === lokasiId);
  if (!location) fail('TIDAK_DITEMUKAN', 'Lokasi tidak ditemukan.');
  if (!location.aktif) fail('LOKASI_NONAKTIF', 'Lokasi sedang nonaktif.');
  const rows = core.d.store.list<PrintQr>('QRCetak');
  if (rows.some((row) => row.lokasiId === lokasiId && row.aktif)) {
    fail('QR_CETAK_SUDAH_ADA', 'Lokasi ini sudah memiliki QR cetak aktif. Gunakan Buat Ulang untuk menggantinya.');
  }
  const nama = payload.nama
    ? requiredString(payload.nama, 'nama', 'Nama QR cetak', { min: 2, max: 60 })
    : location.nama;
  const row: PrintQr = {
    id: core.makeId('qrc'),
    lokasiId,
    nama,
    versi: 1,
    aktif: true,
    dibuatPada: now,
    diperbaruiPada: now,
  };
  core.d.store.insert('QRCetak', row as unknown as Record<string, unknown>);
  core.audit(auth.actor.id, 'BUAT_QR_CETAK', 'QRCetak', row.id, { lokasiId, nama, versi: 1 });
  return { qr: printQrView(core, row, locations), pesan: 'QR cetak berhasil dibuat. Unduh atau cetak dari halaman ini.' };
}

export function regeneratePrintQr(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const id = requiredString(payload.id, 'id', 'ID QR cetak');
  const rows = core.d.store.list<PrintQr>('QRCetak');
  const existing = rows.find((row) => row.id === id);
  if (!existing) fail('TIDAK_DITEMUKAN', 'QR cetak tidak ditemukan.');
  const locations = core.d.store.list<Location>('Lokasi');
  const location = locations.find((row) => row.id === existing.lokasiId);
  if (!location?.aktif) fail('LOKASI_NONAKTIF', 'Aktifkan lokasi sebelum membuat ulang QR cetak.');
  const versi = Number(existing.versi || 1) + 1;
  core.d.store.update('QRCetak', id, { versi, aktif: true, diperbaruiPada: now });
  const saved = { ...existing, versi, aktif: true, diperbaruiPada: now };
  core.audit(auth.actor.id, 'BUAT_ULANG_QR_CETAK', 'QRCetak', id, { versi });
  return {
    qr: printQrView(core, saved, locations),
    pesan: 'QR cetak baru dibuat. QR cetak versi sebelumnya langsung tidak berlaku.',
  };
}

export function disablePrintQr(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID QR cetak');
  const existing = core.d.store.list<PrintQr>('QRCetak').find((row) => row.id === id);
  if (!existing) fail('TIDAK_DITEMUKAN', 'QR cetak tidak ditemukan.');
  core.d.store.update('QRCetak', id, { aktif: false, diperbaruiPada: core.now() });
  core.audit(auth.actor.id, 'NONAKTIFKAN_QR_CETAK', 'QRCetak', id, {});
  return { pesan: 'QR cetak dinonaktifkan.' };
}

export interface ResolvedQr {
  tipe: 'layar' | 'cetak';
  lokasiId: string;
}

export function resolveQrToken(
  core: CoreBase,
  token: unknown,
  settings: Settings,
  now: number,
): ResolvedQr {
  if (typeof token !== 'string' || !token) {
    fail('QR_TIDAK_DIKENAL', 'QR tidak dikenali. Pindai QR absensi-klinik yang terpasang di klinik.');
  }
  const parts = token.split('.');
  if (parts[0] === 'S1') {
    if (parts.length !== 5) fail('QR_TIDAK_VALID', 'QR layar tidak valid. Pindai ulang QR terbaru.');
    const [, lokasiId, periodRaw, intervalRaw, signature] = parts;
    const period = Number(periodRaw);
    const interval = Number(intervalRaw);
    if (!Number.isInteger(period) || !Number.isInteger(interval) || !lokasiId) {
      fail('QR_TIDAK_VALID', 'QR layar tidak valid. Pindai ulang QR terbaru.');
    }
    const data = `S1.${lokasiId}.${periodRaw}.${intervalRaw}`;
    if (!secureEqual(signature, hmacQr(core, data))) fail('QR_TIDAK_VALID', 'QR layar tidak valid.');
    if (interval !== settings.qrRotasiDetik) {
      fail('QR_KEDALUWARSA', 'QR sudah kedaluwarsa. Pindai ulang QR terbaru di layar klinik.');
    }
    const periodMs = interval * 1000;
    const current = Math.floor(now / periodMs);
    const grace = now - current * periodMs <= 3000;
    if (!(period === current || (period === current - 1 && grace))) {
      fail('QR_KEDALUWARSA', 'QR sudah kedaluwarsa. Pindai ulang QR terbaru di layar klinik.');
    }
    return { tipe: 'layar', lokasiId };
  }
  if (parts[0] === 'P1') {
    if (parts.length !== 4) fail('QR_TIDAK_VALID', 'QR cetak tidak valid.');
    const [, id, versiRaw, signature] = parts;
    const versi = Number(versiRaw);
    if (!id || !Number.isInteger(versi)) fail('QR_TIDAK_VALID', 'QR cetak tidak valid.');
    const data = `P1.${id}.${versiRaw}`;
    if (!secureEqual(signature, hmacQr(core, data))) fail('QR_TIDAK_VALID', 'QR cetak tidak valid.');
    const row = core.d.store.list<PrintQr>('QRCetak').find((item) => item.id === id);
    if (!row || !row.aktif || Number(row.versi) !== versi) {
      fail('QR_TIDAK_BERLAKU', 'QR cetak sudah tidak berlaku. Minta Admin membuat ulang QR cetak.');
    }
    return { tipe: 'cetak', lokasiId: row.lokasiId };
  }
  fail('QR_TIDAK_DIKENAL', 'QR tidak dikenali. Pindai QR absensi-klinik yang terpasang di klinik.');
}
