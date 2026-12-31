import type { Attendance, Holiday, RequestRecord, Schedule, Settings, Shift, User } from '../models';
import type { DataStore } from '../ports';
import { addDaysDate, localDate, weekdayOf } from '../time';
import {
  defaultWorkdaysForShift,
  isSoreShift,
  normalizeWorkdays,
} from '../schedule-defaults';
import { isAttendanceExempt } from './base';

export interface AutoScheduleResult {
  dibuat: number;
  diperbarui: number;
  dihapus: number;
}

const HORIZON_DAYS = 62;
const PENDING_REQUEST_STATUSES = ['menunggu_rekan', 'menunggu_kepala'];

function activeShiftForUser(shifts: Shift[], user: User): Shift | undefined {
  const wanted = String(user.shiftId || '');
  return (
    shifts.find((shift) => shift.id === wanted) ||
    shifts.find((shift) => shift.id === 'shift_pagi') ||
    shifts.find((shift) => shift.aktif) ||
    shifts[0]
  );
}

export function effectiveUserShift(user: User, shifts: Shift[]): Shift | undefined {
  return activeShiftForUser(shifts, user);
}

export function effectiveUserWorkdays(user: User, shifts: Shift[]): number[] {
  const shift = activeShiftForUser(shifts, user);
  return normalizeWorkdays(user.hariKerja, defaultWorkdaysForShift(shift));
}

function newAutoId(userId: string, tanggal: string): string {
  return `jdw_auto_${userId}_${tanggal}_${Math.random().toString(36).slice(2, 8)}`;
}

function scheduleSnapshot(shift: Shift, userId: string, tanggal: string, now: number): Schedule {
  return {
    id: newAutoId(userId, tanggal),
    tanggal,
    userId,
    shiftId: shift.id,
    shiftNama: shift.nama,
    jamMasuk: shift.jamMasuk,
    jamPulang: shift.jamPulang,
    toleransiTerlambat: Number(shift.toleransiTerlambat || 0),
    status: 'kerja',
    pengajuanId: '',
    dibuatPada: now,
    diperbaruiPada: now,
  };
}

/** Isi jadwal yang belum ada untuk semua karyawan aktif dalam horizon berjalan. */
export function fillAutoSchedules(
  store: DataStore,
  now: number,
  settings: Settings,
  options: { userId?: string; from?: string; to?: string } = {},
): AutoScheduleResult {
  const today = localDate(now, settings.zonaWaktu);
  const from = options.from && options.from > today ? options.from : today;
  const to = options.to && options.to < addDaysDate(today, HORIZON_DAYS)
    ? options.to
    : addDaysDate(today, HORIZON_DAYS);
  const result: AutoScheduleResult = { dibuat: 0, diperbarui: 0, dihapus: 0 };
  if (to < from) return result;
  const shifts = store.list<Shift>('Shift');
  const holidays = new Set(store.list<Holiday>('HariLibur').map((row) => row.tanggal));
  const schedules = store.list<Schedule>('Jadwal');
  const createdSchedules: Record<string, unknown>[] = [];
  const users = store
    .list<User>('Pengguna')
    .filter(
      (user) =>
        user.aktif &&
        !isAttendanceExempt(user) &&
        (!options.userId || user.id === options.userId),
    );
  for (const user of users) {
    const shift = activeShiftForUser(shifts, user);
    if (!shift || !shift.aktif) continue;
    const workdays = effectiveUserWorkdays(user, shifts);
    const exceptions = new Set(
      Array.isArray(user.tanggalDikecualikan)
        ? user.tanggalDikecualikan.filter((value): value is string => typeof value === 'string')
        : [],
    );
    for (let tanggal = from; tanggal <= to; tanggal = addDaysDate(tanggal, 1)) {
      if (holidays.has(tanggal) || !workdays.includes(weekdayOf(tanggal)) || exceptions.has(tanggal)) {
        continue;
      }
      if (schedules.some((row) => row.userId === user.id && row.tanggal === tanggal)) continue;
      const created = scheduleSnapshot(shift, user.id, tanggal, now);
      createdSchedules.push(created as unknown as Record<string, unknown>);
      schedules.push(created);
      result.dibuat += 1;
    }
  }
  if (store.insertMany) {
    store.insertMany('Jadwal', createdSchedules);
  } else {
    for (const schedule of createdSchedules) store.insert('Jadwal', schedule);
  }
  return result;
}

/**
 * Dipakai setelah Admin mengubah jenis shift/hari kerja/peran/status pengguna.
 * Jadwal mendatang yang masih bersih disinkronkan; jadwal dengan absensi atau
 * pengajuan aktif tidak disentuh agar riwayat tetap aman.
 */
export function syncUserAutoSchedules(
  store: DataStore,
  now: number,
  settings: Settings,
  user: User,
): AutoScheduleResult {
  const result: AutoScheduleResult = { dibuat: 0, diperbarui: 0, dihapus: 0 };
  const today = localDate(now, settings.zonaWaktu);
  const to = addDaysDate(today, HORIZON_DAYS);
  const shifts = store.list<Shift>('Shift');
  const schedules = store.list<Schedule>('Jadwal');
  const holidays = new Set(store.list<Holiday>('HariLibur').map((row) => row.tanggal));
  const attendanceScheduleIds = new Set(
    store.list<Attendance>('Absensi').map((row) => row.jadwalId),
  );
  const pendingScheduleIds = new Set<string>();
  for (const request of store.list<RequestRecord>('Pengajuan')) {
    if (!PENDING_REQUEST_STATUSES.includes(request.status)) continue;
    if (request.data?.jadwalSayaId) pendingScheduleIds.add(String(request.data.jadwalSayaId));
    if (request.data?.jadwalRekanId) pendingScheduleIds.add(String(request.data.jadwalRekanId));
  }
  const shift = activeShiftForUser(shifts, user);
  const generate = user.aktif && !isAttendanceExempt(user) && shift && shift.aktif;
  const workdays = effectiveUserWorkdays(user, shifts);
  const exceptions = new Set(
    Array.isArray(user.tanggalDikecualikan)
      ? user.tanggalDikecualikan.filter((value): value is string => typeof value === 'string')
      : [],
  );
  const desired = new Map<string, Shift>();
  if (generate && shift) {
    for (let tanggal = today; tanggal <= to; tanggal = addDaysDate(tanggal, 1)) {
      if (holidays.has(tanggal) || !workdays.includes(weekdayOf(tanggal)) || exceptions.has(tanggal)) {
        continue;
      }
      desired.set(tanggal, shift);
    }
  }
  const own = schedules.filter(
    (row) => row.userId === user.id && row.tanggal >= today && row.tanggal <= to,
  );
  for (const row of own) {
    if (
      attendanceScheduleIds.has(row.id) ||
      pendingScheduleIds.has(row.id) ||
      row.status !== 'kerja' ||
      row.pengajuanId
    ) {
      continue;
    }
    const wanted = desired.get(row.tanggal);
    if (!wanted) {
      store.remove('Jadwal', row.id);
      const index = schedules.findIndex((item) => item.id === row.id);
      if (index >= 0) schedules.splice(index, 1);
      result.dihapus += 1;
      continue;
    }
    if (
      row.shiftId !== wanted.id ||
      row.shiftNama !== wanted.nama ||
      row.jamMasuk !== wanted.jamMasuk ||
      row.jamPulang !== wanted.jamPulang ||
      Number(row.toleransiTerlambat) !== Number(wanted.toleransiTerlambat)
    ) {
      store.update('Jadwal', row.id, {
        shiftId: wanted.id,
        shiftNama: wanted.nama,
        jamMasuk: wanted.jamMasuk,
        jamPulang: wanted.jamPulang,
        toleransiTerlambat: wanted.toleransiTerlambat,
        diperbaruiPada: now,
      });
      row.shiftId = wanted.id;
      row.shiftNama = wanted.nama;
      row.jamMasuk = wanted.jamMasuk;
      row.jamPulang = wanted.jamPulang;
      row.toleransiTerlambat = wanted.toleransiTerlambat;
      result.diperbarui += 1;
    }
  }
  for (const [tanggal, wanted] of desired) {
    if (schedules.some((row) => row.userId === user.id && row.tanggal === tanggal)) continue;
    const created = scheduleSnapshot(wanted, user.id, tanggal, now);
    store.insert('Jadwal', created as unknown as Record<string, unknown>);
    schedules.push(created);
    result.dibuat += 1;
  }
  return result;
}

export function isSoreUser(user: User, shifts: Shift[]): boolean {
  return isSoreShift(activeShiftForUser(shifts, user));
}
