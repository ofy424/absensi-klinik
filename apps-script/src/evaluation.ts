import type { Attendance, Holiday, Schedule, Settings, Timezone } from './models';
import {
  DAY_NAMES,
  localDateTimeToEpoch,
  scheduleBounds,
  shortDate,
} from './time';

export interface DayEvaluation {
  tanggal: string;
  namaHari: string;
  hariLibur: string;
  jadwalId: string;
  shiftNama: string;
  rencanaMasuk: string;
  rencanaPulang: string;
  rencanaMulai: number;
  rencanaSelesai: number;
  masukPada: number;
  pulangPada: number;
  status: string;
  rincian: string[];
  hariKerja: boolean;
  terjadwal: boolean;
  hadir: boolean;
  terlambat: boolean;
  menitTerlambat: number;
  pulangAwal: boolean;
  menitPulangAwal: number;
  lembur: boolean;
  menitLembur: number;
  alpa: boolean;
  cuti: boolean;
  izin: boolean;
  sakit: boolean;
  tanpaPulang: boolean;
  belumPulang: boolean;
  durasiMenit: number;
  fotoMasukDihapus: number;
  fotoPulangDihapus: number;
}

export interface EvaluationInput {
  schedule: Schedule | null;
  attendance: Attendance | null;
  holiday: Holiday | null;
  now: number;
  today: string;
  settings: Settings;
  tz: Timezone;
}

function evaluateDayCore(input: EvaluationInput): DayEvaluation {
  const { schedule, attendance, holiday, now, today, settings, tz } = input;
  const tanggal = schedule?.tanggal ?? holiday?.tanggal ?? today;
  const dayIndex = new Date(`${tanggal}T12:00:00Z`).getUTCDay();
  const namaHari = DAY_NAMES[dayIndex] ?? '';
  const namaLibur = holiday?.nama ?? '';
  const bounds = schedule ? scheduleBounds(schedule, tz) : { mulai: 0, selesai: 0 };
  const view: DayEvaluation = {
    tanggal,
    namaHari,
    hariLibur: namaLibur,
    jadwalId: schedule?.id ?? '',
    shiftNama: schedule?.shiftNama ?? '',
    rencanaMasuk: schedule?.jamMasuk ?? '',
    rencanaPulang: schedule?.jamPulang ?? '',
    rencanaMulai: bounds.mulai,
    rencanaSelesai: bounds.selesai,
    masukPada: attendance?.masukPada ?? 0,
    pulangPada: attendance?.pulangPada ?? 0,
    status: 'Libur',
    rincian: [],
    hariKerja: false,
    terjadwal: false,
    hadir: false,
    terlambat: false,
    menitTerlambat: 0,
    pulangAwal: false,
    menitPulangAwal: 0,
    lembur: false,
    menitLembur: 0,
    alpa: false,
    cuti: false,
    izin: false,
    sakit: false,
    tanpaPulang: false,
    belumPulang: false,
    durasiMenit: 0,
    fotoMasukDihapus: attendance?.fotoMasukDihapus ?? 0,
    fotoPulangDihapus: attendance?.fotoPulangDihapus ?? 0,
  };

  const hasCheckin = Boolean(attendance && attendance.masukPada > 0);
  const scheduleExcused =
    schedule && (schedule.status === 'cuti' || schedule.status === 'izin' || schedule.status === 'sakit')
      ? schedule.status
      : null;
  const attendanceExcused =
    attendance && (attendance.status === 'cuti' || attendance.status === 'izin' || attendance.status === 'sakit')
      ? attendance.status
      : null;
  const excused = hasCheckin ? null : (scheduleExcused ?? attendanceExcused);

  // Tamu yang sudah benar-benar absen tetap ditampilkan hadir meskipun admin menambahkan hari libur belakangan.
  if (excused) {
    view.terjadwal = true;
    view.cuti = excused === 'cuti';
    view.izin = excused === 'izin';
    view.sakit = excused === 'sakit';
    view.status = excused === 'cuti' ? 'Cuti' : excused === 'izin' ? 'Izin' : 'Sakit';
    return view;
  }

  if (!schedule && holiday) {
    view.status = 'Hari Libur';
    return view;
  }
  if (!schedule) {
    view.status = 'Libur';
    return view;
  }
  if (holiday) {
    view.hariLibur = holiday.nama;
    if (!hasCheckin) {
      view.status = 'Hari Libur';
      return view;
    }
  }

  view.terjadwal = true;
  view.hariKerja = true;
  const mulai = bounds.mulai;
  const selesai = bounds.selesai;
  const toleransiMs = schedule.toleransiTerlambat * 60_000;
  const batasPulang = selesai + settings.jendelaPulangSetelahMenit * 60_000;

  if (!hasCheckin) {
    if (tanggal > today) {
      view.status = 'Akan Datang';
    } else if (now > selesai) {
      view.status = 'Alpa';
      view.alpa = true;
    } else {
      view.status = 'Belum Masuk';
    }
    return view;
  }

  view.hadir = true;
  view.masukPada = attendance!.masukPada;
  view.pulangPada = attendance!.pulangPada;

  const lateMs = attendance!.masukPada - mulai;
  if (lateMs > toleransiMs) {
    view.terlambat = true;
    view.menitTerlambat = Math.ceil(lateMs / 60_000);
  }

  if (attendance!.pulangPada > 0) {
    const outMs = attendance!.pulangPada;
    if (outMs < selesai) {
      view.pulangAwal = true;
      view.menitPulangAwal = Math.ceil((selesai - outMs) / 60_000);
      view.rincian.push(`Pulang awal ${view.menitPulangAwal} menit`);
    }
    if (outMs > selesai) {
      view.menitLembur = Math.floor((outMs - selesai) / 60_000);
      if (view.menitLembur > 0) {
        view.lembur = true;
        view.rincian.push(`Lembur ${view.menitLembur} menit`);
      }
    }
    if (view.terlambat) view.rincian.unshift(`Terlambat ${view.menitTerlambat} menit`);
    view.status = view.terlambat ? 'Terlambat' : view.pulangAwal ? 'Pulang awal' : 'Hadir';
    return view;
  }

  if (now > batasPulang) {
    view.tanpaPulang = true;
    view.status = 'Tanpa absen pulang';
    view.rincian.push('Tidak tercatat absen pulang');
  } else if (now > selesai) {
    view.belumPulang = true;
    view.status = view.terlambat ? 'Terlambat' : 'Hadir';
    view.rincian.push('Belum absen pulang');
  } else {
    view.status = view.terlambat ? 'Terlambat' : 'Hadir';
    view.rincian.push('Sedang bekerja');
  }
  if (view.terlambat) view.rincian.unshift(`Terlambat ${view.menitTerlambat} menit`);
  return view;
}

export function workedMinutes(
  view: Pick<DayEvaluation, 'hadir' | 'masukPada' | 'pulangPada' | 'tanpaPulang'>,
  now: number,
): number {
  if (!view.hadir || !view.masukPada) return 0;
  if (view.pulangPada > view.masukPada) {
    return Math.max(0, Math.round((view.pulangPada - view.masukPada) / 60_000));
  }
  if (view.tanpaPulang) return 0;
  if (now > view.masukPada) {
    return Math.max(0, Math.round((now - view.masukPada) / 60_000));
  }
  return 0;
}

export function evaluateDay(input: EvaluationInput): DayEvaluation {
  const view = evaluateDayCore(input);
  view.durasiMenit = workedMinutes(view, input.now);
  return view;
}

export interface MonthlySummary {
  hariKerja: number;
  hariTerjadwal: number;
  hadir: number;
  terlambat: number;
  menitTerlambat: number;
  pulangAwal: number;
  menitPulangAwal: number;
  lembur: number;
  menitLembur: number;
  alpa: number;
  cuti: number;
  izin: number;
  sakit: number;
  tanpaPulang: number;
  belumPulang: number;
  totalMenitKerja: number;
  tingkatKehadiran: number;
}

export function summarizeDays(days: DayEvaluation[], today: string): MonthlySummary {
  const due = days.filter((day) => day.tanggal <= today);
  const summary: MonthlySummary = {
    hariKerja: 0,
    hariTerjadwal: 0,
    hadir: 0,
    terlambat: 0,
    menitTerlambat: 0,
    pulangAwal: 0,
    menitPulangAwal: 0,
    lembur: 0,
    menitLembur: 0,
    alpa: 0,
    cuti: 0,
    izin: 0,
    sakit: 0,
    tanpaPulang: 0,
    belumPulang: 0,
    totalMenitKerja: 0,
    tingkatKehadiran: 0,
  };
  for (const day of due) {
    if (day.hariKerja) {
      summary.hariKerja += 1;
      summary.hariTerjadwal += 1;
    }
    if (day.cuti) {
      summary.cuti += 1;
      summary.hariTerjadwal += 1;
    }
    if (day.izin) {
      summary.izin += 1;
      summary.hariTerjadwal += 1;
    }
    if (day.sakit) {
      summary.sakit += 1;
      summary.hariTerjadwal += 1;
    }
    if (day.hadir) summary.hadir += 1;
    if (day.terlambat) {
      summary.terlambat += 1;
      summary.menitTerlambat += day.menitTerlambat;
    }
    if (day.pulangAwal) {
      summary.pulangAwal += 1;
      summary.menitPulangAwal += day.menitPulangAwal;
    }
    if (day.lembur) {
      summary.lembur += 1;
      summary.menitLembur += day.menitLembur;
    }
    if (day.alpa) summary.alpa += 1;
    if (day.tanpaPulang) summary.tanpaPulang += 1;
    if (day.belumPulang) summary.belumPulang += 1;
    summary.totalMenitKerja += day.durasiMenit;
  }
  summary.tingkatKehadiran = summary.hariKerja > 0 ? Math.round((summary.hadir / summary.hariKerja) * 100) : 0;
  return summary;
}

export function scheduleLabel(schedule: Pick<Schedule, 'tanggal' | 'shiftNama' | 'jamMasuk' | 'jamPulang'>): string {
  return `${shortDate(schedule.tanggal)} · ${schedule.shiftNama} (${schedule.jamMasuk}–${schedule.jamPulang})`;
}

export function epochOrZero(tanggal: string, jam: string, tz: Timezone): number {
  if (!tanggal || !jam) return 0;
  try {
    return localDateTimeToEpoch(tanggal, jam, tz);
  } catch {
    return 0;
  }
}
