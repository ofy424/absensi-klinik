import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { EmployeeMonthly, ReportResponse } from '../types';
import { formatDateNarrow, formatMinutes, formatTime, weekdayName } from './format';

function summaryValues(employee: EmployeeMonthly): (string | number)[] {
  const r = employee.ringkasan;
  return [
    employee.nama,
    employee.username,
    r.hariKerja,
    r.hadir,
    r.terlambat,
    r.menitTerlambat,
    r.pulangAwal,
    r.menitPulangAwal,
    r.lembur,
    r.menitLembur,
    r.cuti,
    r.izin,
    r.sakit,
    r.alpa,
    r.tanpaPulang,
    r.totalMenitKerja,
    r.tingkatKehadiran,
  ];
}

function detailRows(report: ReportResponse, employee: EmployeeMonthly): (string | number)[][] {
  return employee.hari.map((day) => [
    employee.nama,
    employee.username,
    day.tanggal,
    day.namaHari,
    day.hariLibur || '',
    day.shiftNama || '',
    day.rencanaMasuk || '',
    day.rencanaPulang || '',
    day.masukPada ? formatTime(day.masukPada, report.zonaWaktu) : '',
    day.pulangPada ? formatTime(day.pulangPada, report.zonaWaktu) : '',
    day.status,
    day.rincian.join('; '),
    day.menitTerlambat,
    day.menitPulangAwal,
    day.menitLembur,
    day.durasiMenit,
  ]);
}

export function buildReportWorkbook(report: ReportResponse): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();
  const summaryHeader = [
    'Nama',
    'Username',
    'Hari kerja',
    'Hadir',
    'Terlambat (kali)',
    'Terlambat (menit)',
    'Pulang awal (kali)',
    'Pulang awal (menit)',
    'Lembur (kali)',
    'Lembur (menit)',
    'Cuti (hari)',
    'Izin (hari)',
    'Sakit (hari)',
    'Alpa (hari)',
    'Tanpa absen pulang',
    'Total jam kerja (menit)',
    'Kehadiran (%)',
  ];
  const summaryRows = [
    ['Rekap Kehadiran Bulanan'],
    [report.namaKlinik],
    [`Periode: ${report.labelBulan}`],
    [`Data per tanggal: ${report.perTanggal} · Zona waktu: ${report.zonaWaktu}`],
    [],
    summaryHeader,
    ...report.karyawan.map(summaryValues),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 8 } },
  ];
  summarySheet['!cols'] = [
    { wch: 28 },
    { wch: 16 },
    ...Array.from({ length: summaryHeader.length - 2 }, () => ({ wch: 14 })),
  ];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Rekap');

  const detailHeader = [
    'Karyawan',
    'Username',
    'Tanggal',
    'Hari',
    'Hari libur',
    'Shift',
    'Rencana masuk',
    'Rencana pulang',
    'Aktual masuk',
    'Aktual pulang',
    'Status',
    'Rincian',
    'Terlambat (menit)',
    'Pulang awal (menit)',
    'Lembur (menit)',
    'Jam kerja (menit)',
  ];
  const detailData = report.karyawan.flatMap((employee) => detailRows(report, employee));
  const detailSheet = XLSX.utils.aoa_to_sheet([
    [`Rekap Harian — ${report.namaKlinik}`],
    [`Periode ${report.labelBulan} · data per ${report.perTanggal}`],
    [],
    detailHeader,
    ...detailData,
  ]);
  detailSheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } },
  ];
  detailSheet['!cols'] = [
    { wch: 24 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 18 },
    { wch: 12 },
    { wch: 13 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 20 },
    { wch: 34 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(workbook, detailSheet, 'Harian');
  return workbook;
}

function pdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...');
}

type PdfWithTable = jsPDF & { lastAutoTable?: { finalY: number } };

function pdfSummaryBody(employee: EmployeeMonthly): (string | number)[][] {
  const r = employee.ringkasan;
  return [
    [
      r.hariKerja,
      r.hadir,
      r.terlambat,
      r.menitTerlambat,
      r.pulangAwal,
      r.menitPulangAwal,
      r.lembur,
      r.menitLembur,
      r.cuti,
      r.izin,
      r.sakit,
      r.alpa,
      r.tanpaPulang,
      r.totalMenitKerja,
      `${r.tingkatKehadiran}%`,
    ],
  ];
}

export function buildReportPdf(report: ReportResponse): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }) as PdfWithTable;
  const margin = 10;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const headFill = [249, 220, 231] as [number, number, number];
  const headText = [55, 38, 45] as [number, number, number];
  const greenText = [31, 107, 68] as [number, number, number];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(55, 38, 45);
  doc.text(pdfText(`${report.namaKlinik} — Rekap Kehadiran Bulanan`), margin, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(95, 108, 100);
  doc.text(
    pdfText(
      `Periode ${report.labelBulan} · data per ${report.perTanggal} · zona waktu ${report.zonaWaktu}`,
    ),
    margin,
    21.5,
  );

  report.karyawan.forEach((employee, index) => {
    if (index === 0) {
      // lanjut di halaman pertama, di bawah judul
    } else {
      doc.addPage();
    }
    let y = index === 0 ? 29 : 15;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(55, 38, 45);
    doc.text(pdfText(`${employee.nama} (${employee.username})`), margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(95, 108, 100);
    y += 5;
    doc.text(
      pdfText(
        `Kehadiran ${employee.ringkasan.tingkatKehadiran}% · ${employee.ringkasan.hadir} hadir dari ${employee.ringkasan.hariKerja} hari kerja · total jam kerja ${formatMinutes(employee.ringkasan.totalMenitKerja)} · total lembur ${formatMinutes(employee.ringkasan.menitLembur)}`,
      ),
      margin,
      y,
    );
    y += 3;
    autoTable(doc, {
      startY: y,
      head: [
        [
          'Hari kerja',
          'Hadir',
          'Terlambat',
          'Mnt telat',
          'Pulang awal',
          'Mnt awal',
          'Lembur',
          'Mnt lembur',
          'Cuti',
          'Izin',
          'Sakit',
          'Alpa',
          'Tanpa pulang',
          'Jam kerja',
          'Kehadiran',
        ],
      ],
      body: pdfSummaryBody(employee),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.3, cellPadding: 1.7, textColor: [48, 57, 52] },
      headStyles: { fillColor: headFill, textColor: headText, fontStyle: 'bold', fontSize: 7.1 },
      margin: { left: margin, right: margin },
      tableWidth: 'auto',
    });
    y = (doc.lastAutoTable?.finalY ?? y) + 7;
    autoTable(doc, {
      startY: y,
      head: [
        ['Tanggal', 'Hari', 'Shift', 'Rencana', 'Masuk', 'Pulang', 'Status', 'Telat (m)', 'Awal (m)', 'Lembur (m)', 'Jam kerja (m)'],
      ],
      body: employee.hari.map((day) => [
        formatDateNarrow(day.tanggal),
        weekdayName(day.tanggal),
        day.shiftNama || (day.hariLibur ? 'Libur' : '-'),
        day.rencanaMasuk ? `${day.rencanaMasuk}-${day.rencanaPulang}` : '-',
        day.masukPada ? formatTime(day.masukPada, report.zonaWaktu) : '-',
        day.pulangPada ? formatTime(day.pulangPada, report.zonaWaktu) : '-',
        day.status,
        day.menitTerlambat || '-',
        day.menitPulangAwal || '-',
        day.menitLembur || '-',
        day.durasiMenit || '-',
      ]),
      theme: 'striped',
      styles: { font: 'helvetica', fontSize: 7, cellPadding: 1.5, textColor: [48, 57, 52] },
      headStyles: { fillColor: [227, 244, 233], textColor: greenText, fontStyle: 'bold', fontSize: 7.1 },
      alternateRowStyles: { fillColor: [250, 252, 250] },
      margin: { left: margin, right: margin, top: 12, bottom: 12 },
      tableWidth: 'auto',
    });
    void pageWidth;
  });

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(112, 123, 117);
    doc.text(
      pdfText(`Absen Studio · ${report.labelBulan} · Halaman ${page} dari ${totalPages}`),
      margin,
      pageHeight - 5.5,
    );
  }
  return doc;
}

function clickDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

function filenameBase(bulan: string): string {
  return `rekap-kehadiran-${bulan || 'bulan'}`;
}

export function downloadReportExcel(report: ReportResponse): void {
  const workbook = buildReportWorkbook(report);
  const array = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([array], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  clickDownload(blob, `${filenameBase(report.bulan)}.xlsx`);
}

export function downloadReportPdf(report: ReportResponse): void {
  const doc = buildReportPdf(report);
  doc.save(`${filenameBase(report.bulan)}.pdf`);
}
