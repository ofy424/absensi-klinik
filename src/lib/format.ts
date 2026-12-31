import type { DayView, Role, Timezone, User } from '../types';

const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function dateParts(tanggal: string): Date {
  const [y, m, d] = tanggal.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
}

export function formatDateLong(tanggal: string): string {
  if (!tanggal) return '-';
  const date = dateParts(tanggal);
  return `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatDateShort(tanggal: string): string {
  if (!tanggal) return '-';
  const date = dateParts(tanggal);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()].slice(0, 3)} ${date.getUTCFullYear()}`;
}

export function formatDateNarrow(tanggal: string): string {
  if (!tanggal) return '-';
  const date = dateParts(tanggal);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()].slice(0, 3)}`;
}

export function monthLabel(bulan: string): string {
  if (!bulan) return '-';
  const [y, m] = bulan.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${y}`;
}

export function weekdayName(tanggal: string): string {
  if (!tanggal) return '';
  return DAYS[dateParts(tanggal).getUTCDay()];
}

export function weekdayNarrow(tanggal: string): string {
  return weekdayName(tanggal).slice(0, 3);
}

export function addDaysToDate(tanggal: string, days: number): string {
  const date = dateParts(tanggal);
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function addMonthsToMonth(bulan: string, months: number): string {
  const [y, m] = bulan.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function todayInTimezone(timezone: Timezone, now = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function monthInTimezone(timezone: Timezone, now = Date.now()): string {
  return todayInTimezone(timezone, now).slice(0, 7);
}

export function formatTime(epochMs: number, timezone: Timezone): string {
  if (!epochMs) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date(epochMs))
    .replace('.', ':');
}

export function formatDateTime(epochMs: number, timezone: Timezone): string {
  if (!epochMs) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(new Date(epochMs))
    .replace(/\./g, ':')
    .replace(',', ' ·');
}

export function formatClock(epochMs: number, timezone: Timezone, withSeconds = false): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
    hour12: false,
  })
    .format(new Date(epochMs))
    .replace(/\./g, ':');
}

export function formatMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '0 menit';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} menit`;
  if (rest === 0) return `${hours} jam`;
  return `${hours} jam ${rest} menit`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function roleLabel(peran: Role[]): string {
  if (peran.includes('admin') && peran.includes('kepala')) return 'Admin & Kepala klinik';
  if (peran.includes('admin')) return 'Admin';
  if (peran.includes('kepala')) return 'Kepala klinik';
  return 'Karyawan';
}

export function extraRoleLabel(user: Pick<User, 'peran'>): string[] {
  const labels: string[] = [];
  if (user.peran.includes('kepala')) labels.push('Kepala klinik');
  if (user.peran.includes('admin')) labels.push('Admin');
  return labels;
}

export type Tone = 'neutral' | 'green' | 'pink' | 'yellow' | 'red' | 'blue' | 'purple';

export function statusTone(status: string): Tone {
  const normalized = status.toLowerCase();
  if (normalized.includes('alpa') || normalized === 'tanpa absen pulang') return 'red';
  if (normalized.includes('terlambat') || normalized.includes('pulang awal') || normalized.includes('belum')) return 'yellow';
  if (normalized === 'hadir' || normalized === 'disetujui' || normalized === 'selesai') return 'green';
  if (normalized === 'cuti') return 'pink';
  if (normalized === 'izin') return 'blue';
  if (normalized === 'sakit') return 'purple';
  if (normalized.includes('libur')) return 'neutral';
  if (normalized === 'ditolak') return 'red';
  if (normalized === 'dibatalkan') return 'neutral';
  return 'neutral';
}

export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ');
}

export const REQUEST_TYPE_LABEL: Record<string, string> = {
  cuti: 'Cuti',
  izin: 'Izin',
  sakit: 'Sakit',
  tukar: 'Tukar shift',
  koreksi: 'Koreksi lupa absen',
};

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  menunggu_rekan: 'Menunggu rekan',
  menunggu_kepala: 'Menunggu Kepala klinik',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
};

export const HISTORY_ACTION_LABEL: Record<string, string> = {
  diajukan: 'Pengajuan dikirim',
  disetujui_rekan: 'Disetujui rekan kerja',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan oleh pemohon',
};

export function daySummaryText(day: DayView, timezone: Timezone): string {
  if (day.hadir) {
    const inTime = day.masukPada ? formatTime(day.masukPada, timezone) : '-';
    const outTime = day.pulangPada ? formatTime(day.pulangPada, timezone) : '-';
    return `${inTime} – ${outTime}`;
  }
  if (day.cuti || day.izin || day.sakit) return day.status;
  if (day.hariLibur) return day.hariLibur;
  if (day.shiftNama) return `${day.shiftNama} · ${day.rencanaMasuk}–${day.rencanaPulang}`;
  return 'Tidak dijadwalkan';
}

export function toNumber(value: string | number, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}
