import type { SheetName } from './models';

export interface DataStore {
  list<T = Record<string, unknown>>(sheet: SheetName): T[];
  insert(sheet: SheetName, row: Record<string, unknown>): void;
  insertMany?(sheet: SheetName, rows: Record<string, unknown>[]): void;
  update(sheet: SheetName, id: string, patch: Record<string, unknown>): Record<string, unknown> | null;
  remove(sheet: SheetName, id: string): void;
}

export interface FileMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
}

export interface FileContent {
  id: string;
  name: string;
  mime: string;
  size: number;
  base64: string;
}

export interface DrivePort {
  saveFile(folder: 'foto' | 'surat', name: string, mime: string, base64: string, createdAt?: number): string;
  getMeta(fileId: string): FileMeta | null;
  getContent(fileId: string): FileContent | null;
  deleteFile(fileId: string): boolean;
}

export interface MailPort {
  send(to: string, subject: string, html: string): void;
}

export interface LockPort {
  run<T>(fn: () => T): T;
}

export interface Clock {
  now(): number;
}

export interface CryptoPort {
  sha256Hex(input: string): string;
  hmacSha256Hex(input: string, secret: string): string;
  randomHex(bytes: number): string;
  base64UrlEncode(input: string): string;
  base64UrlDecode(input: string): string;
}

export interface Deps {
  store: DataStore;
  drive: DrivePort;
  mail: MailPort;
  lock: LockPort;
  clock: Clock;
  crypto: CryptoPort;
  pinRounds: number;
  appSecret: string;
  qrSecret: string;
  pinPepper: string;
}
