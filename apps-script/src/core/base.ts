import {
  DEFAULT_SETTINGS,
  type Attendance,
  type Holiday,
  type RequestRecord,
  type Role,
  type Schedule,
  type Settings,
  type User,
} from '../models';
import type { Deps } from '../ports';
import { fail } from '../errors';
import { isTimezone, isValidDateString } from '../time';
import { defaultWorkdaysForShiftId, normalizeWorkdays } from '../schedule-defaults';

export interface PublicSettings {
  namaKlinik: string;
  urlPublik: string;
  zonaWaktu: Settings['zonaWaktu'];
  metodeAbsensi: Settings['metodeAbsensi'];
  qrRotasiDetik: number;
}

/** Admin dan Kepala klinik (pemilik/pengelola) tidak diwajibkan melakukan absensi. */
export function isAttendanceExempt(user: Pick<User, 'peran'>): boolean {
  return (
    Array.isArray(user.peran) &&
    (user.peran.includes('admin') || user.peran.includes('kepala'))
  );
}

export interface SanitizedUser {
  id: string;
  username: string;
  nama: string;
  email: string;
  peran: Role[];
  aktif: boolean;
  harusGantiPin: boolean;
  fotoProfilId: string;
  fotoProfilDihapus: number;
  shiftId: string;
  hariKerja: number[];
  tanggalDikecualikan: string[];
  terkunciSementara: boolean;
  terkunciSampai: number;
  dibuatPada: number;
  diperbaruiPada: number;
}

export class CoreBase {
  private settingsCache: Settings | null = null;

  constructor(public readonly d: Deps) {}

  now(): number {
    return this.d.clock.now();
  }

  makeId(prefix: string): string {
    return `${prefix}_${this.d.crypto.randomHex(6)}`;
  }

  getSettings(force = false): Settings {
    if (this.settingsCache && !force) return this.settingsCache;
    const rows = this.d.store.list<{ id: string; nilai: unknown }>('Pengaturan');
    const stored = new Map(rows.map((row) => [row.id, row.nilai]));
    const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (!stored.has(key)) continue;
      const value = stored.get(key);
      const fallback = DEFAULT_SETTINGS[key as keyof Settings];
      if (typeof fallback === 'number' && typeof value === 'number' && Number.isFinite(value)) {
        result[key] = value;
      } else if (typeof fallback === 'string' && typeof value === 'string') {
        result[key] = value;
      }
    }
    if (!isTimezone(result.zonaWaktu)) result.zonaWaktu = DEFAULT_SETTINGS.zonaWaktu;
    if (result.metodeAbsensi !== 'qr' && result.metodeAbsensi !== 'selfie') {
      result.metodeAbsensi = DEFAULT_SETTINGS.metodeAbsensi;
    }
    this.settingsCache = result as unknown as Settings;
    return this.settingsCache;
  }

  publicSettings(settings: Settings = this.getSettings()): PublicSettings {
    return {
      namaKlinik: settings.namaKlinik,
      urlPublik: settings.urlPublik,
      zonaWaktu: settings.zonaWaktu,
      metodeAbsensi: settings.metodeAbsensi,
      qrRotasiDetik: settings.qrRotasiDetik,
    };
  }

  findUserById(id: unknown, users?: User[]): User | undefined {
    if (typeof id !== 'string' || !id) return undefined;
    return (users ?? this.d.store.list<User>('Pengguna')).find((user) => user.id === id);
  }

  findUserByUsername(username: string, users?: User[]): User | undefined {
    const normalized = username.trim().toLowerCase();
    return (users ?? this.d.store.list<User>('Pengguna')).find(
      (user) => String(user.username).toLowerCase() === normalized,
    );
  }

  requireAdmin(user: User): void {
    if (!Array.isArray(user.peran) || !user.peran.includes('admin')) {
      fail('AKSES_DITOLAK', 'Tindakan ini hanya dapat dilakukan oleh Admin.');
    }
  }

  requireHead(user: User): void {
    if (
      !Array.isArray(user.peran) ||
      (!user.peran.includes('kepala') && !user.peran.includes('admin'))
    ) {
      fail('AKSES_DITOLAK', 'Tindakan ini hanya dapat dilakukan oleh Kepala klinik atau Admin.');
    }
  }

  requireAdminOrHead(user: User): void {
    if (
      !Array.isArray(user.peran) ||
      (!user.peran.includes('admin') && !user.peran.includes('kepala'))
    ) {
      fail('AKSES_DITOLAK', 'Tindakan ini hanya dapat dilakukan oleh Admin atau Kepala klinik.');
    }
  }

  sanitizeUser(user: User): SanitizedUser {
    const now = this.now();
    const shiftId = user.shiftId || 'shift_pagi';
    return {
      id: user.id,
      username: user.username,
      nama: user.nama,
      email: user.email,
      peran: Array.isArray(user.peran) ? user.peran : [],
      aktif: Boolean(user.aktif),
      fotoProfilId: user.fotoProfilId || '',
      fotoProfilDihapus: user.fotoProfilDihapus || 0,
      shiftId,
      hariKerja: normalizeWorkdays(user.hariKerja, defaultWorkdaysForShiftId(shiftId)),
      tanggalDikecualikan: Array.isArray(user.tanggalDikecualikan)
        ? [...new Set(user.tanggalDikecualikan.filter((value) => isValidDateString(value)))].sort()
        : [],
      harusGantiPin: Boolean(user.harusGantiPin),
      terkunciSementara: Boolean(user.terkunciSampai && user.terkunciSampai > now),
      terkunciSampai: user.terkunciSampai || 0,
      dibuatPada: user.dibuatPada || 0,
      diperbaruiPada: user.diperbaruiPada || 0,
    };
  }

  rolesFrom(value: unknown): Role[] {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) fail('VALIDASI', 'Daftar peran tidak valid.');
    const roles: Role[] = [];
    for (const raw of value) {
      if (raw !== 'kepala' && raw !== 'admin') {
        fail('VALIDASI', 'Peran tidak dikenal.');
      }
      if (!roles.includes(raw)) roles.push(raw);
    }
    return roles;
  }

  audit(
    aktorId: string,
    aksi: string,
    entitas: string,
    entitasId: string,
    detail: Record<string, unknown> = {},
  ): void {
    try {
      this.d.store.insert('AuditLog', {
        id: this.makeId('log'),
        waktu: this.now(),
        aktorId,
        aksi,
        entitas,
        entitasId,
        detail,
      });
    } catch {
      // Audit tidak boleh membatalkan tindakan utama yang sudah tersimpan.
    }
  }

  getHolidayMap(): Map<string, Holiday> {
    const map = new Map<string, Holiday>();
    for (const holiday of this.d.store.list<Holiday>('HariLibur')) map.set(holiday.tanggal, holiday);
    return map;
  }

  getScheduleById(id: unknown, rows?: Schedule[]): Schedule | undefined {
    if (typeof id !== 'string' || !id) return undefined;
    return (rows ?? this.d.store.list<Schedule>('Jadwal')).find((row) => row.id === id);
  }

  getAttendanceForSchedule(scheduleId: string, rows?: Attendance[]): Attendance | undefined {
    return (rows ?? this.d.store.list<Attendance>('Absensi')).find(
      (row) => row.jadwalId === scheduleId,
    );
  }

  revokeSessions(userId: string, exceptSessionId = ''): void {
    const now = this.now();
    const sessions = this.d.store.list<Record<string, unknown>>('Sesi');
    for (const session of sessions) {
      if (
        session.userId === userId &&
        session.id !== exceptSessionId &&
        !Number(session.dicabutPada || 0)
      ) {
        this.d.store.update('Sesi', String(session.id), { dicabutPada: now });
      }
    }
  }

  hasPendingRequestForSchedule(
    schedule: Schedule,
    requests?: RequestRecord[],
    excludeRequestId = '',
  ): boolean {
    const pending = requests ?? this.d.store.list<RequestRecord>('Pengajuan');
    return pending.some((req) => {
      if (req.id === excludeRequestId) return false;
      if (req.status !== 'menunggu_rekan' && req.status !== 'menunggu_kepala') return false;
      const data = req.data || {};
      if (req.jenis === 'tukar') {
        return data.jadwalSayaId === schedule.id || data.jadwalRekanId === schedule.id;
      }
      if (req.jenis === 'koreksi') {
        return req.pemohonId === schedule.userId && data.tanggal === schedule.tanggal;
      }
      if (req.jenis === 'cuti' || req.jenis === 'izin' || req.jenis === 'sakit') {
        return (
          req.pemohonId === schedule.userId &&
          typeof data.tanggalMulai === 'string' &&
          typeof data.tanggalSelesai === 'string' &&
          data.tanggalMulai <= schedule.tanggal &&
          schedule.tanggal <= data.tanggalSelesai
        );
      }
      return false;
    });
  }

  privateRequest(requests?: RequestRecord[]): RequestRecord[] {
    return requests ?? this.d.store.list<RequestRecord>('Pengajuan');
  }

  pendingRequests(requests?: RequestRecord[]): RequestRecord[] {
    return this.privateRequest(requests).filter(
      (req) => req.status === 'menunggu_rekan' || req.status === 'menunggu_kepala',
    );
  }
}
