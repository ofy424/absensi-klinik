export const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const ALL_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
export const SORE_WEEKDAYS = [1, 2, 3, 4, 5, 6];

export interface ShiftLike {
  id?: string;
  nama?: string;
  jamMasuk?: string;
}

/** Shift sore adalah shift yang dimulai siang (default 14:00–20:00). */
export function isSoreShift(shift: ShiftLike | null | undefined): boolean {
  if (!shift) return false;
  const name = String(shift.nama || '').toLowerCase();
  const start = String(shift.jamMasuk || '');
  return shift.id === 'shift_sore' || name.includes('sore') || (start !== '' && start >= '12:00');
}

export function defaultWorkdaysForShift(shift: ShiftLike | null | undefined): number[] {
  return isSoreShift(shift) ? [...SORE_WEEKDAYS] : [...ALL_WEEKDAYS];
}

export function defaultWorkdaysForShiftId(shiftId: string | undefined | null): number[] {
  return shiftId === 'shift_sore' ? [...SORE_WEEKDAYS] : [...ALL_WEEKDAYS];
}

/** Urutkan hari dalam urutan Senin–Minggu dan buang nilai tidak valid. */
export function normalizeWorkdays(value: unknown, fallback: number[] = []): number[] {
  const source = Array.isArray(value) ? value.map(Number) : [];
  const valid = new Set(source.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6));
  const ordered = WEEKDAY_ORDER.filter((day) => valid.has(day));
  return ordered.length > 0 ? ordered : [...fallback];
}
