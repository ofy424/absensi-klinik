import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  SHEET_NAMES,
  type SheetName,
  type Timezone,
} from '../apps-script/src/models';
import type {
  Clock,
  CryptoPort,
  DataStore,
  Deps,
  DrivePort,
  FileContent,
  FileMeta,
  LockPort,
  MailPort,
} from '../apps-script/src/ports';
import { handleApiRequest, type ApiResponse } from '../apps-script/src/router';
import { hashPin, makeSalt } from '../apps-script/src/security';
import { localDateTimeToEpoch } from '../apps-script/src/time';

export class MemoryStore implements DataStore {
  readonly tables = new Map<SheetName, Record<string, unknown>[]>();

  constructor() {
    for (const name of SHEET_NAMES) this.tables.set(name, []);
  }

  list<T = Record<string, unknown>>(sheet: SheetName): T[] {
    return structuredClone(this.tables.get(sheet) || []) as T[];
  }

  insert(sheet: SheetName, row: Record<string, unknown>): void {
    const rows = this.tables.get(sheet);
    if (!rows) throw new Error(`Sheet tidak dikenal: ${sheet}`);
    if (rows.some((item) => item.id === row.id)) throw new Error(`ID ganda ${String(row.id)} di ${sheet}`);
    rows.push(structuredClone(row));
  }

  insertMany(sheet: SheetName, rowsToInsert: Record<string, unknown>[]): void {
    const rows = this.tables.get(sheet);
    if (!rows) throw new Error(`Sheet tidak dikenal: ${sheet}`);
    const ids = new Set(rows.map((item) => item.id));
    for (const row of rowsToInsert) {
      if (ids.has(row.id)) throw new Error(`ID ganda ${String(row.id)} di ${sheet}`);
      ids.add(row.id);
    }
    rows.push(...structuredClone(rowsToInsert));
  }

  update(sheet: SheetName, id: string, patch: Record<string, unknown>): Record<string, unknown> | null {
    const rows = this.tables.get(sheet) || [];
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return null;
    rows[index] = { ...rows[index], ...structuredClone(patch), id };
    return structuredClone(rows[index]);
  }

  remove(sheet: SheetName, id: string): void {
    const rows = this.tables.get(sheet) || [];
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) rows.splice(index, 1);
  }
}

export class TestClock implements Clock {
  current: number;

  constructor(start: number) {
    this.current = start;
  }

  now(): number {
    return this.current;
  }

  set(ms: number): void {
    this.current = ms;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

export class MemoryDrive implements DrivePort {
  readonly files = new Map<
    string,
    { id: string; folder: 'foto' | 'surat'; name: string; mime: string; base64: string; createdAt: number }
  >();
  private nextId = 1;

  constructor(private readonly clock: Clock) {}

  saveFile(folder: 'foto' | 'surat', name: string, mime: string, base64: string, createdAt?: number): string {
    const id = `file_${String(this.nextId).padStart(4, '0')}`;
    this.nextId += 1;
    this.files.set(id, { id, folder, name, mime, base64, createdAt: createdAt ?? this.clock.now() });
    return id;
  }

  seedFile(folder: 'foto' | 'surat', name: string, mime: string, base64: string, createdAt: number): string {
    return this.saveFile(folder, name, mime, base64, createdAt);
  }

  getMeta(fileId: string): FileMeta | null {
    const file = this.files.get(fileId);
    if (!file) return null;
    return {
      id: file.id,
      name: file.name,
      mime: file.mime,
      size: Buffer.from(file.base64, 'base64').length,
      createdAt: file.createdAt,
    };
  }

  getContent(fileId: string): FileContent | null {
    const file = this.files.get(fileId);
    if (!file) return null;
    return {
      id: file.id,
      name: file.name,
      mime: file.mime,
      size: Buffer.from(file.base64, 'base64').length,
      base64: file.base64,
    };
  }

  deleteFile(fileId: string): boolean {
    return this.files.delete(fileId);
  }
}

export class MemoryMail implements MailPort {
  sent: { to: string; subject: string; html: string }[] = [];
  attempts = 0;
  failRemaining = 0;

  send(to: string, subject: string, html: string): void {
    this.attempts += 1;
    if (this.failRemaining > 0) {
      this.failRemaining -= 1;
      throw new Error('SMTP simulasi gagal');
    }
    this.sent.push({ to, subject, html });
  }
}

export class SyncLock implements LockPort {
  calls = 0;

  run<T>(fn: () => T): T {
    this.calls += 1;
    return fn();
  }
}

export const testCrypto: CryptoPort = {
  sha256Hex(input: string): string {
    return createHash('sha256').update(input, 'utf8').digest('hex');
  },
  hmacSha256Hex(input: string, secret: string): string {
    return createHmac('sha256', secret).update(input, 'utf8').digest('hex');
  },
  randomHex(bytes: number): string {
    return randomBytes(bytes).toString('hex');
  },
  base64UrlEncode(input: string): string {
    return Buffer.from(input, 'utf8').toString('base64url');
  },
  base64UrlDecode(input: string): string {
    return Buffer.from(input, 'base64url').toString('utf8');
  },
};

export const JAKARTA: Timezone = 'Asia/Jakarta';
export const ADMIN_PIN = '123456';

export interface TestEnvironment {
  deps: Deps;
  store: MemoryStore;
  drive: MemoryDrive;
  mail: MemoryMail;
  clock: TestClock;
  lock: SyncLock;
}

export function createTestEnv(start?: number): TestEnvironment {
  const clock = new TestClock(start ?? localDateTimeToEpoch('2026-01-05', '06:00', JAKARTA));
  const store = new MemoryStore();
  const drive = new MemoryDrive(clock);
  const mail = new MemoryMail();
  const lock = new SyncLock();
  const deps: Deps = {
    store,
    drive,
    mail,
    lock,
    clock,
    crypto: testCrypto,
    pinRounds: 40,
    appSecret: 'secret-uji-aplikasi',
    qrSecret: 'secret-uji-qr',
    pinPepper: 'pepper-uji-pin',
  };
  return { deps, store, drive, mail, clock, lock };
}

export function callApi(
  env: TestEnvironment,
  action: string,
  payload: Record<string, unknown> = {},
  token?: string,
  secret?: string,
): ApiResponse {
  return handleApiRequest(env.deps, {
    secret: secret === undefined ? env.deps.appSecret : secret,
    action,
    payload,
    ...(token ? { sessionToken: token } : {}),
  });
}

export function ok<T = any>(response: ApiResponse): T {
  if (!response.ok) {
    throw new Error(`API gagal: ${JSON.stringify(response.error)}`);
  }
  return response.data as T;
}

export function expectError(response: ApiResponse, code: string): ApiResponse['error'] {
  if (response.ok) throw new Error(`Seharusnya gagal dengan kode ${code}, tetapi berhasil.`);
  if (response.error?.code !== code) {
    throw new Error(`Kode error ${response.error?.code} bukan ${code}: ${response.error?.message}`);
  }
  return response.error;
}

export function insertAdmin(env: TestEnvironment, pin = ADMIN_PIN): void {
  const now = env.clock.now();
  const salt = makeSalt(testCrypto);
  env.store.insert('Pengguna', {
    id: 'usr_admin',
    username: 'admin',
    nama: 'Admin Klinik',
    email: 'admin@klinik.test',
    peran: ['admin', 'kepala'],
    aktif: true,
    pinHash: hashPin(testCrypto, pin, salt, env.deps.pinPepper, env.deps.pinRounds),
    pinSalt: salt,
    harusGantiPin: false,
    gagalLogin: 0,
    terkunciSampai: 0,
    dibuatPada: now,
    diperbaruiPada: now,
  });
  env.store.insert('Shift', {
    id: 'shift_pagi',
    nama: 'Pagi',
    jamMasuk: '07:00',
    jamPulang: '14:00',
    toleransiTerlambat: 10,
    aktif: true,
    dibuatPada: now,
    diperbaruiPada: now,
  });
  env.store.insert('Shift', {
    id: 'shift_sore',
    nama: 'Sore',
    jamMasuk: '14:00',
    jamPulang: '20:00',
    toleransiTerlambat: 10,
    aktif: true,
    dibuatPada: now,
    diperbaruiPada: now,
  });
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    env.store.insert('Pengaturan', { id: key, nilai: value });
  }
}

export function loginAs(env: TestEnvironment, username: string, pin: string): string {
  const response = callApi(env, 'auth.login', { username, pin });
  if (!response.ok || !response.session) {
    throw new Error(`Login ${username} gagal: ${JSON.stringify(response.error)}`);
  }
  return response.session.token;
}

export function createEmployee(
  env: TestEnvironment,
  adminToken: string,
  options: {
    username: string;
    nama: string;
    email?: string;
    peran?: ('kepala' | 'admin')[];
    pin?: string;
    shiftId?: string;
    hariKerja?: number[];
  },
): { id: string; token: string; pin: string; username: string } {
  const pin = options.pin ?? '246810';
  const created = ok<{ pengguna: { id: string }; pinSementara: string }>(
    callApi(env, 'users.create', {
      username: options.username,
      nama: options.nama,
      email: options.email ?? `${options.username}@klinik.test`,
      peran: options.peran ?? [],
      aktif: true,
      ...(options.shiftId ? { shiftId: options.shiftId } : {}),
      ...(options.hariKerja ? { hariKerja: options.hariKerja } : {}),
    }, adminToken),
  );
  const tempToken = loginAs(env, options.username, created.pinSementara);
  ok(callApi(env, 'auth.changePin', { pinLama: created.pinSementara, pinBaru: pin }, tempToken));
  return { id: created.pengguna.id, token: tempToken, pin, username: options.username };
}

export function addLocation(
  env: TestEnvironment,
  adminToken: string,
  overrides: Record<string, unknown> = {},
): { id: string } {
  return ok<{ lokasi: { id: string } }>(
    callApi(env, 'locations.save', {
      nama: 'Klinik Uji',
      alamat: 'Jl. Uji',
      lintang: 0,
      bujur: 0,
      radiusMeter: 100,
      aktif: true,
      ...overrides,
    }, adminToken),
  ).lokasi;
}

export function addSchedule(
  env: TestEnvironment,
  adminToken: string,
  userId: string,
  tanggal: string,
  shiftId = 'shift_pagi',
): { id: string; jamMasuk: string; jamPulang: string } {
  return ok<{ jadwal: { id: string; jamMasuk: string; jamPulang: string } }>(
    callApi(env, 'schedules.save', { userId, tanggal, shiftId }, adminToken),
  ).jadwal;
}

export function at(tanggal: string, jam: string, timezone: Timezone = JAKARTA): number {
  return localDateTimeToEpoch(tanggal, jam, timezone);
}

export function selfieBase64(): string {
  const buffer = Buffer.alloc(2048, 0x55);
  buffer[0] = 0xff;
  buffer[1] = 0xd8;
  buffer[2] = 0xff;
  buffer[3] = 0xe0;
  buffer[buffer.length - 2] = 0xff;
  buffer[buffer.length - 1] = 0xd9;
  return buffer.toString('base64');
}

export function letterBase64(): string {
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    Buffer.alloc(400, 0x20),
    Buffer.from('\n%%EOF'),
  ]).toString('base64');
}

export function scanScreenToken(env: TestEnvironment, adminToken: string, lokasiId: string) {
  return ok<{
    token: string;
    intervalDetik: number;
    berlakuSampai: number;
    lokasi: { id: string; nama: string };
  }>(callApi(env, 'qr.screenToken', { lokasiId }, adminToken));
}

export function prepareAttendance(
  env: TestEnvironment,
  employeeToken: string,
  jenis: 'masuk' | 'pulang',
  qrToken?: string,
  lintang = 0,
  bujur = 0,
) {
  return callApi(env, 'attendance.prepare', {
    jenis,
    ...(qrToken ? { qrToken } : {}),
    lintang,
    bujur,
  }, employeeToken);
}

export function insertAttendanceDirect(
  env: TestEnvironment,
  schedule: { id: string; userId: string; tanggal: string },
  values: { masukPada: number; pulangPada?: number; status?: string },
): string {
  const id = `abs_direct_${schedule.id}`;
  env.store.insert('Absensi', {
    id,
    jadwalId: schedule.id,
    userId: schedule.userId,
    tanggal: schedule.tanggal,
    status: values.status ?? 'hadir',
    masukPada: values.masukPada,
    pulangPada: values.pulangPada ?? 0,
    fotoMasukId: '',
    fotoPulangId: '',
    lokasiMasukId: '',
    lokasiPulangId: '',
    jarakMasuk: 0,
    jarakPulang: 0,
    qrMasuk: '',
    qrPulang: '',
    fotoMasukDihapus: 0,
    fotoPulangDihapus: 0,
    sumber: 'uji',
    catatan: '',
    dibuatPada: values.masukPada,
    diperbaruiPada: values.masukPada,
  });
  return id;
}
