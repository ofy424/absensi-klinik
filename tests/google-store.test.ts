import { describe, expect, it } from 'vitest';
import { normalizeLegacyDateCell } from '../apps-script/src/google/store';

describe('normalisasi sel tanggal/jam lama dari Google Sheets', () => {
  it('mengubah objek Date jam menjadi HH:mm', () => {
    expect(normalizeLegacyDateCell(new Date(1899, 11, 30, 7, 5))).toBe('07:05');
    expect(normalizeLegacyDateCell(new Date(1899, 11, 30, 14, 0))).toBe('14:00');
    expect(normalizeLegacyDateCell(new Date(1899, 11, 30, 20, 30))).toBe('20:30');
  });

  it('mengubah objek Date tanggal menjadi YYYY-MM-DD', () => {
    expect(normalizeLegacyDateCell(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(normalizeLegacyDateCell(new Date(2026, 11, 25))).toBe('2026-12-25');
  });

  it('mengembalikan string kosong untuk Date yang tidak valid', () => {
    expect(normalizeLegacyDateCell(new Date('bukan tanggal'))).toBe('');
  });
});
