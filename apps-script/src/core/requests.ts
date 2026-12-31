import {
  type Attendance,
  type Holiday,
  type RequestData,
  type RequestHistoryItem,
  type RequestRecord,
  type RequestStatus,
  type RequestType,
  type Schedule,
  type Settings,
  type Shift,
  type User,
} from '../models';
import { fail } from '../errors';
import { validateLetter } from '../media';
import { isSoreShift } from '../schedule-defaults';
import {
  addDaysDate,
  daysBetweenInclusive,
  isValidDateString,
  localDate,
  localDateTimeToEpoch,
  localTime,
  monthLabel,
  scheduleBounds,
} from '../time';
import {
  dateValue,
  monthValue,
  optionalString,
  requiredString,
  timeValue,
} from '../validation';
import type { AuthContext } from './auth';
import { isAttendanceExempt, type CoreBase } from './base';
import { effectiveUserShift, isSoreUser } from './auto-schedule';
import { getMonthlyLeaveLimit } from './monthly-leave';
import {
  notifyNewRequest,
  notifyRequestResult,
  notifySwapApprovedByPeer,
  REQUEST_STATUS_LABELS,
  REQUEST_TYPE_LABELS,
} from './notify';

const REQUEST_TYPES: RequestType[] = ['cuti', 'izin', 'sakit', 'tukar', 'koreksi'];
const LEAVE_TYPES: RequestType[] = ['cuti', 'izin', 'sakit'];
const ACTIVE_STATUSES: RequestStatus[] = ['menunggu_rekan', 'menunggu_kepala', 'disetujui'];
const PENDING_STATUSES: RequestStatus[] = ['menunggu_rekan', 'menunggu_kepala'];

interface Lookup {
  users: User[];
  schedules: Schedule[];
}

function isPending(status: string): boolean {
  return status === 'menunggu_rekan' || status === 'menunggu_kepala';
}

function loadLookup(core: CoreBase): Lookup {
  return {
    users: core.d.store.list<User>('Pengguna'),
    schedules: core.d.store.list<Schedule>('Jadwal'),
  };
}

function scheduleMini(schedule: Schedule | undefined, users: User[]) {
  if (!schedule) return null;
  const owner = users.find((user) => user.id === schedule.userId);
  return {
    id: schedule.id,
    tanggal: schedule.tanggal,
    shiftNama: schedule.shiftNama,
    jamMasuk: schedule.jamMasuk,
    jamPulang: schedule.jamPulang,
    status: schedule.status,
    pemilikId: schedule.userId,
    pemilikNama: owner?.nama || '-',
  };
}

function buildRequestView(
  request: RequestRecord,
  actor: User,
  lookup: Lookup,
) {
  const data = request.data || {};
  const pemohon = lookup.users.find((user) => user.id === request.pemohonId);
  const rekan = data.rekanId ? lookup.users.find((user) => user.id === data.rekanId) : undefined;
  const pengganti = data.penggantiId
    ? lookup.users.find((user) => user.id === data.penggantiId)
    : undefined;
  const isPemohon = request.pemohonId === actor.id;
  const isRekan = request.jenis === 'tukar' && data.rekanId === actor.id;
  const isHead = actor.peran.includes('kepala') || actor.peran.includes('admin');
  let tahapSaya: 'rekan' | 'kepala' | null = null;
  if (request.status === 'menunggu_rekan' && isRekan) tahapSaya = 'rekan';
  if (request.status === 'menunggu_kepala' && isHead && !isPemohon && !isRekan) tahapSaya = 'kepala';
  const jadwalSaya =
    request.jenis === 'tukar'
      ? lookup.schedules.find((row) => row.id === data.jadwalSayaId)
      : undefined;
  const jadwalRekan =
    request.jenis === 'tukar'
      ? lookup.schedules.find((row) => row.id === data.jadwalRekanId)
      : undefined;
  return {
    ...request,
    pemohon: pemohon
      ? { id: pemohon.id, nama: pemohon.nama, username: pemohon.username }
      : { id: request.pemohonId, nama: 'Karyawan', username: '' },
    rekan: rekan ? { id: rekan.id, nama: rekan.nama, username: rekan.username } : null,
    pengganti: pengganti
      ? { id: pengganti.id, nama: pengganti.nama, username: pengganti.username }
      : null,
    jadwalSaya: scheduleMini(jadwalSaya, lookup.users),
    jadwalRekan: scheduleMini(jadwalRekan, lookup.users),
    lampiran: request.lampiranId
      ? {
          id: request.lampiranId,
          nama: request.lampiranNama,
          mime: request.lampiranMime,
          dihapus: Boolean(request.lampiranDihapus),
        }
      : null,
    tahapSaya,
    bisaSetujui: tahapSaya !== null,
    bisaBatalkan: isPemohon && isPending(request.status),
  };
}

export function listRequests(core: CoreBase, auth: AuthContext) {
  const lookup = loadLookup(core);
  const isHead = auth.actor.peran.includes('kepala') || auth.actor.peran.includes('admin');
  const all = core.d.store
    .list<RequestRecord>('Pengajuan')
    .filter(
      (req) =>
        isHead ||
        req.pemohonId === auth.actor.id ||
        (req.jenis === 'tukar' && req.data.rekanId === auth.actor.id),
    )
    .sort((a, b) => b.dibuatPada - a.dibuatPada);
  return {
    pengajuan: all.map((req) => buildRequestView(req, auth.actor, lookup)),
    peran: {
      admin: auth.actor.peran.includes('admin'),
      kepala: isHead,
    },
  };
}

function scheduledWorkDays(
  core: CoreBase,
  userId: string,
  start: string,
  end: string,
  holidays?: Map<string, Holiday>,
  schedules?: Schedule[],
): Schedule[] {
  const holidayMap = holidays ?? core.getHolidayMap();
  const rows = schedules ?? core.d.store.list<Schedule>('Jadwal');
  return rows
    .filter(
      (row) =>
        row.userId === userId &&
        row.status === 'kerja' &&
        row.tanggal >= start &&
        row.tanggal <= end &&
        !holidayMap.has(row.tanggal),
    )
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
}

function activeMonthlyCutiUsage(core: CoreBase, userId: string, excludeRequestId = ''): Map<string, number> {
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const holidays = core.getHolidayMap();
  const requests = core.d.store
    .list<RequestRecord>('Pengajuan')
    .filter(
      (request) =>
        request.id !== excludeRequestId &&
        request.pemohonId === userId &&
        request.jenis === 'cuti' &&
        ACTIVE_STATUSES.includes(request.status),
    );
  const datesByMonth = new Map<string, Set<string>>();
  for (const request of requests) {
    const start = request.data.tanggalMulai;
    const end = request.data.tanggalSelesai;
    if (typeof start !== 'string' || typeof end !== 'string') continue;
    const dates = new Set(
      schedules
        .filter(
          (row) =>
            row.userId === userId &&
            row.tanggal >= start &&
            row.tanggal <= end &&
            !holidays.has(row.tanggal) &&
            (row.status === 'kerja' || (row.status === 'cuti' && row.pengajuanId === request.id)),
        )
        .map((row) => row.tanggal),
    );
    for (const date of dates) {
      const month = date.slice(0, 7);
    const monthDates = datesByMonth.get(month) || new Set<string>();
    monthDates.add(date);
    datesByMonth.set(month, monthDates);
    }
  }
  return new Map([...datesByMonth].map(([month, dates]) => [month, dates.size]));
}

function assertMonthlyCutiLimit(
  core: CoreBase,
  userId: string,
  requestedDays: Schedule[],
  excludeRequestId = '',
): void {
  const limit = getMonthlyLeaveLimit(core.d.store, userId);
  const usage = activeMonthlyCutiUsage(core, userId, excludeRequestId);
  const requestedByMonth = new Map<string, Set<string>>();
  for (const day of requestedDays) {
    const month = day.tanggal.slice(0, 7);
    const dates = requestedByMonth.get(month) || new Set<string>();
    dates.add(day.tanggal);
    requestedByMonth.set(month, dates);
  }
  for (const [month, dates] of requestedByMonth) {
    const alreadyRequested = usage.get(month) || 0;
    if (alreadyRequested + dates.size > limit) {
      fail(
        'KUOTA_CUTI_BULANAN_TIDAK_CUKUP',
        `Batas cuti bulanan Anda ${limit} hari kerja. Pada ${month} sudah ada ${alreadyRequested} hari cuti aktif, sedangkan pengajuan ini menambah ${dates.size} hari.`,
      );
    }
  }
}

function validateLeaveSubstitute(
  core: CoreBase,
  applicantId: string,
  substituteId: string,
  days: Schedule[],
  schedules: Schedule[],
): User {
  if (substituteId === applicantId) {
    fail('VALIDASI', 'Karyawan pengganti tidak boleh diri Anda sendiri.', {
      penggantiId: 'Pilih karyawan lain.',
    });
  }
  const substitute = core.findUserById(substituteId);
  if (!substitute || !substitute.aktif) {
    fail('PENGGANTI_TIDAK_TERSEDIA', 'Karyawan pengganti tidak ditemukan atau tidak aktif.', {
      penggantiId: 'Pilih karyawan pengganti yang aktif.',
    });
  }
  if (isAttendanceExempt(substitute)) {
    fail('PENGGANTI_TIDAK_TERSEDIA', 'Admin dan Kepala klinik tidak dijadwalkan sehingga tidak dapat menjadi pengganti.', {
      penggantiId: 'Pilih karyawan pengganti yang aktif.',
    });
  }
  const attendance = core.d.store.list<Attendance>('Absensi');
  const pending = core.pendingRequests();
  for (const day of days) {
    const ownSchedule = schedules.find(
      (row) => row.userId === substitute.id && row.tanggal === day.tanggal,
    );
    if (ownSchedule) {
      if (ownSchedule.status !== 'kerja' || ownSchedule.pengajuanId) {
        fail(
          'PENGGANTI_TIDAK_TERSEDIA',
          `${substitute.nama} tidak tersedia pada ${day.tanggal}. Pilih pengganti lain.`,
          { penggantiId: 'Pilih karyawan pengganti yang tersedia.' },
        );
      }
      const ownAttendance = attendance.find((row) => row.jadwalId === ownSchedule.id);
      if (ownAttendance && (Number(ownAttendance.masukPada || 0) > 0 || ownAttendance.status === 'hadir')) {
        fail(
          'PENGGANTI_TIDAK_TERSEDIA',
          `${substitute.nama} sudah memiliki kehadiran pada ${day.tanggal}. Pilih pengganti lain.`,
          { penggantiId: 'Pilih karyawan pengganti yang tersedia.' },
        );
      }
      if (
        pending.some(
          (request) =>
            request.data?.jadwalSayaId === ownSchedule.id ||
            request.data?.jadwalRekanId === ownSchedule.id,
        )
      ) {
        fail(
          'PENGGANTI_TIDAK_TERSEDIA',
          `${substitute.nama} masih memiliki pengajuan aktif pada ${day.tanggal}. Pilih pengganti lain.`,
          { penggantiId: 'Pilih karyawan pengganti yang tersedia.' },
        );
      }
    }
    const pendingLeave = pending.find((request) => {
      if (request.pemohonId !== substitute.id || !LEAVE_TYPES.includes(request.jenis)) return false;
      const from = String(request.data?.tanggalMulai || '');
      const to = String(request.data?.tanggalSelesai || '');
      return isValidDateString(from) && isValidDateString(to) && day.tanggal >= from && day.tanggal <= to;
    });
    if (pendingLeave) {
      fail(
        'PENGGANTI_TIDAK_TERSEDIA',
        `${substitute.nama} memiliki pengajuan cuti/izin/sakit aktif pada ${day.tanggal}. Pilih pengganti lain.`,
        { penggantiId: 'Pilih karyawan pengganti yang tersedia.' },
      );
    }
  }
  return substitute;
}

function ensureNoLeaveOverlap(
  core: CoreBase,
  userId: string,
  start: string,
  end: string,
  excludeId = '',
): void {
  const conflict = core.d.store.list<RequestRecord>('Pengajuan').find((req) => {
    if (req.id === excludeId || req.pemohonId !== userId || !LEAVE_TYPES.includes(req.jenis)) return false;
    if (!ACTIVE_STATUSES.includes(req.status)) return false;
    const from = String(req.data?.tanggalMulai || '');
    const to = String(req.data?.tanggalSelesai || '');
    if (!isValidDateString(from) || !isValidDateString(to)) return false;
    return start <= to && from <= end;
  });
  if (conflict) {
    fail(
      'PENGAJUAN_BERTUMPANG',
      `Sudah ada pengajuan ${REQUEST_TYPE_LABELS[conflict.jenis]?.toLowerCase() || conflict.jenis} pada tanggal ${conflict.data.tanggalMulai} s.d. ${conflict.data.tanggalSelesai} dengan status ${REQUEST_STATUS_LABELS[conflict.status] || conflict.status}.`,
    );
  }
}

function validateCorrectionTimes(
  schedule: Schedule,
  existing: Attendance | undefined,
  data: RequestData,
  settings: Settings,
  now: number,
): { masukPada: number; pulangPada: number } {
  const tz = settings.zonaWaktu;
  const existingMasuk = Number(existing?.masukPada || 0);
  const existingPulang = Number(existing?.pulangPada || 0);
  if (existing && existing.status !== 'hadir') {
    fail('VALIDASI', 'Tanggal tersebut sudah tercatat cuti, izin, atau sakit sehingga tidak perlu koreksi absen.');
  }
  const proposedMasuk = typeof data.jamMasuk === 'string' ? data.jamMasuk.trim() : '';
  const proposedPulang = typeof data.jamPulang === 'string' ? data.jamPulang.trim() : '';
  if (!proposedMasuk && !proposedPulang) {
    fail('VALIDASI', 'Isi minimal salah satu jam yang ingin dikoreksi.');
  }
  if (proposedMasuk) timeValue(proposedMasuk, 'jamMasuk', 'Jam masuk koreksi');
  if (proposedPulang) timeValue(proposedPulang, 'jamPulang', 'Jam pulang koreksi');
  if (proposedMasuk && existingMasuk > 0) {
    fail('DATA_SUDAH_ADA', 'Absensi masuk pada tanggal tersebut sudah tercatat. Koreksi hanya untuk data yang belum ada.', {
      jamMasuk: 'Sudah tercatat.',
    });
  }
  if (proposedPulang && existingPulang > 0) {
    fail('DATA_SUDAH_ADA', 'Absensi pulang pada tanggal tersebut sudah tercatat. Koreksi hanya untuk data yang belum ada.', {
      jamPulang: 'Sudah tercatat.',
    });
  }
  let masuk = existingMasuk;
  if (proposedMasuk) {
    masuk = localDateTimeToEpoch(schedule.tanggal, proposedMasuk, tz);
  }
  let pulang = existingPulang;
  if (proposedPulang) {
    pulang = localDateTimeToEpoch(schedule.tanggal, proposedPulang, tz);
    if (masuk > 0 && pulang <= masuk) {
      pulang = localDateTimeToEpoch(addDaysDate(schedule.tanggal, 1), proposedPulang, tz);
    }
  }
  if (masuk <= 0) {
    fail('VALIDASI', 'Jam masuk belum tercatat. Sertakan jam masuk pada koreksi ini.', {
      jamMasuk: 'Jam masuk wajib diisi.',
    });
  }
  const bounds = scheduleBounds(schedule, tz);
  const minMasuk = bounds.mulai - settings.jendelaMasukSebelumMenit * 60_000;
  if (masuk < minMasuk || masuk > bounds.selesai) {
    fail(
      'VALIDASI',
      `Jam masuk koreksi harus antara pukul ${localTime(minMasuk, tz)} dan ${localTime(bounds.selesai, tz)} pada tanggal ${schedule.tanggal}.`,
      { jamMasuk: 'Di luar rentang shift.' },
    );
  }
  if (masuk > now) {
    fail('VALIDASI', 'Jam masuk koreksi tidak boleh melewati waktu sekarang.', { jamMasuk: 'Tidak boleh di masa depan.' });
  }
  if (pulang > 0) {
    const latest = bounds.selesai + settings.jendelaPulangSetelahMenit * 60_000;
    if (pulang <= masuk) {
      fail('VALIDASI', 'Jam pulang harus setelah jam masuk.', { jamPulang: 'Harus setelah jam masuk.' });
    }
    if (pulang < bounds.mulai || pulang > latest) {
      fail(
        'VALIDASI',
        `Jam pulang koreksi harus antara pukul ${localTime(bounds.mulai, tz)} dan ${localTime(latest, tz)}.`,
        { jamPulang: 'Di luar rentang shift.' },
      );
    }
    if (pulang > now) {
      fail('VALIDASI', 'Jam pulang koreksi tidak boleh melewati waktu sekarang.', {
        jamPulang: 'Tidak boleh di masa depan.',
      });
    }
  }
  return { masukPada: masuk, pulangPada: pulang };
}

interface SwapValidation {
  scheduleA: Schedule;
  scheduleB: Schedule;
  userA: User;
  userB: User;
}

function hasSwapRecipientConflict(
  schedules: Schedule[],
  recipientId: string,
  incoming: Schedule,
  relinquishedId: string,
  tz: Settings['zonaWaktu'],
): boolean {
  if (
    schedules.some(
      (row) =>
        row.userId === recipientId &&
        row.id !== relinquishedId &&
        row.tanggal === incoming.tanggal,
    )
  ) {
    return true;
  }
  const candidate = scheduleBounds(incoming, tz);
  const from = addDaysDate(incoming.tanggal, -1);
  const to = addDaysDate(incoming.tanggal, 1);
  for (const row of schedules) {
    if (row.userId !== recipientId || row.id === relinquishedId) continue;
    if (row.tanggal < from || row.tanggal > to) continue;
    const other = scheduleBounds(row, tz);
    if (candidate.mulai < other.selesai && other.mulai < candidate.selesai) return true;
  }
  return false;
}

function validateSwap(
  core: CoreBase,
  request: Pick<RequestRecord, 'id' | 'pemohonId' | 'data'>,
  settings: Settings,
  now: number,
  excludeRequestId = '',
): SwapValidation {
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const users = core.d.store.list<User>('Pengguna');
  const data = request.data || {};
  const scheduleA = schedules.find((row) => row.id === data.jadwalSayaId);
  const scheduleB = schedules.find((row) => row.id === data.jadwalRekanId);
  if (!scheduleA || !scheduleB) {
    fail('TIDAK_DITEMUKAN', 'Jadwal yang akan ditukar tidak ditemukan. Ajukan ulang pengajuan tukar shift.');
  }
  if (scheduleA.userId !== request.pemohonId) {
    fail('TIDAK_VALID', 'Jadwal pertama bukan milik pemohon.');
  }
  if (scheduleB.userId === request.pemohonId) {
    fail('TIDAK_VALID', 'Pilih jadwal milik rekan kerja, bukan jadwal sendiri.');
  }
  const userA = users.find((user) => user.id === request.pemohonId);
  const userB = users.find((user) => user.id === scheduleB.userId);
  if (!userA || !userA.aktif || !userB || !userB.aktif) {
    fail('KARYAWAN_NONAKTIF', 'Kedua karyawan harus masih aktif untuk melakukan tukar shift.');
  }
  if (scheduleA.status !== 'kerja' || scheduleB.status !== 'kerja') {
    fail('JADWAL_TIDAK_BISA_DITUKAR', 'Hanya jadwal kerja yang dapat ditukar.');
  }
  const holidays = core.getHolidayMap();
  if (holidays.has(scheduleA.tanggal) || holidays.has(scheduleB.tanggal)) {
    fail('JADWAL_TIDAK_BISA_DITUKAR', 'Salah satu jadwal bertepatan dengan hari libur.');
  }
  if (scheduleBounds(scheduleA, settings.zonaWaktu).mulai <= now) {
    fail('SHIFT_SUDAH_DIMULAI', `Shift ${scheduleA.shiftNama} pada ${scheduleA.tanggal} sudah dimulai. Tukar shift harus diajukan dan disetujui sebelum shift dimulai.`);
  }
  if (scheduleBounds(scheduleB, settings.zonaWaktu).mulai <= now) {
    fail('SHIFT_SUDAH_DIMULAI', `Shift ${scheduleB.shiftNama} pada ${scheduleB.tanggal} sudah dimulai. Tukar shift harus diajukan dan disetujui sebelum shift dimulai.`);
  }
  const attendance = core.d.store.list<Attendance>('Absensi');
  if (attendance.some((row) => row.jadwalId === scheduleA.id || row.jadwalId === scheduleB.id)) {
    fail('JADWAL_TIDAK_BISA_DITUKAR', 'Salah satu jadwal sudah memiliki data absensi.');
  }
  const pending = core.pendingRequests();
  if (
    core.hasPendingRequestForSchedule(scheduleA, pending, excludeRequestId) ||
    core.hasPendingRequestForSchedule(scheduleB, pending, excludeRequestId)
  ) {
    fail('JADWAL_DIPESAN', 'Salah satu jadwal masih dipakai pengajuan lain yang belum diputuskan.');
  }
  if (hasSwapRecipientConflict(schedules, userB.id, scheduleA, scheduleB.id, settings.zonaWaktu)) {
    fail(
      'JADWAL_BERTABRAKAN',
      `Tukar shift akan membuat jadwal ${userB.nama} bentrok pada ${scheduleA.tanggal}.`,
    );
  }
  if (hasSwapRecipientConflict(schedules, userA.id, scheduleB, scheduleA.id, settings.zonaWaktu)) {
    fail(
      'JADWAL_BERTABRAKAN',
      `Tukar shift akan membuat jadwal ${userA.nama} bentrok pada ${scheduleB.tanggal}.`,
    );
  }
  return { scheduleA, scheduleB, userA, userB };
}

export function requestFormOptions(core: CoreBase, auth: AuthContext) {
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const holidays = core.getHolidayMap();
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const attendance = core.d.store.list<Attendance>('Absensi');
  const attendanceBySchedule = new Map(attendance.map((row) => [row.jadwalId, row]));
  const users = core.d.store.list<User>('Pengguna');
  const shifts = core.d.store.list<Shift>('Shift');
  const shiftSaya = effectiveUserShift(auth.actor, shifts);
  const wajibPengganti = isSoreUser(auth.actor, shifts);
  const pengganti = users
    .filter((user) => user.aktif && user.id !== auth.actor.id && !isAttendanceExempt(user))
    .map((user) => ({
      id: user.id,
      nama: user.nama,
      username: user.username,
      shiftNama: effectiveUserShift(user, shifts)?.nama || '',
    }))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  const pendingSwapIds = new Set<string>();
  for (const req of core.pendingRequests()) {
    if (req.jenis !== 'tukar') continue;
    if (req.data.jadwalSayaId) pendingSwapIds.add(req.data.jadwalSayaId);
    if (req.data.jadwalRekanId) pendingSwapIds.add(req.data.jadwalRekanId);
  }
  const futureSwappable = (row: Schedule) =>
    row.status === 'kerja' &&
    !holidays.has(row.tanggal) &&
    !pendingSwapIds.has(row.id) &&
    scheduleBounds(row, tz).mulai > now;
  const mini = (row: Schedule) => ({
    id: row.id,
    tanggal: row.tanggal,
    shiftNama: row.shiftNama,
    jamMasuk: row.jamMasuk,
    jamPulang: row.jamPulang,
    userId: row.userId,
  });
  const jadwalSaya = schedules
    .filter((row) => row.userId === auth.actor.id && futureSwappable(row))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    .map(mini);
  const jadwalRekan = schedules
    .filter((row) => row.userId !== auth.actor.id && futureSwappable(row))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal))
    .map(mini);
  const rekan = users
    .filter((user) => user.aktif && user.id !== auth.actor.id)
    .filter((user) => jadwalRekan.some((row) => row.userId === user.id))
    .map((user) => ({ id: user.id, nama: user.nama, username: user.username }))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  const pastLimit = addDaysDate(today, -90);
  const jadwalKoreksi = schedules
    .filter((row) => {
      if (row.userId !== auth.actor.id || row.status !== 'kerja' || holidays.has(row.tanggal)) return false;
      if (row.tanggal < pastLimit || row.tanggal > today) return false;
      return scheduleBounds(row, tz).selesai < now;
    })
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
    .map((row) => {
      const att = attendanceBySchedule.get(row.id);
      return {
        ...mini(row),
        status: row.status,
        masukPada: att?.masukPada || 0,
        pulangPada: att?.pulangPada || 0,
      };
    });
  return {
    hariIni: today,
    zonaWaktu: tz,
    kuotaCutiBulanan: getMonthlyLeaveLimit(core.d.store, auth.actor.id),
    shiftSaya: shiftSaya?.nama || '',
    wajibPengganti,
    pengganti,
    jadwalSaya,
    jadwalRekan,
    rekan,
    jadwalKoreksi,
  };
}

export function createRequest(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const jenis = payload.jenis as RequestType;
  if (!REQUEST_TYPES.includes(jenis)) fail('VALIDASI', 'Jenis pengajuan tidak valid.');
  const alasan =
    jenis === 'cuti'
      ? optionalString(payload.alasan, 'alasan', 'Alasan pengajuan', 500)
      : requiredString(payload.alasan, 'alasan', 'Alasan pengajuan', { min: 3, max: 500 });
  const holidays = core.getHolidayMap();
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const shifts = core.d.store.list<Shift>('Shift');
  const requestId = core.makeId('req');
  let status: RequestStatus;
  let data: RequestData;
  let lampiranId = '';
  let lampiranNama = '';
  let lampiranMime = '';
  let pendingUpload: { base64: string; mime: string; safeName: string; extension: string } | null = null;

  if (jenis === 'cuti' || jenis === 'izin' || jenis === 'sakit') {
    const tanggalMulai = dateValue(payload.tanggalMulai, 'tanggalMulai', 'Tanggal mulai');
    const tanggalSelesai = dateValue(payload.tanggalSelesai, 'tanggalSelesai', 'Tanggal selesai');
    if (tanggalSelesai < tanggalMulai) {
      fail('VALIDASI', 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', {
        tanggalSelesai: 'Pilih tanggal setelah tanggal mulai.',
      });
    }
    if (daysBetweenInclusive(tanggalMulai, tanggalSelesai) > 366) {
      fail('VALIDASI', 'Rentang pengajuan maksimal 366 hari.');
    }
    ensureNoLeaveOverlap(core, auth.actor.id, tanggalMulai, tanggalSelesai);
    const days = scheduledWorkDays(core, auth.actor.id, tanggalMulai, tanggalSelesai, holidays, schedules);
    if (days.length === 0) {
      fail(
        'TIDAK_ADA_HARI_KERJA',
        'Tidak ada jadwal kerja pada rentang tanggal tersebut. Pengajuan hanya dapat dibuat untuk hari kerja terjadwal.',
      );
    }
    const requestedSubstitute = typeof payload.penggantiId === 'string' ? payload.penggantiId.trim() : '';
    if (isSoreUser(auth.actor, shifts) && !requestedSubstitute) {
      fail(
        'PENGGANTI_WAJIB',
        'Karyawan dengan shift Sore wajib memilih karyawan pengganti untuk cuti, izin, atau sakit.',
        { penggantiId: 'Pilih karyawan pengganti.' },
      );
    }
    let penggantiId = '';
    if (requestedSubstitute) {
      const substitute = validateLeaveSubstitute(
        core,
        auth.actor.id,
        requestedSubstitute,
        days,
        schedules,
      );
      penggantiId = substitute.id;
    }
    data = {
      tanggalMulai,
      tanggalSelesai,
      jumlahHari: days.length,
      ...(penggantiId ? { penggantiId } : {}),
    };
    if (jenis === 'cuti') {
      assertMonthlyCutiLimit(core, auth.actor.id, days);
    }
    if (jenis !== 'cuti' || payload.lampiranBase64) {
      if (!payload.lampiranBase64) {
        fail('LAMPIRAN_WAJIB', 'Surat izin atau sakit wajib diunggah.', { lampiran: 'Pilih file surat.' });
      }
      lampiranNama = requiredString(payload.lampiranNama, 'lampiranNama', 'Nama file surat', { min: 1, max: 120 });
      const letter = validateLetter(payload.lampiranBase64, payload.lampiranMime);
      lampiranMime = letter.mime;
      pendingUpload = {
        base64: letter.base64,
        mime: letter.mime,
        extension: letter.extension,
        safeName: lampiranNama.replace(/[\\/:*?"<>|]/g, '_').slice(0, 100),
      };
    }
    status = 'menunggu_kepala';
  } else if (jenis === 'tukar') {
    const jadwalSayaId = requiredString(payload.jadwalSayaId, 'jadwalSayaId', 'Jadwal saya');
    const jadwalRekanId = requiredString(payload.jadwalRekanId, 'jadwalRekanId', 'Jadwal rekan');
    if (jadwalSayaId === jadwalRekanId) fail('VALIDASI', 'Jadwal yang ditukar harus berbeda.');
    const scheduleA = schedules.find((row) => row.id === jadwalSayaId);
    const scheduleB = schedules.find((row) => row.id === jadwalRekanId);
    if (!scheduleA || !scheduleB) fail('TIDAK_DITEMUKAN', 'Jadwal yang akan ditukar tidak ditemukan.');
    const userB = core.findUserById(scheduleB.userId);
    if (!userB || !userB.aktif) fail('KARYAWAN_NONAKTIF', 'Rekan kerja tidak aktif.');
    data = { jadwalSayaId, jadwalRekanId, rekanId: scheduleB.userId };
    validateSwap(core, { id: requestId, pemohonId: auth.actor.id, data }, settings, now, requestId);
    status = 'menunggu_rekan';
  } else {
    const tanggal = dateValue(payload.tanggal, 'tanggal', 'Tanggal koreksi');
    if (tanggal > today) fail('VALIDASI', 'Koreksi hanya dapat diajukan untuk hari ini atau tanggal yang sudah lewat.');
    const proposedMasuk = typeof payload.jamMasuk === 'string' ? payload.jamMasuk.trim() : '';
    const proposedPulang = typeof payload.jamPulang === 'string' ? payload.jamPulang.trim() : '';
    if (!proposedMasuk && !proposedPulang) {
      fail('VALIDASI', 'Isi minimal salah satu jam yang ingin dikoreksi.');
    }
    data = { tanggal };
    if (proposedMasuk) data.jamMasuk = timeValue(proposedMasuk, 'jamMasuk', 'Jam masuk koreksi');
    if (proposedPulang) data.jamPulang = timeValue(proposedPulang, 'jamPulang', 'Jam pulang koreksi');
    const schedule = schedules.find(
      (row) => row.userId === auth.actor.id && row.tanggal === tanggal,
    );
    if (!schedule) fail('TIDAK_DITEMUKAN', 'Tidak ada jadwal Anda pada tanggal tersebut.');
    if (holidays.has(tanggal)) fail('HARI_LIBUR', 'Tanggal tersebut adalah hari libur sehingga tidak perlu koreksi absen.');
    if (schedule.status !== 'kerja') {
      fail('BUKAN_HARI_KERJA', 'Tanggal tersebut tercatat cuti, izin, atau sakit sehingga tidak perlu koreksi absen.');
    }
    const existing = core.getAttendanceForSchedule(schedule.id);
    validateCorrectionTimes(schedule, existing, data, settings, now);
    const duplicate = core.pendingRequests().some(
      (req) =>
        req.pemohonId === auth.actor.id &&
        req.jenis === 'koreksi' &&
        req.data.tanggal === tanggal,
    );
    if (duplicate) {
      fail('PENGAJUAN_GANDA', 'Masih ada pengajuan koreksi lain untuk tanggal tersebut yang belum diputuskan.');
    }
    status = 'menunggu_kepala';
  }

  if (pendingUpload) {
    lampiranId = core.d.drive.saveFile(
      'surat',
      `surat_${requestId}_${pendingUpload.safeName || 'surat'}.${pendingUpload.extension}`,
      pendingUpload.mime,
      pendingUpload.base64,
      now,
    );
  }
  const history: RequestHistoryItem[] = [
    { oleh: auth.actor.id, nama: auth.actor.nama, aksi: 'diajukan', catatan: '', waktu: now },
  ];
  const record: RequestRecord = {
    id: requestId,
    jenis,
    pemohonId: auth.actor.id,
    status,
    data,
    alasan,
    lampiranId,
    lampiranNama,
    lampiranMime,
    lampiranDihapus: 0,
    riwayat: history,
    dibuatPada: now,
    diperbaruiPada: now,
  };
  try {
    core.d.store.insert('Pengajuan', record as unknown as Record<string, unknown>);
  } catch (error) {
    if (lampiranId) core.d.drive.deleteFile(lampiranId);
    throw error;
  }
  core.audit(auth.actor.id, 'AJUKAN_PENGAJUAN', 'Pengajuan', record.id, { jenis, status });
  notifyNewRequest(core, record);
  return {
    id: record.id,
    status,
    pesan:
      status === 'menunggu_rekan'
        ? 'Pengajuan tukar shift terkirim. Menunggu persetujuan rekan kerja terlebih dahulu.'
        : 'Pengajuan berhasil dikirim dan menunggu persetujuan Kepala klinik.',
  };
}

function excusedAttendance(
  core: CoreBase,
  request: RequestRecord,
  schedule: Schedule,
  status: 'cuti' | 'izin' | 'sakit',
  existing: Attendance | undefined,
  now: number,
): void {
  if (existing) {
    core.d.store.update('Absensi', existing.id, {
      status,
      catatan: existing.catatan ? `${existing.catatan}; ${request.id}` : request.id,
      diperbaruiPada: now,
    });
    return;
  }
  const row: Attendance = {
    id: core.makeId('abs'),
    jadwalId: schedule.id,
    userId: schedule.userId,
    tanggal: schedule.tanggal,
    status,
    masukPada: 0,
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
    sumber: 'pengajuan',
    catatan: request.id,
    dibuatPada: now,
    diperbaruiPada: now,
  };
  core.d.store.insert('Absensi', row as unknown as Record<string, unknown>);
}

function applyApprovedRequest(core: CoreBase, request: RequestRecord): Record<string, unknown> {
  const settings = core.getSettings();
  const now = core.now();
  const data = request.data || {};
  const schedules = core.d.store.list<Schedule>('Jadwal');
  const attendance = core.d.store.list<Attendance>('Absensi');
  const holidays = core.getHolidayMap();

  if (request.jenis === 'cuti' || request.jenis === 'izin' || request.jenis === 'sakit') {
    const start = String(data.tanggalMulai || '');
    const end = String(data.tanggalSelesai || '');
    if (!isValidDateString(start) || !isValidDateString(end) || end < start) {
      fail('DATA_TIDAK_VALID', 'Tanggal pengajuan tidak valid.');
    }
    ensureNoLeaveOverlap(core, request.pemohonId, start, end, request.id);
    const days = scheduledWorkDays(core, request.pemohonId, start, end, holidays, schedules);
    if (days.length === 0) {
      fail('TIDAK_ADA_HARI_KERJA', 'Tidak ada jadwal kerja yang tersisa pada rentang tanggal tersebut. Pengajuan tidak dapat disetujui.');
    }
    for (const day of days) {
      const existing = attendance.find((row) => row.jadwalId === day.id);
      if (existing && (Number(existing.masukPada || 0) > 0 || existing.status === 'hadir')) {
        fail(
          'SUDAH_ADA_KEHADIRAN',
          `Ada kehadiran tercatat pada ${day.tanggal}. Selesaikan koreksi atau batalkan pengajuan sebelum menyetujui.`,
        );
      }
      if (existing && existing.status !== 'hadir' && existing.status !== request.jenis) {
        fail('PENGAJUAN_BERTUMPANG', `Tanggal ${day.tanggal} sudah tercatat dengan status lain.`);
      }
    }
    const substituteId = typeof data.penggantiId === 'string' ? data.penggantiId : '';
    const substitute = substituteId
      ? validateLeaveSubstitute(core, request.pemohonId, substituteId, days, schedules)
      : null;
    if (request.jenis === 'cuti') {
      assertMonthlyCutiLimit(core, request.pemohonId, days, request.id);
    }
    for (const day of days) {
      core.d.store.update('Jadwal', day.id, {
        status: request.jenis,
        pengajuanId: request.id,
        diperbaruiPada: now,
      });
      const existing = attendance.find((row) => row.jadwalId === day.id);
      excusedAttendance(core, request, day, request.jenis, existing, now);
    }
    if (substitute) {
      for (const day of days) {
        const substituteSchedule = schedules.find(
          (row) => row.userId === substitute.id && row.tanggal === day.tanggal,
        );
        if (substituteSchedule) {
          if (
            isSoreShift({
              id: substituteSchedule.shiftId,
              nama: substituteSchedule.shiftNama,
              jamMasuk: substituteSchedule.jamMasuk,
            })
          ) {
            // Pengganti sudah memiliki shift Sore pada tanggal ini.
            core.d.store.update('Jadwal', substituteSchedule.id, {
              pengajuanId: request.id,
              diperbaruiPada: now,
            });
          } else {
            // Pengganti tetap membawa shift Pagi dan mendapat tambahan shift Sore:
            // satu jadwal Full Day 07:00–20:00 (Pagi + Sore).
            const pagiKeSore =
              substituteSchedule.jamMasuk <= day.jamMasuk ? substituteSchedule : day;
            const selesaiLebihLambat =
              substituteSchedule.jamPulang >= day.jamPulang
                ? substituteSchedule.jamPulang
                : day.jamPulang;
            core.d.store.update('Jadwal', substituteSchedule.id, {
              shiftNama: 'Full Day (Pagi + Sore)',
              jamMasuk: pagiKeSore.jamMasuk,
              jamPulang: selesaiLebihLambat,
              toleransiTerlambat: Math.max(
                Number(substituteSchedule.toleransiTerlambat || 0),
                Number(day.toleransiTerlambat || 0),
              ),
              status: 'kerja' as const,
              pengajuanId: request.id,
              diperbaruiPada: now,
            });
          }
        } else {
          // Tidak punya jadwal pada tanggal tersebut: tambahkan shift Sore milik pemohon.
          const created: Schedule = {
            id: core.makeId('jdw'),
            tanggal: day.tanggal,
            userId: substitute.id,
            shiftId: day.shiftId,
            shiftNama: day.shiftNama,
            jamMasuk: day.jamMasuk,
            jamPulang: day.jamPulang,
            toleransiTerlambat: day.toleransiTerlambat,
            status: 'kerja',
            pengajuanId: request.id,
            dibuatPada: now,
            diperbaruiPada: now,
          };
          core.d.store.insert('Jadwal', created as unknown as Record<string, unknown>);
        }
      }
    }
    return {
      jumlahHari: days.length,
      ...(substitute ? { penggantiId: substitute.id, penggantiNama: substitute.nama } : {}),
    };
  }

  if (request.jenis === 'tukar') {
    const swap = validateSwap(core, request, settings, now, request.id);
    core.d.store.update('Jadwal', swap.scheduleA.id, {
      userId: swap.userB.id,
      pengajuanId: request.id,
      diperbaruiPada: now,
    });
    core.d.store.update('Jadwal', swap.scheduleB.id, {
      userId: swap.userA.id,
      pengajuanId: request.id,
      diperbaruiPada: now,
    });
    return {
      jadwalSayaId: swap.scheduleA.id,
      jadwalRekanId: swap.scheduleB.id,
    };
  }

  // koreksi
  const tanggal = String(data.tanggal || '');
  if (!isValidDateString(tanggal)) fail('DATA_TIDAK_VALID', 'Tanggal koreksi tidak valid.');
  const schedule = schedules.find(
    (row) => row.userId === request.pemohonId && row.tanggal === tanggal,
  );
  if (!schedule) {
    fail('TIDAK_DITEMUKAN', 'Jadwal pada tanggal koreksi tidak ditemukan. Pengajuan tidak dapat disetujui.');
  }
  if (holidays.has(tanggal)) fail('HARI_LIBUR', 'Tanggal koreksi kini bertepatan dengan hari libur.');
  if (schedule.status !== 'kerja') fail('BUKAN_HARI_KERJA', 'Tanggal koreksi kini tercatat cuti, izin, atau sakit.');
  const existing = attendance.find((row) => row.jadwalId === schedule.id);
  const times = validateCorrectionTimes(schedule, existing, data, settings, now);
  const note = `Koreksi ${request.id}`;
  if (existing) {
    const patch: Record<string, unknown> = { diperbaruiPada: now };
    if (data.jamMasuk) patch.masukPada = times.masukPada;
    if (data.jamPulang) patch.pulangPada = times.pulangPada;
    if (!existing.sumber) patch.sumber = 'koreksi';
    patch.catatan = existing.catatan ? `${existing.catatan}; ${note}` : note;
    core.d.store.update('Absensi', existing.id, patch);
  } else {
    const row: Attendance = {
      id: core.makeId('abs'),
      jadwalId: schedule.id,
      userId: request.pemohonId,
      tanggal: schedule.tanggal,
      status: 'hadir',
      masukPada: times.masukPada,
      pulangPada: times.pulangPada,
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
      sumber: 'koreksi',
      catatan: note,
      dibuatPada: now,
      diperbaruiPada: now,
    };
    core.d.store.insert('Absensi', row as unknown as Record<string, unknown>);
  }
  return { masukPada: times.masukPada, pulangPada: times.pulangPada };
}

export function decideRequest(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const now = core.now();
  const id = requiredString(payload.id, 'id', 'ID pengajuan');
  const aksi = payload.aksi === 'setujui' || payload.aksi === 'tolak' ? payload.aksi : null;
  if (!aksi) fail('VALIDASI', 'Aksi persetujuan tidak valid.');
  const catatan = optionalString(payload.catatan, 'catatan', 'Catatan', 500);
  const requests = core.d.store.list<RequestRecord>('Pengajuan');
  const request = requests.find((row) => row.id === id);
  if (!request) fail('TIDAK_DITEMUKAN', 'Pengajuan tidak ditemukan.');
  if (!PENDING_STATUSES.includes(request.status)) {
    fail('SUDAH_DIPUTUSKAN', 'Pengajuan ini sudah diputuskan atau dibatalkan.');
  }
  const data = request.data || {};
  const isPemohon = request.pemohonId === auth.actor.id;
  const isRekan = request.jenis === 'tukar' && data.rekanId === auth.actor.id;
  const isHead = auth.actor.peran.includes('kepala') || auth.actor.peran.includes('admin');
  if (request.status === 'menunggu_rekan') {
    if (!isRekan) {
      fail('AKSES_DITOLAK', 'Persetujuan tahap ini hanya dapat diberikan oleh rekan tujuan tukar shift.');
    }
  } else {
    if (!isHead) fail('AKSES_DITOLAK', 'Persetujuan akhir hanya dapat diberikan oleh Kepala klinik atau Admin.');
    if (isPemohon) fail('AKSES_DITOLAK', 'Anda tidak dapat menyetujui atau menolak pengajuan sendiri.');
    if (isRekan) {
      fail('AKSES_DITOLAK', 'Rekan tujuan yang terlibat tukar shift tidak dapat memberikan persetujuan akhir.');
    }
  }
  if (aksi === 'tolak' && request.status === 'menunggu_kepala') {
    // Penolakan tetap boleh tanpa catatan; alasannya disarankan di UI.
  }
  const history: RequestHistoryItem[] = [
    ...(Array.isArray(request.riwayat) ? request.riwayat : []),
    {
      oleh: auth.actor.id,
      nama: auth.actor.nama,
      aksi:
        request.status === 'menunggu_rekan' && aksi === 'setujui'
          ? 'disetujui_rekan'
          : aksi === 'setujui'
            ? 'disetujui'
            : 'ditolak',
      catatan,
      waktu: now,
    },
  ];

  if (aksi === 'tolak') {
    core.d.store.update('Pengajuan', request.id, {
      status: 'ditolak',
      riwayat: history,
      diperbaruiPada: now,
    });
    const updated: RequestRecord = { ...request, status: 'ditolak', riwayat: history, diperbaruiPada: now };
    core.audit(auth.actor.id, 'TOLAK_PENGAJUAN', 'Pengajuan', request.id, { jenis: request.jenis, catatan });
    notifyRequestResult(core, updated, auth.actor.id);
    return {
      pesan: 'Pengajuan ditolak.',
      pengajuan: buildRequestView(updated, auth.actor, loadLookup(core)),
    };
  }

  if (request.status === 'menunggu_rekan') {
    // Validasi dini agar penolakan karena jadwal sudah berubah tidak menunggu Kepala klinik.
    validateSwap(core, request, core.getSettings(), now, request.id);
    core.d.store.update('Pengajuan', request.id, {
      status: 'menunggu_kepala',
      riwayat: history,
      diperbaruiPada: now,
    });
    const updated: RequestRecord = { ...request, status: 'menunggu_kepala', riwayat: history, diperbaruiPada: now };
    core.audit(auth.actor.id, 'SETUJUI_REKAN', 'Pengajuan', request.id, { jenis: request.jenis });
    notifySwapApprovedByPeer(core, updated);
    return {
      pesan: 'Persetujuan rekan tersimpan. Pengajuan diteruskan ke Kepala klinik untuk persetujuan akhir.',
      pengajuan: buildRequestView(updated, auth.actor, loadLookup(core)),
    };
  }

  // Tahap akhir oleh Kepala klinik. Validasi dan efek samping dilakukan sebelum status diubah.
  const detail = applyApprovedRequest(core, request);
  core.d.store.update('Pengajuan', request.id, {
    status: 'disetujui',
    riwayat: history,
    diperbaruiPada: now,
  });
  const updated: RequestRecord = { ...request, status: 'disetujui', riwayat: history, diperbaruiPada: now };
  core.audit(auth.actor.id, 'SETUJUI_PENGAJUAN', 'Pengajuan', request.id, {
    jenis: request.jenis,
    catatan,
    ...detail,
  });
  notifyRequestResult(core, updated, auth.actor.id);
  return {
    pesan:
      request.jenis === 'tukar'
        ? 'Pengajuan tukar shift disetujui. Jadwal kedua karyawan sudah ditukar otomatis.'
        : request.jenis === 'koreksi'
          ? 'Koreksi lupa absen disetujui. Catatan absensi sudah diperbarui otomatis.'
          : detail.penggantiId
            ? `Pengajuan ${REQUEST_TYPE_LABELS[request.jenis]?.toLowerCase() || request.jenis} disetujui. Pengganti mendapat jadwal Sore, atau Full Day (Pagi + Sore) bila sebelumnya sudah terjadwal Pagi.`
            : `Pengajuan ${REQUEST_TYPE_LABELS[request.jenis]?.toLowerCase() || request.jenis} disetujui. Jadwal dan catatan absensi sudah diperbarui otomatis.`,
    pengajuan: buildRequestView(updated, auth.actor, loadLookup(core)),
  };
}

export function cancelRequest(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const now = core.now();
  const id = requiredString(payload.id, 'id', 'ID pengajuan');
  const requests = core.d.store.list<RequestRecord>('Pengajuan');
  const request = requests.find((row) => row.id === id);
  if (!request) fail('TIDAK_DITEMUKAN', 'Pengajuan tidak ditemukan.');
  if (request.pemohonId !== auth.actor.id) {
    fail('AKSES_DITOLAK', 'Hanya pemohon yang dapat membatalkan pengajuan.');
  }
  if (!PENDING_STATUSES.includes(request.status)) {
    fail('TIDAK_BISA_DIBATALKAN', 'Pengajuan ini sudah final dan tidak dapat dibatalkan.');
  }
  const history: RequestHistoryItem[] = [
    ...(Array.isArray(request.riwayat) ? request.riwayat : []),
    { oleh: auth.actor.id, nama: auth.actor.nama, aksi: 'dibatalkan', catatan: '', waktu: now },
  ];
  core.d.store.update('Pengajuan', request.id, {
    status: 'dibatalkan',
    riwayat: history,
    diperbaruiPada: now,
  });
  const updated: RequestRecord = { ...request, status: 'dibatalkan', riwayat: history, diperbaruiPada: now };
  core.audit(auth.actor.id, 'BATALKAN_PENGAJUAN', 'Pengajuan', request.id, { jenis: request.jenis });
  return {
    pesan: 'Pengajuan berhasil dibatalkan.',
    pengajuan: buildRequestView(updated, auth.actor, loadLookup(core)),
  };
}

export function formatReportMonthLabel(bulan: string): string {
  return monthLabel(monthValue(bulan));
}
