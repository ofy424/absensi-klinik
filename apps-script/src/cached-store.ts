import type { SheetName } from './models';
import type { DataStore } from './ports';

export interface ScriptCachePort {
  get(key: string): string | null;
  getAll(keys: string[]): Record<string, string>;
  put(key: string, value: string, expirationInSeconds: number): void;
  putAll(values: Record<string, string>, expirationInSeconds: number): void;
  remove(key: string): void;
  removeAll(keys: string[]): void;
}

const CACHE_PREFIX = 'ams:sheet:v1:';
const CACHE_TTL_SECONDS = 120;
const CACHE_CHUNK_CHARS = 30_000;
const MAX_CACHE_CHUNKS = 16;

interface CacheMetadata {
  generation: string;
  chunks: number;
}

function metadataKey(sheet: SheetName): string {
  return `${CACHE_PREFIX}${sheet}:meta`;
}

function chunkKey(sheet: SheetName, generation: string, index: number): string {
  return `${CACHE_PREFIX}${sheet}:${generation}:${index}`;
}

function warnCacheFailure(operation: string, sheet: SheetName, error: unknown): void {
  console.warn(
    `[absensi-klinik] Cache ${operation} gagal untuk sheet ${sheet}:`,
    error instanceof Error ? error.name : 'unknown',
  );
}

export function clearScriptStoreCache(cache: ScriptCachePort, sheets: readonly SheetName[]): void {
  try {
    cache.removeAll(sheets.map(metadataKey));
  } catch (error) {
    console.warn(
      '[absensi-klinik] Pembersihan cache sheet gagal:',
      error instanceof Error ? error.name : 'unknown',
    );
  }
}

export class ScriptCachedStore implements DataStore {
  constructor(
    private readonly source: DataStore,
    private readonly cache: ScriptCachePort,
    private readonly ttlSeconds = CACHE_TTL_SECONDS,
  ) {}

  list<T = Record<string, unknown>>(sheet: SheetName): T[] {
    const cached = this.read(sheet);
    if (cached) return cached as T[];

    const rows = this.source.list<T>(sheet);
    this.write(sheet, rows as Record<string, unknown>[]);
    return rows;
  }

  insert(sheet: SheetName, row: Record<string, unknown>): void {
    this.source.insert(sheet, row);
    this.invalidate(sheet);
  }

  insertMany(sheet: SheetName, rows: Record<string, unknown>[]): void {
    if (this.source.insertMany) this.source.insertMany(sheet, rows);
    else for (const row of rows) this.source.insert(sheet, row);
    this.invalidate(sheet);
  }

  update(
    sheet: SheetName,
    id: string,
    patch: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const updated = this.source.update(sheet, id, patch);
    this.invalidate(sheet);
    return updated;
  }

  remove(sheet: SheetName, id: string): void {
    this.source.remove(sheet, id);
    this.invalidate(sheet);
  }

  private read(sheet: SheetName): Record<string, unknown>[] | null {
    try {
      const rawMetadata = this.cache.get(metadataKey(sheet));
      if (!rawMetadata) return null;
      const metadata = JSON.parse(rawMetadata) as Partial<CacheMetadata>;
      if (
        typeof metadata.generation !== 'string' ||
        !Number.isInteger(metadata.chunks) ||
        !metadata.chunks ||
        metadata.chunks < 1 ||
        metadata.chunks > MAX_CACHE_CHUNKS
      ) {
        this.cache.remove(metadataKey(sheet));
        return null;
      }

      const keys = Array.from({ length: metadata.chunks }, (_, index) =>
        chunkKey(sheet, metadata.generation as string, index),
      );
      const chunks = this.cache.getAll(keys);
      if (keys.some((key) => typeof chunks[key] !== 'string')) return null;

      const rows = JSON.parse(keys.map((key) => chunks[key]).join('')) as unknown;
      if (!Array.isArray(rows)) {
        this.cache.remove(metadataKey(sheet));
        return null;
      }
      return rows as Record<string, unknown>[];
    } catch (error) {
      warnCacheFailure('read', sheet, error);
      return null;
    }
  }

  private write(sheet: SheetName, rows: Record<string, unknown>[]): void {
    let serialized: string;
    try {
      serialized = JSON.stringify(rows);
    } catch (error) {
      warnCacheFailure('serialize', sheet, error);
      return;
    }
    if (serialized.length > CACHE_CHUNK_CHARS * MAX_CACHE_CHUNKS) return;

    const generation = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const chunks = Math.max(1, Math.ceil(serialized.length / CACHE_CHUNK_CHARS));
    const values: Record<string, string> = {};
    for (let index = 0; index < chunks; index += 1) {
      values[chunkKey(sheet, generation, index)] = serialized.slice(
        index * CACHE_CHUNK_CHARS,
        (index + 1) * CACHE_CHUNK_CHARS,
      );
    }

    try {
      this.cache.remove(metadataKey(sheet));
      this.cache.putAll(values, this.ttlSeconds);
      this.cache.put(
        metadataKey(sheet),
        JSON.stringify({ generation, chunks } satisfies CacheMetadata),
        this.ttlSeconds,
      );
    } catch (error) {
      try {
        this.cache.remove(metadataKey(sheet));
      } catch (removeError) {
        warnCacheFailure('invalidate', sheet, removeError);
      }
      warnCacheFailure('write', sheet, error);
    }
  }

  private invalidate(sheet: SheetName): void {
    try {
      this.cache.remove(metadataKey(sheet));
    } catch (error) {
      warnCacheFailure('invalidate', sheet, error);
    }
  }
}
