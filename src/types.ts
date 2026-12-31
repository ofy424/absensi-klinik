export type Role = 'kepala' | 'admin';
export type Timezone = 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
export type AttendanceMethod = 'qr' | 'selfie';

export interface UserLite {
  id: string;
  nama: string;
  username: string;
  email?: string;
  aktif?: boolean;
}

export interface User {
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
  kuotaCutiBulanan?: number;
  tanggalDikecualikan: string[];
  terkunciSementara: boolean;
  terkunciSampai: number;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface PublicSettings {
  namaKlinik: string;
  urlPublik: string;
  zonaWaktu: Timezone;
  metodeAbsensi: AttendanceMethod;
  qrRotasiDetik: number;
}

export interface MeResponse {
  user: User;
  settings: PublicSettings;
  serverNow: number;
  sesiBerakhirPada: number;
  izin: { admin: boolean; kepala: boolean };
}

export interface AppSettings {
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

export interface SettingsAdminResponse {
  pengaturan: AppSettings;
  opsiZonaWaktu: { value: Timezone; label: string }[];
  batas: Record<string, { min: number; max: number }>;
}

export interface DayView {
  tanggal: string;
  namaHari: string;
  hariLibur: string;
  jadwalId: string;
  shiftNama: string;
  rencanaMasuk: string;
  rencanaPulang: string;
  rencanaMulai: number;
  rencanaSelesai: number;
  masukPada: number;
  pulangPada: number;
  status: string;
  rincian: string[];
  hariKerja: boolean;
  terjadwal: boolean;
  hadir: boolean;
  terlambat: boolean;
  menitTerlambat: number;
  pulangAwal: boolean;
  menitPulangAwal: number;
  lembur: boolean;
  menitLembur: number;
  alpa: boolean;
  cuti: boolean;
  izin: boolean;
  sakit: boolean;
  tanpaPulang: boolean;
  belumPulang: boolean;
  durasiMenit: number;
  fotoMasukDihapus: number;
  fotoPulangDihapus: number;
}

export interface MonthlySummary {
  hariKerja: number;
  hariTerjadwal: number;
  hadir: number;
  terlambat: number;
  menitTerlambat: number;
  pulangAwal: number;
  menitPulangAwal: number;
  lembur: number;
  menitLembur: number;
  alpa: number;
  cuti: number;
  izin: number;
  sakit: number;
  tanpaPulang: number;
  belumPulang: number;
  totalMenitKerja: number;
  tingkatKehadiran: number;
}

export interface EmployeeMonthly {
  id: string;
  nama: string;
  username: string;
  email: string;
  ringkasan: MonthlySummary;
  hari: DayView[];
}

export interface AttendanceHome {
  sekarang: number;
  tanggal: string;
  tanggalLengkap: string;
  namaHari: string;
  zonaWaktu: Timezone;
  sapaan: string;
  hariLibur: { id: string; tanggal: string; nama: string } | null;
  jadwal: {
    id: string;
    tanggal: string;
    shiftId: string;
    shiftNama: string;
    jamMasuk: string;
    jamPulang: string;
    status: string;
    rencanaMulai: number;
    rencanaSelesai: number;
  } | null;
  absensi: DayView;
  aksiUtama: 'masuk' | 'pulang' | null;
  bisaMasuk: boolean;
  bisaPulang: boolean;
  perluKoreksi: boolean;
  pesanAksi: string;
  wajibAbsen: boolean;
  jamKerja: {
    hariIniMenit: number;
    bulanIniMenit: number;
    bulan: string;
    labelBulan: string;
  };
  pengaturan: PublicSettings;
}

export interface PrepareResponse {
  jenis: 'masuk' | 'pulang';
  metode: AttendanceMethod;
  tantangan: string;
  berlakuSampai: number;
  lokasi: { id: string; nama: string };
  jarakMeter: number;
  radiusMeter: number;
  qrTipe: 'layar' | 'cetak' | '';
  jadwal: {
    id: string;
    tanggal: string;
    shiftNama: string;
    jamMasuk: string;
    jamPulang: string;
  };
}

export interface SubmitResponse {
  pesan: string;
  absensi: DayView;
}

export interface ScheduleRow {
  id: string;
  tanggal: string;
  userId: string;
  shiftId: string;
  shiftNama: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiTerlambat: number;
  status: 'kerja' | 'cuti' | 'izin' | 'sakit';
  pengajuanId: string;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface HolidayRow {
  id: string;
  tanggal: string;
  nama: string;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface SchedulesResponse {
  bulan: string;
  scope: 'mine' | 'all';
  jadwal: ScheduleRow[];
  hariLibur: HolidayRow[];
  pengguna?: UserLite[];
}

export interface HistoryResponse {
  bulan: string;
  labelBulan: string;
  zonaWaktu: Timezone;
  hariIni: string;
  karyawan: EmployeeMonthly;
}

export interface RequestHistoryItem {
  oleh: string;
  nama: string;
  aksi: string;
  catatan: string;
  waktu: number;
}

export interface RequestView {
  id: string;
  jenis: 'cuti' | 'izin' | 'sakit' | 'tukar' | 'koreksi';
  pemohonId: string;
  status: 'menunggu_rekan' | 'menunggu_kepala' | 'disetujui' | 'ditolak' | 'dibatalkan';
  data: {
    tanggalMulai?: string;
    tanggalSelesai?: string;
    jumlahHari?: number;
    jadwalSayaId?: string;
    jadwalRekanId?: string;
    rekanId?: string;
    penggantiId?: string;
    tanggal?: string;
    jamMasuk?: string;
    jamPulang?: string;
  };
  alasan: string;
  lampiranId: string;
  lampiranNama: string;
  lampiranMime: string;
  lampiranDihapus: number;
  riwayat: RequestHistoryItem[];
  dibuatPada: number;
  diperbaruiPada: number;
  pemohon: { id: string; nama: string; username: string };
  rekan: { id: string; nama: string; username: string } | null;
  pengganti: { id: string; nama: string; username: string } | null;
  jadwalSaya: ScheduleMini | null;
  jadwalRekan: ScheduleMini | null;
  lampiran: { id: string; nama: string; mime: string; dihapus: boolean } | null;
  tahapSaya: 'rekan' | 'kepala' | null;
  bisaSetujui: boolean;
  bisaBatalkan: boolean;
}

export interface ScheduleMini {
  id: string;
  tanggal: string;
  shiftNama: string;
  jamMasuk: string;
  jamPulang: string;
  status: string;
  pemilikId: string;
  pemilikNama: string;
}

export interface RequestsResponse {
  pengajuan: RequestView[];
  peran: { admin: boolean; kepala: boolean };
}

export interface RequestOptions {
  hariIni: string;
  zonaWaktu: Timezone;
  kuotaCutiBulanan: number;
  shiftSaya: string;
  wajibPengganti: boolean;
  pengganti: { id: string; nama: string; username: string; shiftNama: string }[];
  jadwalSaya: {
    id: string;
    tanggal: string;
    shiftNama: string;
    jamMasuk: string;
    jamPulang: string;
    userId: string;
  }[];
  jadwalRekan: {
    id: string;
    tanggal: string;
    shiftNama: string;
    jamMasuk: string;
    jamPulang: string;
    userId: string;
  }[];
  rekan: { id: string; nama: string; username: string }[];
  jadwalKoreksi: {
    id: string;
    tanggal: string;
    shiftNama: string;
    jamMasuk: string;
    jamPulang: string;
    userId: string;
    status: string;
    masukPada: number;
    pulangPada: number;
  }[];
}

export interface DashboardResponse {
  tanggal: string;
  tanggalLengkap: string;
  namaHari: string;
  hariLibur: HolidayRow | null;
  zonaWaktu: Timezone;
  waktuServer: number;
  ringkasan: {
    totalKaryawanAktif: number;
    dijadwalkan: number;
    hadir: number;
    terlambat: number;
    belumMasuk: number;
    cuti: number;
    izin: number;
    sakit: number;
    alpa: number;
    selesai: number;
    belumPulang: number;
    tanpaPulang: number;
    lemburMenit: number;
    totalMenitKerja: number;
  };
  karyawan: {
    pengguna: UserLite;
    jadwal: {
      id: string;
      tanggal: string;
      shiftNama: string;
      jamMasuk: string;
      jamPulang: string;
      status: string;
      lanjutan: boolean;
    } | null;
    absensi: DayView;
  }[];
}

export interface ReportResponse {
  namaKlinik: string;
  bulan: string;
  labelBulan: string;
  zonaWaktu: Timezone;
  perTanggal: string;
  dibuatPada: number;
  karyawan: EmployeeMonthly[];
  totalMenitKerja: number;
}

export interface ReportOptionsResponse {
  bulanSekarang: string;
  zonaWaktu: Timezone;
  karyawan: { id: string; nama: string; username: string }[];
}

export interface ShiftRow {
  id: string;
  nama: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiTerlambat: number;
  aktif: boolean;
  dibuatPada: number;
  diperbaruiPada: number;
}

export interface LocationRow {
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

export interface PrintQrRow {
  id: string;
  lokasiId: string;
  nama: string;
  versi: number;
  aktif: boolean;
  dibuatPada: number;
  diperbaruiPada: number;
  lokasiNama: string;
  lokasiAktif: boolean;
  payload: string;
}

