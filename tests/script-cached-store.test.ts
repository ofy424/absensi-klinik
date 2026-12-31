import { describe, expect, it } from 'vitest';
import { ScriptCachedStore, type ScriptCachePort } from '../apps-script/src/cached-store';
import type { SheetName } from '../apps-script/src/models';
import type { DataStore } from '../apps-script/src/ports';

class MemoryCache implements ScriptCachePort {
  private readonly values = new Map<string, string>();

  get(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  getAll(keys: string[]): Record<string, string> {
    const result: Record<string, string> = {};
    for (const key of keys) {
      const value = this.values.get(key);
      if (value !== undefined) result[key] = value;
    }
    return result;
  }

  put(key: string, value: string): void {
    this.values.set(key, value);
  }

  putAll(values: Record<string, string>): void {
    for (const [key, value] of Object.entries(values)) this.values.set(key, value);
  }

  remove(key: string): void {
    this.values.delete(key);
  }

  removeAll(keys: string[]): void {
    for (const key of keys) this.values.delete(key);
  }
}

class MemoryStore implements DataStore {
  readonly reads = new Map<SheetName, number>();
  private readonly rows = new Map<SheetName, Record<string, unknown>[]>();

  list<T = Record<string, unknown>>(sheet: SheetName): T[] {
    this.reads.set(sheet, (this.reads.get(sheet) ?? 0) + 1);
    return (this.rows.get(sheet) ?? []).map((row) => ({ ...row })) as T[];
  }

  insert(sheet: SheetName, row: Record<string, unknown>): void {
    this.rows.set(sheet, [...(this.rows.get(sheet) ?? []), { ...row }]);
  }

  insertMany(sheet: SheetName, rows: Record<string, unknown>[]): void {
    this.rows.set(sheet, [...(this.rows.get(sheet) ?? []), ...rows.map((row) => ({ ...row }))]);
  }

  update(
    sheet: SheetName,
    id: string,
    patch: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const rows = this.rows.get(sheet) ?? [];
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) return null;
    rows[index] = { ...rows[index], ...patch };
    return { ...rows[index] };
  }

  remove(sheet: SheetName, id: string): void {
    this.rows.set(
      sheet,
      (this.rows.get(sheet) ?? []).filter((row) => row.id !== id),
    );
  }
}

describe('cache sheet lintas-eksekusi', () => {
  it('membaca ulang Sheet hanya setelah cache di-invalidasi oleh perubahan', () => {
    const source = new MemoryStore();
    const cache = new MemoryCache();
    const firstExecution = new ScriptCachedStore(source, cache);
    const nextExecution = new ScriptCachedStore(source, cache);

    firstExecution.insert('Pengguna', { id: 'usr_1', nama: 'Siti' });
    expect(firstExecution.list('Pengguna')).toEqual([{ id: 'usr_1', nama: 'Siti' }]);
    expect(nextExecution.list('Pengguna')).toEqual([{ id: 'usr_1', nama: 'Siti' }]);
    expect(source.reads.get('Pengguna')).toBe(1);

    nextExecution.update('Pengguna', 'usr_1', { nama: 'Dewi' });
    expect(firstExecution.list('Pengguna')).toEqual([{ id: 'usr_1', nama: 'Dewi' }]);
    expect(source.reads.get('Pengguna')).toBe(2);

    firstExecution.remove('Pengguna', 'usr_1');
    expect(nextExecution.list('Pengguna')).toEqual([]);
    expect(source.reads.get('Pengguna')).toBe(3);
  });

  it('mengambil data dari Sheets lagi jika CacheService kehilangan item', () => {
    const source = new MemoryStore();
    const cache = new MemoryCache();
    const cachedStore = new ScriptCachedStore(source, cache);
    source.insert('Shift', { id: 'shift_pagi', nama: 'Pagi' });

    expect(cachedStore.list('Shift')).toEqual([{ id: 'shift_pagi', nama: 'Pagi' }]);
    cache.removeAll(['ams:sheet:v1:Shift:meta']);
    expect(cachedStore.list('Shift')).toEqual([{ id: 'shift_pagi', nama: 'Pagi' }]);
    expect(source.reads.get('Shift')).toBe(2);
  });
});
