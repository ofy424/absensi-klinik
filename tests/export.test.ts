import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildReportPdf, buildReportWorkbook } from '../src/lib/export';
import type { DayView, EmployeeMonthly, MonthlySummary, ReportResponse } from '../src/types';

function day(tanggal: string, overrides: Partial<DayView> = {}): DayView {
  return {
    tanggal,
    namaHari: tanggal === '2026-01-05' ? 'Senin' : 'Selasa',
    hariLibur: '',
    jadwalId: 'jdw',
    shiftNama: 'Pagi',
    rencanaMasuk: '07:00',
    rencanaPulang: '14:00',
    rencanaMulai: 0,
    rencanaSelesai: 0,
    masukPada: 0,
    pulangPada: 0,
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
    fotoMasukDihapus: 0,
    fotoPulangDihapus: 0,
    ...overrides,
  };
}

const summary: MonthlySummary = {
  hariKerja: 2,
  hariTerjadwal: 2,
  hadir: 1,
  terlambat: 1,
  menitTerlambat: 12,
  pulangAwal: 1,
  menitPulangAwal: 5,
  lembur: 1,
  menitLembur: 20,
  alpa: 1,
  cuti: 0,
  izin: 0,
  sakit: 0,
  tanpaPulang: 0,
  belumPulang: 0,
  totalMenitKerja: 368,
  tingkatKehadiran: 50,
};

function employee(nama: string, username: string, id: string): EmployeeMonthly {
  return {
    id,
    nama,
    username,
    email: `${username}@klinik.test`,
    ringkasan: summary,
    hari: [
      day('2026-01-05', {
        hariKerja: true,
        terjadwal: true,
        hadir: true,
        terlambat: true,
        menitTerlambat: 12,
        pulangAwal: true,
        menitPulangAwal: 5,
        lembur: true,
        menitLembur: 20,
        status: 'Terlambat',
        rincian: ['Terlambat 12 menit', 'Pulang awal 5 menit', 'Lembur 20 menit'],
        masukPada: Date.UTC(2026, 0, 5, 0, 12),
        pulangPada: Date.UTC(2026, 0, 5, 6, 20),
        durasiMenit: 368,
      }),
      day('2026-01-06', { hariKerja: true, terjadwal: true, alpa: true, status: 'Alpa' }),
    ],
  };
}

const report: ReportResponse = {
  namaKlinik: 'Klinik Ibu dan Anak',
  bulan: '2026-01',
  labelBulan: 'Januari 2026',
  zonaWaktu: 'Asia/Jakarta',
  perTanggal: '2026-01-31',
  dibuatPada: Date.UTC(2026, 0, 31, 5, 0),
  karyawan: [employee('Siti Rahma', 'siti', 'usr_1'), employee('Dewi Lestari', 'dewi', 'usr_2')],
  totalMenitKerja: 736,
};

describe('ekspor laporan Excel dan PDF', () => {
  it('membuat workbook Excel dengan sheet Rekap dan Harian berisi angka yang sama', () => {
    const workbook = buildReportWorkbook(report);
    expect(workbook.SheetNames).toEqual(['Rekap', 'Harian']);
    const rekap = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets.Rekap, { header: 1 });
    expect(rekap[0][0]).toBe('Rekap Kehadiran Bulanan');
    expect(rekap[1][0]).toBe('Klinik Ibu dan Anak');
    expect(rekap[2][0]).toContain('Januari 2026');
    expect(rekap[6]).toEqual(['Siti Rahma', 'siti', 2, 1, 1, 12, 1, 5, 1, 20, 0, 0, 0, 1, 0, 368, 50]);
    expect(rekap[7][0]).toBe('Dewi Lestari');
    const harian = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets.Harian, { header: 1 });
    expect(harian[3][0]).toBe('Karyawan');
    expect(harian).toHaveLength(4 + 4);
    expect(harian[4][0]).toBe('Siti Rahma');
    expect(harian[4][10]).toBe('Terlambat');
  });

  it('membuat PDF valid dengan halaman dan seluruh karyawan dalam laporan', () => {
    const pdf = buildReportPdf(report);
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    const bytes = Buffer.from(pdf.output('arraybuffer'));
    expect(bytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(5_000);
  });
});
