import type { Schedule, Timezone } from './models';
import { fail } from './errors';

export const TIMEZONE_OFFSETS: Record<Timezone, number> = {
  'Asia/Jakarta': 7 * 60,
  'Asia/Makassar': 8 * 60,
  'Asia/Jayapura': 9 * 60,
};

export const TIMEZONE_OPTIONS: { value: Timezone; label: string }[] = [
  { value: 'Asia/Jakarta', label: 'WIB — Asia/Jakarta (UTC+7)' },
  { value: 'Asia/Makassar', label: 'WITA — Asia/Makassar (UTC+8)' },
  { value: 'Asia/Jayapura', label: 'WIT — Asia/Jayapura (UTC+9)' },
];

export const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const MONTH_NAMES = [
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

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

export function isTimezone(value: unknown): value is Timezone {
  return typeof value === 'string' && value in TIMEZONE_OFFSETS;
}

export function offsetMinutes(tz: Timezone): number {
  return TIMEZONE_OFFSETS[tz];
}

export function localParts(ms: number, tz: Timezone): LocalParts {
  const shifted = new Date(ms + offsetMinutes(tz) * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function dateStringFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

export function localDate(ms: number, tz: Timezone): string {
  const p = localParts(ms, tz);
  return dateStringFromParts(p.year, p.month, p.day);
}

export function localTime(ms: number, tz: Timezone): string {
  const p = localParts(ms, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function localDateTime(ms: number, tz: Timezone): string {
  return `${localDate(ms, tz)} ${localTime(ms, tz)}`;
}

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isValidMonthString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function localDateTimeToEpoch(tanggal: string, jam: string, tz: Timezone): number {
  if (!isValidDateString(tanggal) || !isValidTimeString(jam)) {
    fail('FORMAT_WAKTU', 'Tanggal atau jam tidak valid.');
  }
  const [y, m, d] = tanggal.split('-').map(Number);
  const [hh, mm] = jam.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0) - offsetMinutes(tz) * 60_000;
}

function utcDateFromString(tanggal: string): Date {
  if (!isValidDateString(tanggal)) fail('FORMAT_TANGGAL', 'Tanggal tidak valid.');
  const [y, m, d] = tanggal.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDaysDate(tanggal: string, days: number): string {
  const date = utcDateFromString(tanggal);
  date.setUTCDate(date.getUTCDate() + days);
  return dateStringFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function addMonthsDate(tanggal: string, months: number): string {
  const date = utcDateFromString(tanggal);
  const originalDay = date.getUTCDate();
  const targetMonth = date.getUTCMonth() + months;
  const targetYear = date.getUTCFullYear() + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  return dateStringFromParts(targetYear, normalizedMonth + 1, Math.min(originalDay, lastDay));
}

export function weekdayOf(tanggal: string): number {
  return utcDateFromString(tanggal).getUTCDay();
}

export function monthDates(bulan: string): string[] {
  if (!isValidMonthString(bulan)) fail('FORMAT_BULAN', 'Bulan harus berformat YYYY-MM.');
  const year = Number(bulan.slice(0, 4));
  const month = Number(bulan.slice(5, 7));
  const total = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const result: string[] = [];
  for (let day = 1; day <= total; day += 1) result.push(dateStringFromParts(year, month, day));
  return result;
}

export function monthLabel(bulan: string): string {
  if (!isValidMonthString(bulan)) return bulan;
  return `${MONTH_NAMES[Number(bulan.slice(5, 7)) - 1]} ${bulan.slice(0, 4)}`;
}

export function indonesianDate(tanggal: string): string {
  if (!isValidDateString(tanggal)) return tanggal;
  const p = localParts(localDateTimeToEpoch(tanggal, '12:00', 'Asia/Jakarta'), 'Asia/Jakarta');
  return `${DAY_NAMES[p.weekday]}, ${p.day} ${MONTH_NAMES[p.month - 1]} ${p.year}`;
}

export function shortDate(tanggal: string): string {
  if (!isValidDateString(tanggal)) return tanggal;
  const [y, m, d] = tanggal.split('-').map(Number);
  return `${d} ${MONTH_NAMES[m - 1].slice(0, 3)} ${y}`;
}

export function scheduleBounds(
  schedule: Pick<Schedule, 'tanggal' | 'jamMasuk' | 'jamPulang'>,
  tz: Timezone,
): { mulai: number; selesai: number } {
  const mulai = localDateTimeToEpoch(schedule.tanggal, schedule.jamMasuk, tz);
  const endDate = schedule.jamPulang <= schedule.jamMasuk ? addDaysDate(schedule.tanggal, 1) : schedule.tanggal;
  const selesai = localDateTimeToEpoch(endDate, schedule.jamPulang, tz);
  return { mulai, selesai };
}

export function daysBetweenInclusive(start: string, end: string): number {
  const a = utcDateFromString(start).getTime();
  const b = utcDateFromString(end).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}

export function timeToMinutes(time: string): number {
  if (!isValidTimeString(time)) return 0;
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}
