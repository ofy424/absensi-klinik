export type Role = 'kepala' | 'admin';
export type AttendanceMethod = 'qr' | 'selfie';

export type SheetName =
  | 'Pengaturan'
  | 'Pengguna'
  | 'Sesi'
  | 'Shift'
  | 'Jadwal'
  | 'HariLibur'
  | 'Lokasi'
  | 'QRCetak'
  | 'Absensi'
  | 'Pengajuan'
  | 'SaldoCuti'
  | 'EmailLog'
  | 'AuditLog';

export type ColumnType = 'string' | 'number' | 'boolean' | 'json';

export interface SheetDef {
  name: SheetName;
  columns: Record<string, ColumnType>;
}

export interface User {
  id: string;
  username: string;
  nama: string;
  email: string;
  peran: Role[];
  aktif: boolean;
  pinHash: string;
  pinSalt: string;
  fotoProfilId: string;
  fotoProfilDihapus: number;
  shiftId: string;
  hariKerja: number[];
  tanggalDikecualikan: string[];
  harusGantiPin: boolean;
  gagalLogin: number;
  terkunciSampai: number;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface Session {
  id: string;
  tokenHash: string;
  userId: string;
  kedaluwarsaPada: number;
  dicabutPada: number;
  dibuatPada: number;
}

export interface Shift {
  id: string;
  nama: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiTerlambat: number;
  aktif: boolean;
  dibuatPada: number;
  diperbaruiPada: number;
}

export type ScheduleStatus = 'kerja' | 'cuti' | 'izin' | 'sakit';

export interface Schedule {
  id: string;
  tanggal: string;
  userId: string;
  shiftId: string;
  shiftNama: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiTerlambat: number;
  status: ScheduleStatus;
  pengajuanId: string;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface Holiday {
  id: string;
  tanggal: string;
  nama: string;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface Location {
  id: string;
  nama: string;
  alamat: string;
  lintang: number;
  bujur: number;
  radiusMeter: number;
  aktif: boolean;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface PrintQr {
  id: string;
  lokasiId: string;
  nama: string;
  versi: number;
  aktif: boolean;
  dibuatPada: number;
  diperbaruiPada: number;
}

export type AttendanceStatus = 'hadir' | 'cuti' | 'izin' | 'sakit';

export interface Attendance {
  id: string;
  jadwalId: string;
  userId: string;
  tanggal: string;
  status: AttendanceStatus;
  masukPada: number;
  pulangPada: number;
  fotoMasukId: string;
  fotoPulangId: string;
  lokasiMasukId: string;
  lokasiPulangId: string;
  jarakMasuk: number;
  jarakPulang: number;
  qrMasuk: string;
  qrPulang: string;
  fotoMasukDihapus: number;
  fotoPulangDihapus: number;
  sumber: string;
  catatan: string;
  dibuatPada: number;
  diperbaruiPada: number;
}

export type RequestType = 'cuti' | 'izin' | 'sakit' | 'tukar' | 'koreksi';
export type RequestStatus =
  | 'menunggu_rekan'
  | 'menunggu_kepala'
  | 'disetujui'
  | 'ditolak'
  | 'dibatalkan';

export interface RequestData {
  tanggalMulai?: string;
  tanggalSelesai?: string;
  jadwalSayaId?: string;
  jadwalRekanId?: string;
  rekanId?: string;
  tanggal?: string;
  jamMasuk?: string;
  jamPulang?: string;
  [key: string]: unknown;
}

export interface RequestHistoryItem {
  oleh: string;
  nama: string;
  aksi: string;
  catatan: string;
  waktu: number;
}

export interface RequestRecord {
  id: string;
  jenis: RequestType;
  pemohonId: string;
  status: RequestStatus;
  data: RequestData;
  alasan: string;
  lampiranId: string;
  lampiranNama: string;
  lampiranMime: string;
  lampiranDihapus: number;
  riwayat: RequestHistoryItem[];
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface LeaveBalance {
  id: string;
  userId: string;
  tahun: number;
  kuota: number;
  terpakai: number;
  diperbaruiPada: number;
}

export interface EmailLog {
  id: string;
  kunci: string;
  jenis: string;
  referensi: string;
  penerima: string;
  subjek: string;
  isiHtml: string;
  status: 'proses' | 'terkirim' | 'gagal';
  percobaan: number;
  dibuatPada: number;
  dikirimPada: number;
  galat: string;
}

export interface AuditLog {
  id: string;
  waktu: number;
  aktorId: string;
  aksi: string;
  entitas: string;
  entitasId: string;
  detail: Record<string, unknown>;
}

export type Timezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';

export interface Settings {
  namaKlinik: string;
  urlPublik: string;
  zonaWaktu: Timezone;
  metodeAbsensi: AttendanceMethod;
  qrRotasiDetik: number;
  jendelaMasukSebelumMenit: number;
  jendelaPulangSetelahMenit: number;
  sesiJam: number;
  maksGagalLogin: number;
  kunciMenit: number;
  pengingatMasukMenit: number;
  pengingatPulangMenit: number;
  retensiBulan: number;
}

export const DEFAULT_SETTINGS: Settings = {
  namaKlinik: 'Klinik Ibu dan Anak',
  urlPublik: '',
  zonaWaktu: 'Asia/Jakarta',
  metodeAbsensi: 'qr',
  qrRotasiDetik: 30,
  jendelaMasukSebelumMenit: 60,
  jendelaPulangSetelahMenit: 240,
  sesiJam: 12,
  maksGagalLogin: 5,
  kunciMenit: 15,
  pengingatMasukMenit: 30,
  pengingatPulangMenit: 0,
  retensiBulan: 3,
};

export const SETTING_LIMITS: Record<
  Exclude<keyof Settings, 'namaKlinik' | 'urlPublik' | 'zonaWaktu' | 'metodeAbsensi'>,
  { min: number; max: number }
> = {
  qrRotasiDetik: { min: 15, max: 120 },
  jendelaMasukSebelumMenit: { min: 0, max: 240 },
  jendelaPulangSetelahMenit: { min: 30, max: 720 },
  sesiJam: { min: 1, max: 72 },
  maksGagalLogin: { min: 3, max: 10 },
  kunciMenit: { min: 1, max: 1440 },
  pengingatMasukMenit: { min: 0, max: 240 },
  pengingatPulangMenit: { min: 0, max: 120 },
  retensiBulan: { min: 1, max: 24 },
};

export interface SheetDefs {
  [key: string]: SheetDef;
}

export const SHEET_DEFS: Record<SheetName, SheetDef> = {
  Pengaturan: {
    name: 'Pengaturan',
    columns: { id: 'string', nilai: 'json' },
  },
  Pengguna: {
    name: 'Pengguna',
    columns: {
      id: 'string',
      username: 'string',
      nama: 'string',
      email: 'string',
      peran: 'json',
      aktif: 'boolean',
      pinHash: 'string',
      pinSalt: 'string',
      fotoProfilId: 'string',
      fotoProfilDihapus: 'number',
      shiftId: 'string',
      hariKerja: 'json',
      tanggalDikecualikan: 'json',
      harusGantiPin: 'boolean',
      gagalLogin: 'number',
      terkunciSampai: 'number',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  Sesi: {
    name: 'Sesi',
    columns: {
      id: 'string',
      tokenHash: 'string',
      userId: 'string',
      kedaluwarsaPada: 'number',
      dicabutPada: 'number',
      dibuatPada: 'number',
    },
  },
  Shift: {
    name: 'Shift',
    columns: {
      id: 'string',
      nama: 'string',
      jamMasuk: 'string',
      jamPulang: 'string',
      toleransiTerlambat: 'number',
      aktif: 'boolean',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  Jadwal: {
    name: 'Jadwal',
    columns: {
      id: 'string',
      tanggal: 'string',
      userId: 'string',
      shiftId: 'string',
      shiftNama: 'string',
      jamMasuk: 'string',
      jamPulang: 'string',
      toleransiTerlambat: 'number',
      status: 'string',
      pengajuanId: 'string',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  HariLibur: {
    name: 'HariLibur',
    columns: {
      id: 'string',
      tanggal: 'string',
      nama: 'string',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  Lokasi: {
    name: 'Lokasi',
    columns: {
      id: 'string',
      nama: 'string',
      alamat: 'string',
      lintang: 'number',
      bujur: 'number',
      radiusMeter: 'number',
      aktif: 'boolean',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  QRCetak: {
    name: 'QRCetak',
    columns: {
      id: 'string',
      lokasiId: 'string',
      nama: 'string',
      versi: 'number',
      aktif: 'boolean',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  Absensi: {
    name: 'Absensi',
    columns: {
      id: 'string',
      jadwalId: 'string',
      userId: 'string',
      tanggal: 'string',
      status: 'string',
      masukPada: 'number',
      pulangPada: 'number',
      fotoMasukId: 'string',
      fotoPulangId: 'string',
      lokasiMasukId: 'string',
      lokasiPulangId: 'string',
      jarakMasuk: 'number',
      jarakPulang: 'number',
      qrMasuk: 'string',
      qrPulang: 'string',
      fotoMasukDihapus: 'number',
      fotoPulangDihapus: 'number',
      sumber: 'string',
      catatan: 'string',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  Pengajuan: {
    name: 'Pengajuan',
    columns: {
      id: 'string',
      jenis: 'string',
      pemohonId: 'string',
      status: 'string',
      data: 'json',
      alasan: 'string',
      lampiranId: 'string',
      lampiranNama: 'string',
      lampiranMime: 'string',
      lampiranDihapus: 'number',
      riwayat: 'json',
      dibuatPada: 'number',
      diperbaruiPada: 'number',
    },
  },
  SaldoCuti: {
    name: 'SaldoCuti',
    columns: {
      id: 'string',
      userId: 'string',
      tahun: 'number',
      kuota: 'number',
      terpakai: 'number',
      diperbaruiPada: 'number',
    },
  },
  EmailLog: {
    name: 'EmailLog',
    columns: {
      id: 'string',
      kunci: 'string',
      jenis: 'string',
      referensi: 'string',
      penerima: 'string',
      subjek: 'string',
      isiHtml: 'string',
      status: 'string',
      percobaan: 'number',
      dibuatPada: 'number',
      dikirimPada: 'number',
      galat: 'string',
    },
  },
  AuditLog: {
    name: 'AuditLog',
    columns: {
      id: 'string',
      waktu: 'number',
      aktorId: 'string',
      aksi: 'string',
      entitas: 'string',
      entitasId: 'string',
      detail: 'json',
    },
  },
};

export const SHEET_NAMES = Object.keys(SHEET_DEFS) as SheetName[];
