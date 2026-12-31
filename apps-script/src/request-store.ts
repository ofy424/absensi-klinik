import type { SheetName } from './models';
import type { DataStore } from './ports';

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as T;
  if (value && typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) copy[key] = cloneValue(nested);
    return copy as T;
  }
  return value;
}

export class RequestCachedStore implements DataStore {
  private readonly cache = new Map<SheetName, Record<string, unknown>[]>();

  constructor(private readonly source: DataStore) {}

  list<T = Record<string, unknown>>(sheet: SheetName): T[] {
    let rows = this.cache.get(sheet);
    if (!rows) {
      rows = this.source.list(sheet);
      this.cache.set(sheet, rows);
    }
    return rows.map(cloneValue) as T[];
  }

  insert(sheet: SheetName, row: Record<string, unknown>): void {
    this.source.insert(sheet, row);
    this.cache.delete(sheet);
  }

  insertMany(sheet: SheetName, rows: Record<string, unknown>[]): void {
    if (this.source.insertMany) this.source.insertMany(sheet, rows);
    else for (const row of rows) this.source.insert(sheet, row);
    this.cache.delete(sheet);
  }

  update(
    sheet: SheetName,
    id: string,
    patch: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const updated = this.source.update(sheet, id, patch);
    this.cache.delete(sheet);
    return updated;
  }

  remove(sheet: SheetName, id: string): void {
    this.source.remove(sheet, id);
    this.cache.delete(sheet);
  }
}
