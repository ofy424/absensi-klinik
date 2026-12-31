import { fail } from './errors';
import {
  isValidDateString,
  isValidMonthString,
  isValidTimeString,
  isTimezone,
} from './time';
import type { AttendanceMethod } from './models';

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requiredString(
  value: unknown,
  field: string,
  label: string,
  options: { min?: number; max?: number; trim?: boolean } = {},
): string {
  if (typeof value !== 'string') fail('VALIDASI', `${label} wajib diisi.`, { [field]: `${label} wajib diisi.` });
  const result = options.trim === false ? value : value.trim();
  const min = options.min ?? 1;
  const max = options.max ?? 255;
  if (result.length < min) {
    const msg = min === 1 ? `${label} wajib diisi.` : `${label} minimal ${min} karakter.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  if (result.length > max) {
    const msg = `${label} maksimal ${max} karakter.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  return result;
}

export function optionalString(value: unknown, field: string, label: string, max = 500): string {
  if (value === undefined || value === null) return '';
  return requiredString(value, field, label, { min: 0, max });
}

export function requiredNumber(
  value: unknown,
  field: string,
  label: string,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(num)) {
    const msg = `${label} harus berupa angka.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  if (options.integer !== false && !Number.isInteger(num)) {
    const msg = `${label} harus berupa bilangan bulat.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  if (options.min !== undefined && num < options.min) {
    const msg = `${label} minimal ${options.min}.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  if (options.max !== undefined && num > options.max) {
    const msg = `${label} maksimal ${options.max}.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  return num;
}

export function booleanValue(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

export function emailValue(value: unknown, field = 'email', label = 'Email', required = true): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email && !required) return '';
  if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const msg = `${label} tidak valid.`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  return email;
}

export function dateValue(value: unknown, field: string, label: string): string {
  if (!isValidDateString(value)) {
    const msg = `${label} tidak valid (gunakan format YYYY-MM-DD).`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  return value;
}

export function timeValue(value: unknown, field: string, label: string): string {
  if (!isValidTimeString(value)) {
    const msg = `${label} tidak valid (gunakan format HH:mm).`;
    fail('VALIDASI', msg, { [field]: msg });
  }
  return value;
}

export function monthValue(value: unknown): string {
  if (!isValidMonthString(value)) fail('VALIDASI', 'Bulan tidak valid.', { bulan: 'Gunakan format YYYY-MM.' });
  return value;
}

export function timezoneValue(value: unknown): 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' {
  if (!isTimezone(value)) fail('VALIDASI', 'Zona waktu tidak didukung.', { zonaWaktu: 'Pilih zona waktu Indonesia.' });
  return value;
}

export function attendanceMethodValue(value: unknown): AttendanceMethod {
  if (value !== 'qr' && value !== 'selfie') {
    fail('VALIDASI', 'Metode absensi harus QR atau Selfie.', {
      metodeAbsensi: 'Pilih QR atau Selfie.',
    });
  }
  return value;
}

export function usernameValue(value: unknown): string {
  const username = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
    const msg = 'Username 3–30 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung.';
    fail('VALIDASI', msg, { username: msg });
  }
  return username;
}

export function parseJsonArray<T = string>(value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value as T[];
}
