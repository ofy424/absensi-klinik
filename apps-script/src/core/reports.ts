import {
  type Attendance,
  type Holiday,
  type Schedule,
  type Settings,
  type User,
} from '../models';
import { fail } from '../errors';
import { evaluateDay, summarizeDays, type DayEvaluation, type MonthlySummary } from '../evaluation';
import {
  DAY_NAMES,
  indonesianDate,
  localDate,
  monthDates,
  monthLabel,
  weekdayOf,
} from '../time';
import { monthValue, requiredString } from '../validation';
import type { AuthContext } from './auth';
import { isAttendanceExempt, type CoreBase } from './base';

export interface LoadedReportData {
  settings: Settings;
  now: number;
  today: string;
  schedules: Schedule[];
  attendance: Attendance[];
  holidays: Map<string, Holiday>;
}

export interface EmployeeMonthlyReport {
  id: string;
  nama: string;
  username: string;
  email: string;
  ringkasan: MonthlySummary;
  hari: DayEvaluation[];
}

function loadReportData(core: CoreBase): LoadedReportData {
  const settings = core.getSettings();
  const now = core.now();
  return {
    settings,
    now,
    today: localDate(now, settings.zonaWaktu),
    schedules: core.d.store.list<Schedule>('Jadwal'),
    attendance: core.d.store.list<Attendance>('Absensi'),
    holidays: core.getHolidayMap(),
  };
}

function buildEmployee(
  data: LoadedReportData,
  user: User,
  bulan: string,
): EmployeeMonthlyReport {
  const dates = monthDates(bulan);
  const schedules = data.schedules.filter(
    (row) => row.userId === user.id && row.tanggal.slice(0, 7) === bulan,
  );
  const byDate = new Map(schedules.map((row) => [row.tanggal, row]));
  const attendanceBySchedule = new Map(
    data.attendance.filter((row) => row.userId === user.id).map((row) => [row.jadwalId, row]),
  );
  const days: DayEvaluation[] = dates.map((tanggal) => {
    const schedule = byDate.get(tanggal) || null;
    const attendance = schedule ? attendanceBySchedule.get(schedule.id) || null : null;
    const view = evaluateDay({
      schedule,
      attendance,
      holiday: data.holidays.get(tanggal) || null,
      now: data.now,
      today: data.today,
      settings: data.settings,
      tz: data.settings.zonaWaktu,
    });
    view.tanggal = tanggal;
    return view;
  });
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    email: user.email,
    ringkasan: summarizeDays(days, data.today),
    hari: days,
  };
}

export function buildEmployeeMonthly(core: CoreBase, user: User, bulanInput: string) {
  const bulan = monthValue(bulanInput);
  const data = loadReportData(core);
  return {
    bulan,
    labelBulan: monthLabel(bulan),
    zonaWaktu: data.settings.zonaWaktu,
    hariIni: data.today,
    karyawan: buildEmployee(data, user, bulan),
  };
}

export function reportMonthly(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireHead(auth.actor);
  const bulan = monthValue(payload.bulan);
  const data = loadReportData(core);
  const users = core.d.store.list<User>('Pengguna');
  const requested = typeof payload.userId === 'string' ? payload.userId : 'semua';
  let selected: User[];
  if (requested && requested !== 'semua') {
    const found = users.find((user) => user.id === requested);
    if (!found) fail('TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan.');
    selected = [found];
  } else {
    const withData = new Set<string>();
    for (const row of data.schedules) if (row.tanggal.slice(0, 7) === bulan) withData.add(row.userId);
    for (const row of data.attendance) if (row.tanggal.slice(0, 7) === bulan) withData.add(row.userId);
    selected = users.filter(
      (user) => !isAttendanceExempt(user) && (user.aktif || withData.has(user.id)),
    );
  }
  selected.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  const karyawan = selected.map((user) => buildEmployee(data, user, bulan));
  return {
    namaKlinik: data.settings.namaKlinik,
    bulan,
    labelBulan: monthLabel(bulan),
    zonaWaktu: data.settings.zonaWaktu,
    perTanggal: data.today,
    dibuatPada: data.now,
    karyawan,
    totalMenitKerja: karyawan.reduce((total, employee) => total + employee.ringkasan.totalMenitKerja, 0),
  };
}

export function reportOptions(core: CoreBase, auth: AuthContext) {
  core.requireHead(auth.actor);
  const settings = core.getSettings();
  const today = localDate(core.now(), settings.zonaWaktu);
  return {
    bulanSekarang: today.slice(0, 7),
    zonaWaktu: settings.zonaWaktu,
    karyawan: core.d.store
      .list<User>('Pengguna')
      .filter((user) => user.aktif && !isAttendanceExempt(user))
      .map((user) => ({ id: user.id, nama: user.nama, username: user.username }))
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id')),
  };
}

function buildDashboardData(core: CoreBase) {
  const data = loadReportData(core);
  const settings = data.settings;
  const today = data.today;
  const now = data.now;
  const users = core.d.store
    .list<User>('Pengguna')
    .filter((user) => user.aktif && !isAttendanceExempt(user))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  const schedulesToday = data.schedules.filter((row) => row.tanggal === today);
  const scheduleByUser = new Map(schedulesToday.map((row) => [row.userId, row]));
  const attendanceBySchedule = new Map(data.attendance.map((row) => [row.jadwalId, row]));
  const openByUser = new Map<string, Attendance>();
  for (const row of data.attendance) {
    if (row.status === 'hadir' && row.masukPada > 0 && !row.pulangPada) {
      const prev = openByUser.get(row.userId);
      if (!prev || row.masukPada > prev.masukPada) openByUser.set(row.userId, row);
    }
  }
  const holidayToday = data.holidays.get(today) || null;
  const rows: Record<string, unknown>[] = [];
  const counts = {
    totalKaryawanAktif: users.length,
    dijadwalkan: 0,
    hadir: 0,
    terlambat: 0,
    belumMasuk: 0,
    cuti: 0,
    izin: 0,
    sakit: 0,
    alpa: 0,
    selesai: 0,
    belumPulang: 0,
    tanpaPulang: 0,
    lemburMenit: 0,
    totalMenitKerja: 0,
  };
  for (const user of users) {
    let schedule = scheduleByUser.get(user.id) || null;
    let attendance = schedule ? attendanceBySchedule.get(schedule.id) || null : null;
    let lanjutan = false;
    if (!schedule) {
      const open = openByUser.get(user.id);
      if (open) {
        const previous = data.schedules.find((row) => row.id === open.jadwalId);
        if (previous) {
          schedule = previous;
          attendance = open;
          lanjutan = true;
        }
      }
    }
    const view = evaluateDay({
      schedule,
      attendance,
      holiday: schedule && lanjutan ? data.holidays.get(schedule.tanggal) || null : data.holidays.get(today) || null,
      now,
      today,
      settings,
      tz: settings.zonaWaktu,
    });
    if (!schedule) view.tanggal = today;
    if (schedule && !lanjutan) {
      if (view.hariKerja || view.cuti || view.izin || view.sakit) counts.dijadwalkan += 1;
      if (view.cuti) counts.cuti += 1;
      if (view.izin) counts.izin += 1;
      if (view.sakit) counts.sakit += 1;
      if (view.status === 'Belum Masuk') counts.belumMasuk += 1;
      if (view.alpa) counts.alpa += 1;
    }
    if (view.hadir) {
      counts.hadir += 1;
      if (view.terlambat) counts.terlambat += 1;
      if (view.pulangPada > 0) counts.selesai += 1;
      if (view.belumPulang) counts.belumPulang += 1;
      if (view.tanpaPulang) counts.tanpaPulang += 1;
      counts.lemburMenit += view.menitLembur;
    }
    counts.totalMenitKerja += view.durasiMenit;
    rows.push({
      pengguna: {
        id: user.id,
        nama: user.nama,
        username: user.username,
        email: user.email,
        fotoProfilId: user.fotoProfilId || '',
      },
      jadwal: schedule
        ? {
            id: schedule.id,
            tanggal: schedule.tanggal,
            shiftNama: schedule.shiftNama,
            jamMasuk: schedule.jamMasuk,
            jamPulang: schedule.jamPulang,
            status: schedule.status,
            lanjutan,
          }
        : null,
      absensi: view,
    });
  }
  return {
    tanggal: today,
    tanggalLengkap: indonesianDate(today),
    namaHari: DAY_NAMES[weekdayOf(today)],
    hariLibur: holidayToday,
    zonaWaktu: settings.zonaWaktu,
    waktuServer: now,
    ringkasan: counts,
    karyawan: rows,
  };
}

export function dashboardToday(core: CoreBase, auth: AuthContext) {
  core.requireHead(auth.actor);
  return buildDashboardData(core);
}

export function teamToday(core: CoreBase, _auth: AuthContext) {
  const data = buildDashboardData(core);
  return {
    ...data,
    karyawan: data.karyawan.map((row) => {
      const entry = row as {
        pengguna: { id: string; nama: string; username: string; fotoProfilId?: string };
        jadwal: unknown;
        absensi: unknown;
      };
      return {
        pengguna: {
          id: entry.pengguna.id,
          nama: entry.pengguna.nama,
          username: entry.pengguna.username,
          fotoProfilId: entry.pengguna.fotoProfilId || '',
        },
        jadwal: entry.jadwal,
        absensi: entry.absensi,
      };
    }),
  };
}

export function reportBulanValue(value: unknown): string {
  return monthValue(value);
}

export function assertReportUserId(value: unknown): string {
  return value === undefined || value === null || value === '' ? 'semua' : requiredString(value, 'userId', 'Karyawan');
}
