import { describe, expect, it } from 'vitest';
import { evaluateDay, summarizeDays, type EvaluationInput } from '../apps-script/src/evaluation';
import type { Attendance, Schedule } from '../apps-script/src/models';
import { DEFAULT_SETTINGS } from '../apps-script/src/models';
import {
  addMonthsDate,
  localDate,
  localDateTimeToEpoch,
  localTime,
  scheduleBounds,
} from '../apps-script/src/time';
import { JAKARTA } from './fakes';

const settings = { ...DEFAULT_SETTINGS, zonaWaktu: JAKARTA };

function schedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: 'jdw_1',
    tanggal: '2026-01-05',
    userId: 'usr_1',
    shiftId: 'shift_pagi',
    shiftNama: 'Pagi',
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiTerlambat: 10,
    status: 'kerja',
    pengajuanId: '',
    dibuatPada: 0,
    diperbaruiPada: 0,
    ...overrides,
  };
}

function attendance(masuk: string, pulang: string, tanggal = '2026-01-05', overrides: Partial<Attendance> = {}): Attendance {
  return {
    id: 'abs_1',
    jadwalId: 'jdw_1',
    userId: 'usr_1',
    tanggal,
    status: 'hadir',
    masukPada: masuk ? localDateTimeToEpoch(tanggal, masuk, JAKARTA) : 0,
    pulangPada: pulang ? localDateTimeToEpoch(tanggal, pulang, JAKARTA) : 0,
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
    sumber: 'uji',
    catatan: '',
    dibuatPada: 0,
    diperbaruiPada: 0,
    ...overrides,
  };
}

function evaluate(partial: Partial<EvaluationInput> & { now: number }) {
  const record = partial.schedule === undefined ? schedule() : partial.schedule;
  return evaluateDay({
    schedule: record,
    attendance: partial.attendance ?? null,
    holiday: partial.holiday ?? null,
    now: partial.now,
    today: partial.today ?? '2026-01-05',
    settings,
    tz: JAKARTA,
  });
}

describe('Aturan waktu: toleransi, pulang awal, lembur, alpa, dan hari libur', () => {
  it('tidak menandai terlambat sampai batas toleransi, lalu menghitung selisih dari jam mulai', () => {
    const tepat = evaluate({ now: localDateTimeToEpoch('2026-01-05', '07:10', JAKARTA), attendance: attendance('07:10', '14:00') });
    expect(tepat.terlambat).toBe(false);
    expect(tepat.status).toBe('Hadir');
    const lewat = evaluate({ now: localDateTimeToEpoch('2026-01-05', '14:01', JAKARTA), attendance: attendance('07:11', '14:00') });
    expect(lewat.terlambat).toBe(true);
    expect(lewat.menitTerlambat).toBe(11);
    expect(lewat.status).toBe('Terlambat');
  });

  it('menghitung pulang awal dan lembur dari jam selesai shift', () => {
    const early = evaluate({ now: localDateTimeToEpoch('2026-01-05', '13:50', JAKARTA), attendance: attendance('07:00', '13:50') });
    expect(early.pulangAwal).toBe(true);
    expect(early.menitPulangAwal).toBe(10);
    expect(early.lembur).toBe(false);
    const over = evaluate({ now: localDateTimeToEpoch('2026-01-05', '14:25', JAKARTA), attendance: attendance('07:00', '14:25') });
    expect(over.lembur).toBe(true);
    expect(over.menitLembur).toBe(25);
    expect(over.rincian.join(' ')).toContain('Lembur 25 menit');
  });

  it('menilai alpa setelah shift berakhir, belum masuk sebelum selesai, dan tidak alpa pada hari libur', () => {
    const beforeEnd = evaluate({ now: localDateTimeToEpoch('2026-01-05', '13:55', JAKARTA) });
    expect(beforeEnd.status).toBe('Belum Masuk');
    expect(beforeEnd.alpa).toBe(false);
    const afterEnd = evaluate({ now: localDateTimeToEpoch('2026-01-05', '14:05', JAKARTA) });
    expect(afterEnd.status).toBe('Alpa');
    expect(afterEnd.alpa).toBe(true);
    const holiday = evaluate({
      now: localDateTimeToEpoch('2026-01-05', '15:00', JAKARTA),
      holiday: { id: 'libur_1', tanggal: '2026-01-05', nama: 'Hari Libur Uji', dibuatPada: 0, diperbaruiPada: 0 },
    });
    expect(holiday.status).toBe('Hari Libur');
    expect(holiday.alpa).toBe(false);
  });

  it('mengakui cuti, izin, dan sakit yang disetujui tanpa menghitung alpa', () => {
    for (const status of ['cuti', 'izin', 'sakit'] as const) {
      const view = evaluate({
        now: localDateTimeToEpoch('2026-01-06', '12:00', JAKARTA),
        schedule: schedule({ status }),
        today: '2026-01-06',
      });
      expect(view.status).toBe(status[0].toUpperCase() + status.slice(1));
      expect(view[status]).toBe(true);
      expect(view.alpa).toBe(false);
    }
  });

  it('membedakan belum absen pulang dan tanpa absen pulang setelah jendela pulang berakhir', () => {
    const afterShift = evaluate({ now: localDateTimeToEpoch('2026-01-05', '14:30', JAKARTA), attendance: attendance('07:00', '') });
    expect(afterShift.hadir).toBe(true);
    expect(afterShift.belumPulang).toBe(true);
    expect(afterShift.tanpaPulang).toBe(false);
    const afterWindow = evaluate({ now: localDateTimeToEpoch('2026-01-05', '18:01', JAKARTA), attendance: attendance('07:00', '') });
    expect(afterWindow.tanpaPulang).toBe(true);
    expect(afterWindow.status).toBe('Tanpa absen pulang');
  });

  it('merekap hanya hari yang sudah jatuh tempo dan menghitung tingkat kehadiran', () => {
    const due = evaluate({
      now: localDateTimeToEpoch('2026-01-06', '15:00', JAKARTA),
      today: '2026-01-06',
      attendance: { ...attendance('07:05', '14:20'), id: 'abs_1' },
    });
    const day2 = evaluate({
      now: localDateTimeToEpoch('2026-01-06', '15:00', JAKARTA),
      today: '2026-01-06',
      schedule: schedule({ id: 'jdw_2', tanggal: '2026-01-06' }),
    });
    const future = evaluate({
      now: localDateTimeToEpoch('2026-01-06', '15:00', JAKARTA),
      today: '2026-01-06',
      schedule: schedule({ id: 'jdw_3', tanggal: '2026-01-07' }),
    });
    const summary = summarizeDays([due, day2, future], '2026-01-06');
    expect(summary.hariKerja).toBe(2);
    expect(summary.hadir).toBe(1);
    expect(summary.lembur).toBe(1);
    expect(summary.menitLembur).toBe(20);
    expect(summary.alpa).toBe(1);
    expect(summary.tingkatKehadiran).toBe(50);
  });
});

describe('Zona waktu dan tanggal', () => {
  it('mengonversi waktu lokal Asia/Jakarta, Makassar, dan Jayapura dengan offset yang benar', () => {
    const wib = localDateTimeToEpoch('2026-01-05', '07:00', 'Asia/Jakarta');
    const wita = localDateTimeToEpoch('2026-01-05', '08:00', 'Asia/Makassar');
    const wit = localDateTimeToEpoch('2026-01-05', '09:00', 'Asia/Jayapura');
    expect(wib).toBe(wita);
    expect(wita).toBe(wit);
    expect(localDate(wib, 'Asia/Jakarta')).toBe('2026-01-05');
    expect(localTime(wib, 'Asia/Jayapura')).toBe('09:00');
  });

  it('menangani shift melewati tengah malam dan aritmetika bulan', () => {
    const overnight = schedule({ tanggal: '2026-01-05', jamMasuk: '22:00', jamPulang: '06:00' });
    const bounds = scheduleBounds(overnight, JAKARTA);
    expect(localTime(bounds.selesai, JAKARTA)).toBe('06:00');
    expect(localDate(bounds.selesai, JAKARTA)).toBe('2026-01-06');
    expect(addMonthsDate('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsDate('2024-02-29', 12)).toBe('2025-02-28');
  });
});
