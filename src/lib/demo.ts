import type {
  AppSettings,
  DayView,
  EmployeeMonthly,
  HolidayRow,
  LocationRow,
  MonthlySummary,
  PublicSettings,
  ScheduleRow,
  ShiftRow,
  User,
} from '../types';

const DEMO_ENABLED_KEY = 'absensi-klinik:demo-enabled';
const DEMO_STATE_KEY = 'absensi-klinik:demo-state:v1';
const DEMO_SESSION_KEY = 'absensi-klinik:demo-user';

export const DEMO_ACCOUNTS = [
  { role: 'Admin Klinik', name: 'Admin Demo', username: 'admin.demo', pin: '123456' },
  { role: 'Contoh Karyawan', name: 'Siti Rahma', username: 'karyawan.demo', pin: '123456' },
] as const;

interface DemoState {
  version: 1;
  users: User[];
  pins: Record<string, string>;
  settings: AppSettings;
  shifts: ShiftRow[];
  schedules: ScheduleRow[];
  holidays: HolidayRow[];
  locations: LocationRow[];
  checkedIn: string[];
  requests: Record<string, unknown>[];
}

function browserStorage(): Storage {
  if (typeof window === 'undefined') throw new Error('Mode demo hanya tersedia di browser.');
  return window.localStorage;
}

export function isDemoMode(): boolean {
  if (import.meta.env.VITE_DEMO_MODE === 'true') return true;
  if (typeof window === 'undefined') return false;
  if (window.location.hostname.endsWith('.github.io')) return true;
  const storage = browserStorage();
  if (new URLSearchParams(window.location.search).get('demo') === '1') {
    storage.setItem(DEMO_ENABLED_KEY, 'true');
    return true;
  }
  return storage.getItem(DEMO_ENABLED_KEY) === 'true';
}

export function resetDemoData(): void {
  const storage = browserStorage();
  storage.removeItem(DEMO_STATE_KEY);
  storage.removeItem(DEMO_SESSION_KEY);
  storage.setItem(DEMO_ENABLED_KEY, 'true');
}

function now(): number {
  return Date.now();
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function currentMonth(): string {
  return dateKey(new Date()).slice(0, 7);
}

function monthLabel(month: string): string {
  const [year, value] = month.split('-').map(Number);
  return new Date(year, value - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function dateInMonth(month: string, day: number): string {
  const [year, value] = month.split('-').map(Number);
  const maxDay = new Date(year, value, 0).getDate();
  return dateKey(new Date(year, value - 1, Math.min(day, maxDay)));
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isFinite(parsed.getTime()) && dateKey(parsed) === value;
}

function scheduleFor(state: DemoState, userId: string, tanggal: string, shiftId: string, existing?: ScheduleRow): ScheduleRow {
  const shift = state.shifts.find((item) => item.id === shiftId && item.aktif);
  if (!shift) throw new Error('Shift aktif tidak ditemukan.');
  const timestamp = now();
  return {
    id: existing?.id || `demo-jadwal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    tanggal,
    userId,
    shiftId: shift.id,
    shiftNama: shift.nama,
    jamMasuk: shift.jamMasuk,
    jamPulang: shift.jamPulang,
    toleransiTerlambat: shift.toleransiTerlambat,
    status: 'kerja',
    pengajuanId: '',
    dibuatPada: existing?.dibuatPada || timestamp,
    diperbaruiPada: timestamp,
  };
}

function makeUser(
  id: string,
  username: string,
  name: string,
  email: string,
  roles: User['peran'],
  shiftId: string,
): User {
  const timestamp = now();
  return {
    id,
    username,
    nama: name,
    email,
    peran: roles,
    aktif: true,
    harusGantiPin: false,
    fotoProfilId: '',
    fotoProfilDihapus: 0,
    shiftId,
    hariKerja: [1, 2, 3, 4, 5, 6],
    kuotaCutiBulanan: 4,
    tanggalDikecualikan: [],
    terkunciSementara: false,
    terkunciSampai: 0,
    dibuatPada: timestamp,
    diperbaruiPada: timestamp,
  };
}

function seedState(): DemoState {
  const timestamp = now();
  const month = currentMonth();
  const employeeId = 'demo-karyawan-1';
  const today = new Date();
  const monthLength = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const firstScheduleDay = Math.max(1, Math.min(today.getDate() - 1, monthLength - 2));
  return {
    version: 1,
    users: [
      makeUser('demo-admin', 'admin.demo', 'Admin Demo', 'admin@klinik.demo', ['admin', 'kepala'], 'shift-pagi'),
      makeUser(employeeId, 'karyawan.demo', 'Siti Rahma', 'siti@klinik.demo', [], 'shift-pagi'),
    ],
    pins: { 'admin.demo': '123456', 'karyawan.demo': '123456' },
    settings: {
      namaKlinik: 'Klinik Ibu dan Anak',
      urlPublik: '',
      zonaWaktu: 'Asia/Jakarta',
      metodeAbsensi: 'qr',
      qrRotasiDetik: 30,
      jendelaMasukSebelumMenit: 60,
      jendelaPulangSetelahMenit: 120,
      sesiJam: 12,
      maksGagalLogin: 5,
      kunciMenit: 15,
      pengingatMasukMenit: 15,
      pengingatPulangMenit: 30,
      retensiBulan: 12,
    },
    shifts: [
      { id: 'shift-pagi', nama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00', toleransiTerlambat: 10, aktif: true, dibuatPada: timestamp, diperbaruiPada: timestamp },
      { id: 'shift-sore', nama: 'Sore', jamMasuk: '14:00', jamPulang: '20:00', toleransiTerlambat: 10, aktif: true, dibuatPada: timestamp, diperbaruiPada: timestamp },
    ],
    schedules: [0, 1, 2].map((offset) => ({
      id: `demo-jadwal-${offset}`,
      tanggal: dateInMonth(month, firstScheduleDay + offset),
      userId: employeeId,
      shiftId: 'shift-pagi',
      shiftNama: 'Pagi',
      jamMasuk: '07:00',
      jamPulang: '14:00',
      toleransiTerlambat: 10,
      status: 'kerja',
      pengajuanId: '',
      dibuatPada: timestamp,
      diperbaruiPada: timestamp,
    })),
    holidays: [],
    locations: [
      { id: 'demo-lokasi-1', nama: 'Klinik Utama', alamat: 'Lokasi simulasi', lintang: -6.2, bujur: 106.8, radiusMeter: 100, aktif: true, dibuatPada: timestamp, diperbaruiPada: timestamp },
    ],
    checkedIn: [],
    requests: [],
  };
}

function saveState(state: DemoState): void {
  browserStorage().setItem(DEMO_STATE_KEY, JSON.stringify(state));
}

function readState(): DemoState {
  const storage = browserStorage();
  const serialized = storage.getItem(DEMO_STATE_KEY);
  if (!serialized) {
    const state = seedState();
    saveState(state);
    return state;
  }
  let state: unknown;
  try {
    state = JSON.parse(serialized);
  } catch {
    throw new Error('Data simulasi rusak. Gunakan tombol reset data demo untuk memulai kembali.');
  }
  if (
    typeof state !== 'object' ||
    state === null ||
    !('version' in state) ||
    state.version !== 1 ||
    !('users' in state) ||
    !Array.isArray(state.users) ||
    !('pins' in state) ||
    typeof state.pins !== 'object' ||
    !('settings' in state) ||
    typeof state.settings !== 'object'
  ) {
    throw new Error('Versi data simulasi tidak valid. Gunakan tombol reset data demo untuk memulai kembali.');
  }
  return state as DemoState;
}

function publicSettings(settings: AppSettings): PublicSettings {
  return {
    namaKlinik: settings.namaKlinik,
    urlPublik: settings.urlPublik,
    zonaWaktu: settings.zonaWaktu,
    metodeAbsensi: settings.metodeAbsensi,
    qrRotasiDetik: settings.qrRotasiDetik,
  };
}

function userForSession(state: DemoState): User {
  const userId = browserStorage().getItem(DEMO_SESSION_KEY);
  const user = state.users.find((item) => item.id === userId && item.aktif);
  if (!user) throw new Error('Silakan masuk menggunakan akun demo.');
  return user;
}

function dayView(
  tanggal: string,
  overrides: Partial<DayView> = {},
): DayView {
  const date = new Date(`${tanggal}T12:00:00`);
  const name = date.toLocaleDateString('id-ID', { weekday: 'long' });
  return {
    tanggal,
    namaHari: name.charAt(0).toUpperCase() + name.slice(1),
    hariLibur: '',
    jadwalId: `demo-jadwal-${tanggal}`,
    shiftNama: 'Pagi',
    rencanaMasuk: '07:00',
    rencanaPulang: '14:00',
    rencanaMulai: 0,
    rencanaSelesai: 0,
    masukPada: 0,
    pulangPada: 0,
    status: 'Belum Masuk',
    rincian: [],
    hariKerja: true,
    terjadwal: true,
    hadir: false,
    terlambat: false,
    menitTerlambat: 0,
    pulangAwal: false,
    menitPulangAwal: 0,
    lembur: false,
    menitLembur: 0,
    alpa: false,
    cuti: false,
    izin: false,
    sakit: false,
    tanpaPulang: false,
    belumPulang: false,
    durasiMenit: 0,
    fotoMasukDihapus: 0,
    fotoPulangDihapus: 0,
    ...overrides,
  };
}

function summary(): MonthlySummary {
  return {
    hariKerja: 5,
    hariTerjadwal: 5,
    hadir: 4,
    terlambat: 1,
    menitTerlambat: 12,
    pulangAwal: 0,
    menitPulangAwal: 0,
    lembur: 1,
    menitLembur: 35,
    alpa: 0,
    cuti: 1,
    izin: 0,
    sakit: 0,
    tanpaPulang: 0,
    belumPulang: 0,
    totalMenitKerja: 1_940,
    tingkatKehadiran: 80,
  };
}

function employeeMonthly(user: User, month: string): EmployeeMonthly {
  const dates = [dateInMonth(month, 2), dateInMonth(month, 3), dateInMonth(month, 4)];
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    email: user.email,
    ringkasan: summary(),
    hari: dates.map((date, index) => dayView(date, index < 2
      ? { status: index === 0 ? 'Hadir' : 'Terlambat', hadir: true, terlambat: index === 1, masukPada: now() - index * 86_400_000, durasiMenit: 420 }
      : { status: 'Cuti', cuti: true, terjadwal: true })),
  };
}

function homeData(state: DemoState, user: User) {
  const today = dateKey(new Date());
  const hasCheckedIn = state.checkedIn.includes(user.id);
  const exempt = user.peran.includes('admin') || user.peran.includes('kepala');
  const start = new Date(`${today}T07:00:00+07:00`).getTime();
  const end = new Date(`${today}T14:00:00+07:00`).getTime();
  return {
    sekarang: now(),
    tanggal: today,
    tanggalLengkap: new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    namaHari: new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long' }),
    zonaWaktu: state.settings.zonaWaktu,
    sapaan: 'Selamat pagi',
    hariLibur: null,
    jadwal: exempt ? null : {
      id: `demo-jadwal-${today}`,
      tanggal: today,
      shiftId: 'shift-pagi',
      shiftNama: 'Pagi',
      jamMasuk: '07:00',
      jamPulang: '14:00',
      status: 'kerja',
      rencanaMulai: start,
      rencanaSelesai: end,
    },
    absensi: dayView(today, {
      jadwalId: exempt ? '' : `demo-jadwal-${today}`,
      status: hasCheckedIn ? 'Hadir' : 'Belum Masuk',
      hadir: hasCheckedIn,
      masukPada: hasCheckedIn ? now() - 3_600_000 : 0,
      durasiMenit: hasCheckedIn ? 60 : 0,
    }),
    aksiUtama: exempt ? null : hasCheckedIn ? 'pulang' : 'masuk',
    bisaMasuk: !exempt && !hasCheckedIn,
    bisaPulang: !exempt && hasCheckedIn,
    perluKoreksi: false,
    pesanAksi: exempt ? 'Akun demo Admin tidak diwajibkan melakukan absensi.' : 'Ini simulasi lokal; absensi tidak dikirim ke klinik mana pun.',
    wajibAbsen: !exempt,
    jamKerja: { hariIniMenit: hasCheckedIn ? 60 : 0, bulanIniMenit: 1_940, bulan: currentMonth(), labelBulan: monthLabel(currentMonth()) },
    pengaturan: publicSettings(state.settings),
  };
}

function demoSchedules(state: DemoState, user: User, month: string, scope: 'mine' | 'all') {
  const dates = [1, 2, 3, 4, 5].map((day) => dateInMonth(month, day));
  const schedules = state.schedules
    .filter((row) => row.tanggal.startsWith(month) && (scope === 'all' || row.userId === user.id));
  const result = schedules.length ? schedules : dates.map((tanggal, index) => ({
    id: `demo-jadwal-${user.id}-${tanggal}`,
    tanggal,
    userId: user.id,
    shiftId: 'shift-pagi',
    shiftNama: index === 4 ? 'Sore' : 'Pagi',
    jamMasuk: index === 4 ? '14:00' : '07:00',
    jamPulang: index === 4 ? '20:00' : '14:00',
    toleransiTerlambat: 10,
    status: 'kerja' as const,
    pengajuanId: '',
    dibuatPada: now(),
    diperbaruiPada: now(),
  }));
  return {
    bulan: month,
    scope,
    jadwal: result,
    hariLibur: state.holidays.filter((holiday) => holiday.tanggal.startsWith(month)),
    ...(scope === 'all'
      ? { pengguna: state.users.map(({ id, nama, username, email, aktif }) => ({ id, nama, username, email, aktif })) }
      : {}),
  };
}

function teamToday(state: DemoState) {
  const today = dateKey(new Date());
  const employees = state.users.filter((user) => user.aktif && !user.peran.includes('admin') && !user.peran.includes('kepala'));
  const rows = employees.map((user) => {
    const checkedIn = state.checkedIn.includes(user.id);
    const day = dayView(today, {
      status: checkedIn ? 'Hadir' : 'Belum Masuk',
      hadir: checkedIn,
      masukPada: checkedIn ? now() - 3_600_000 : 0,
      durasiMenit: checkedIn ? 60 : 0,
    });
    return {
      pengguna: { id: user.id, nama: user.nama, username: user.username, fotoProfilId: user.fotoProfilId },
      jadwal: { id: `demo-jadwal-${today}`, tanggal: today, shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00', status: 'kerja', lanjutan: false },
      absensi: day,
    };
  });
  const hadir = rows.filter((row) => row.absensi.hadir).length;
  const label = new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return {
    tanggal: today,
    tanggalLengkap: label,
    namaHari: new Date(`${today}T12:00:00`).toLocaleDateString('id-ID', { weekday: 'long' }),
    hariLibur: '',
    zonaWaktu: state.settings.zonaWaktu,
    waktuServer: now(),
    ringkasan: {
      totalKaryawanAktif: rows.length,
      dijadwalkan: rows.length,
      hadir,
      terlambat: 0,
      belumMasuk: rows.length - hadir,
      cuti: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      selesai: 0,
      belumPulang: hadir,
      tanpaPulang: 0,
      lemburMenit: 0,
      totalMenitKerja: hadir * 60,
    },
    karyawan: rows,
  };
}

function settingsAdmin(state: DemoState) {
  const limits: Record<string, { min: number; max: number }> = {
    qrRotasiDetik: { min: 10, max: 300 },
    sesiJam: { min: 1, max: 24 },
    maksGagalLogin: { min: 3, max: 10 },
    kunciMenit: { min: 1, max: 60 },
    retensiBulan: { min: 1, max: 60 },
  };
  return {
    pengaturan: state.settings,
    opsiZonaWaktu: [
      { value: 'Asia/Jakarta', label: 'WIB — Jakarta' },
      { value: 'Asia/Makassar', label: 'WITA — Makassar' },
      { value: 'Asia/Jayapura', label: 'WIT — Jayapura' },
    ],
    batas: limits,
  };
}

function adminAttendance(state: DemoState, userId?: string) {
  const users = state.users.filter((user) => !user.peran.includes('admin') && !user.peran.includes('kepala'));
  const selected = users.find((user) => user.id === userId) || users[0];
  const month = currentMonth();
  const days = selected ? employeeMonthly(selected, month).hari : [];
  return {
    bulan: month,
    labelBulan: monthLabel(month),
    zonaWaktu: state.settings.zonaWaktu,
    hariIni: dateKey(new Date()),
    pengguna: users.map(({ id, nama, username, aktif }) => ({ id, nama, username, aktif })),
    userId: selected?.id || '',
    hari: days.map((day) => ({ ...day, absensiId: day.hadir ? `demo-absensi-${day.tanggal}` : '', absensiSumber: 'demo', absensiStatus: day.hadir ? 'hadir' : '', absensiCatatan: '' })),
  };
}

function reportResponse(state: DemoState, month: string) {
  const workers = state.users.filter((user) => !user.peran.includes('admin') && !user.peran.includes('kepala'));
  return {
    namaKlinik: state.settings.namaKlinik,
    bulan: month,
    labelBulan: monthLabel(month),
    zonaWaktu: state.settings.zonaWaktu,
    perTanggal: dateKey(new Date()),
    dibuatPada: now(),
    karyawan: workers.map((worker) => employeeMonthly(worker, month)),
    totalMenitKerja: workers.length * 1_940,
  };
}

function executeDemoAction(action: string, payload: Record<string, unknown>, state: DemoState): unknown {
  const storage = browserStorage();
  if (action === 'auth.login') {
    const username = typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
    const pin = typeof payload.pin === 'string' ? payload.pin : '';
    const user = state.users.find((item) => item.username.toLowerCase() === username && item.aktif);
    if (!user || state.pins[username] !== pin) throw new Error('Username atau PIN demo salah. Gunakan salah satu akun contoh di atas.');
    storage.setItem(DEMO_SESSION_KEY, user.id);
    return { user, settings: publicSettings(state.settings), serverNow: now() };
  }
  if (action === 'auth.me') {
    const user = userForSession(state);
    return { user, settings: publicSettings(state.settings), serverNow: now(), sesiBerakhirPada: now() + 12 * 60 * 60_000, izin: { admin: user.peran.includes('admin'), kepala: user.peran.includes('kepala') } };
  }
  if (action === 'auth.logout') {
    storage.removeItem(DEMO_SESSION_KEY);
    return { pesan: 'Sesi demo sudah dihapus dari browser ini.' };
  }

  const user = userForSession(state);
  const isAdmin = user.peran.includes('admin');
  const requireAdmin = () => {
    if (!isAdmin) throw new Error('Fitur ini hanya tersedia untuk akun Admin demo.');
  };
  const publicUser = (item: User) => ({ ...item, email: item.email || '' });
  const month = typeof payload.bulan === 'string' ? payload.bulan : currentMonth();

  switch (action) {
    case 'auth.changePin': {
      const currentPin = state.pins[user.username];
      if (payload.pinLama !== currentPin || typeof payload.pinBaru !== 'string' || !/^\d{6}$/.test(payload.pinBaru)) {
        throw new Error('PIN lama atau PIN baru tidak valid.');
      }
      state.pins[user.username] = payload.pinBaru;
      saveState(state);
      return { pesan: 'PIN simulasi diperbarui dan hanya tersimpan di browser ini.' };
    }
    case 'users.list':
      requireAdmin();
      return { pengguna: state.users.map(publicUser) };
    case 'users.create': {
      requireAdmin();
      const username = typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
      if (!username || state.users.some((item) => item.username.toLowerCase() === username)) throw new Error('Username demo sudah digunakan.');
      const newUser = makeUser(`demo-${Date.now()}`, username, String(payload.nama || 'Karyawan Demo'), String(payload.email || ''), [], 'shift-pagi');
      state.users.push(newUser);
      state.pins[username] = '123456';
      saveState(state);
      return { pengguna: newUser, pinSementara: '123456', pesan: 'Akun contoh disimpan di browser ini; PIN demo: 123456.' };
    }
    case 'users.update': {
      requireAdmin();
      const target = state.users.find((item) => item.id === payload.id);
      if (!target) throw new Error('Akun demo tidak ditemukan.');
      if (typeof payload.nama === 'string') target.nama = payload.nama;
      if (typeof payload.email === 'string') target.email = payload.email;
      if (typeof payload.aktif === 'boolean') target.aktif = payload.aktif;
      if (Array.isArray(payload.peran)) target.peran = payload.peran.filter((role): role is 'admin' | 'kepala' => role === 'admin' || role === 'kepala');
      target.diperbaruiPada = now();
      saveState(state);
      return { pengguna: target, pesan: 'Perubahan akun disimpan secara lokal.' };
    }
    case 'users.resetPin': {
      requireAdmin();
      const target = state.users.find((item) => item.id === payload.id);
      if (!target) throw new Error('Akun demo tidak ditemukan.');
      state.pins[target.username] = '123456';
      saveState(state);
      return { pengguna: target, pinSementara: '123456', pesan: 'PIN simulasi direset ke 123456.' };
    }
    case 'users.delete': {
      requireAdmin();
      state.users = state.users.filter((item) => item.id !== payload.id || item.id === user.id);
      saveState(state);
      return { pesan: 'Akun contoh dihapus dari data simulasi lokal.' };
    }
    case 'profile.update': {
      if (typeof payload.nama === 'string') user.nama = payload.nama;
      if (typeof payload.email === 'string') user.email = payload.email;
      user.diperbaruiPada = now();
      saveState(state);
      return { pengguna: user, pesan: 'Profil simulasi disimpan di browser ini.' };
    }
    case 'settings.get':
      requireAdmin();
      return settingsAdmin(state);
    case 'settings.update':
      requireAdmin();
      Object.assign(state.settings, payload);
      saveState(state);
      return { pengaturan: state.settings, pesan: 'Pengaturan simulasi disimpan di browser ini.' };
    case 'shifts.list':
      requireAdmin();
      return { shift: state.shifts };
    case 'shifts.save': {
      requireAdmin();
      const id = typeof payload.id === 'string' ? payload.id : '';
      const existing = id ? state.shifts.find((item) => item.id === id) : undefined;
      if (id && !existing) throw new Error('Shift demo tidak ditemukan.');
      const nama = typeof payload.nama === 'string' ? payload.nama.trim() : '';
      const jamMasuk = typeof payload.jamMasuk === 'string' ? payload.jamMasuk : '';
      const jamPulang = typeof payload.jamPulang === 'string' ? payload.jamPulang : '';
      const toleransiTerlambat = Number(payload.toleransiTerlambat);
      if (nama.length < 2) throw new Error('Nama shift minimal 2 karakter.');
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(jamMasuk) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(jamPulang) || jamMasuk === jamPulang) {
        throw new Error('Jam shift tidak valid.');
      }
      if (!Number.isInteger(toleransiTerlambat) || toleransiTerlambat < 0 || toleransiTerlambat > 120) {
        throw new Error('Toleransi terlambat harus bilangan bulat 0–120 menit.');
      }
      if (state.shifts.some((item) => item.id !== id && item.nama.toLowerCase() === nama.toLowerCase())) {
        throw new Error('Nama shift sudah digunakan.');
      }
      if (payload.aktif !== undefined && typeof payload.aktif !== 'boolean') throw new Error('Status shift tidak valid.');
      const timestamp = now();
      const shift: ShiftRow = {
        id: existing?.id || `demo-shift-${Date.now()}`,
        nama,
        jamMasuk,
        jamPulang,
        toleransiTerlambat,
        aktif: payload.aktif === undefined ? existing?.aktif ?? true : payload.aktif,
        dibuatPada: existing?.dibuatPada || timestamp,
        diperbaruiPada: timestamp,
      };
      state.shifts = existing
        ? state.shifts.map((item) => item.id === id ? shift : item)
        : [...state.shifts, shift];
      saveState(state);
      return { shift, pesan: existing ? 'Shift demo diperbarui dan disimpan secara lokal.' : 'Shift demo ditambahkan dan disimpan secara lokal.' };
    }
    case 'shifts.delete': {
      requireAdmin();
      const shift = state.shifts.find((item) => item.id === payload.id);
      if (!shift) throw new Error('Shift demo tidak ditemukan.');
      if (
        state.users.some((item) => item.aktif && item.shiftId === shift.id) ||
        state.schedules.some((item) => item.shiftId === shift.id)
      ) {
        throw new Error('Shift masih dipakai karyawan atau jadwal demo; ubah pemakaiannya sebelum menghapus.');
      }
      state.shifts = state.shifts.filter((item) => item.id !== shift.id);
      saveState(state);
      return { pesan: 'Shift demo dihapus dari data lokal.' };
    }
    case 'schedules.list':
      return demoSchedules(state, user, month, payload.scope === 'all' && isAdmin ? 'all' : 'mine');
    case 'schedules.save': {
      requireAdmin();
      if (!validDate(payload.tanggal)) throw new Error('Tanggal jadwal tidak valid.');
      const userId = typeof payload.userId === 'string' ? payload.userId : '';
      const employee = state.users.find((item) => item.id === userId && item.aktif && !item.peran.includes('admin') && !item.peran.includes('kepala'));
      if (!employee) throw new Error('Karyawan aktif tidak ditemukan.');
      const id = typeof payload.id === 'string' ? payload.id : '';
      const existing = id ? state.schedules.find((item) => item.id === id) : undefined;
      if (id && !existing) throw new Error('Jadwal demo tidak ditemukan.');
      if (state.schedules.some((item) => item.id !== id && item.userId === userId && item.tanggal === payload.tanggal)) {
        throw new Error('Karyawan ini sudah memiliki jadwal demo pada tanggal tersebut.');
      }
      const schedule = scheduleFor(state, userId, payload.tanggal, String(payload.shiftId || ''), existing);
      state.schedules = existing
        ? state.schedules.map((item) => item.id === id ? schedule : item)
        : [...state.schedules, schedule];
      saveState(state);
      return { jadwal: schedule, pesan: 'Jadwal demo disimpan secara lokal.' };
    }
    case 'schedules.bulk': {
      requireAdmin();
      if (!validDate(payload.tanggalMulai) || !validDate(payload.tanggalSelesai)) throw new Error('Rentang tanggal jadwal tidak valid.');
      const start = Date.parse(`${payload.tanggalMulai}T00:00:00Z`);
      const finish = Date.parse(`${payload.tanggalSelesai}T00:00:00Z`);
      if (finish < start) throw new Error('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      const totalDays = Math.floor((finish - start) / 86_400_000) + 1;
      if (totalDays > 62) throw new Error('Satu kali terapkan jadwal demo maksimal 62 hari.');
      if (!Array.isArray(payload.userIds) || payload.userIds.length === 0 || payload.userIds.length > 20) {
        throw new Error('Pilih 1–20 karyawan untuk jadwal demo.');
      }
      if (!Array.isArray(payload.hariDalamMinggu) || payload.hariDalamMinggu.length === 0) {
        throw new Error('Pilih minimal satu hari dalam minggu.');
      }
      const weekdays = new Set(payload.hariDalamMinggu.map(Number));
      if ([...weekdays].some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error('Hari dalam minggu tidak valid.');
      const userIds = [...new Set(payload.userIds.map(String))];
      const employees = userIds.map((id) => state.users.find((item) => item.id === id && item.aktif && !item.peran.includes('admin') && !item.peran.includes('kepala')));
      if (employees.some((item) => !item)) throw new Error('Ada karyawan aktif yang tidak ditemukan.');
      const shiftId = String(payload.shiftId || '');
      if (!state.shifts.some((item) => item.id === shiftId && item.aktif)) throw new Error('Shift aktif tidak ditemukan.');
      let dibuat = 0;
      let diperbarui = 0;
      const dilewati: { tanggal: string; userId: string; nama: string; alasan: string }[] = [];
      for (let offset = 0; offset < totalDays; offset += 1) {
        const day = new Date(start + offset * 86_400_000);
        const tanggal = day.toISOString().slice(0, 10);
        if (!weekdays.has(day.getUTCDay())) continue;
        const holiday = state.holidays.find((item) => item.tanggal === tanggal);
        for (const employee of employees) {
          if (!employee) continue;
          if (holiday) {
            dilewati.push({ tanggal, userId: employee.id, nama: employee.nama, alasan: `Hari libur: ${holiday.nama}` });
            continue;
          }
          const existingIndex = state.schedules.findIndex((item) => item.userId === employee.id && item.tanggal === tanggal);
          const existing = existingIndex < 0 ? undefined : state.schedules[existingIndex];
          if (existing && existing.status !== 'kerja') {
            dilewati.push({ tanggal, userId: employee.id, nama: employee.nama, alasan: 'Sudah ada cuti, izin, atau sakit.' });
            continue;
          }
          const schedule = scheduleFor(state, employee.id, tanggal, shiftId, existing);
          if (existing) {
            state.schedules[existingIndex] = schedule;
            diperbarui += 1;
          } else {
            state.schedules.push(schedule);
            dibuat += 1;
          }
        }
      }
      saveState(state);
      return { pesan: `${dibuat} jadwal demo ditambahkan dan ${diperbarui} diperbarui.`, dibuat, diperbarui, dilewati };
    }
    case 'schedules.delete': {
      requireAdmin();
      const schedule = state.schedules.find((item) => item.id === payload.id);
      if (!schedule) throw new Error('Jadwal demo tidak ditemukan.');
      state.schedules = state.schedules.filter((item) => item.id !== schedule.id);
      saveState(state);
      return { pesan: 'Jadwal demo dihapus dari data lokal.' };
    }
    case 'holidays.list':
      requireAdmin();
      return { hariLibur: state.holidays };
    case 'holidays.save': {
      requireAdmin();
      const holiday: HolidayRow = { id: `demo-libur-${Date.now()}`, tanggal: String(payload.tanggal || dateKey(new Date())), nama: String(payload.nama || 'Hari libur demo'), dibuatPada: now(), diperbaruiPada: now() };
      state.holidays.push(holiday);
      saveState(state);
      return { pesan: 'Hari libur demo disimpan secara lokal.' };
    }
    case 'holidays.delete':
      requireAdmin();
      state.holidays = state.holidays.filter((holiday) => holiday.id !== payload.id);
      saveState(state);
      return { pesan: 'Hari libur demo dihapus secara lokal.' };
    case 'locations.list':
      requireAdmin();
      return { lokasi: state.locations };
    case 'locations.save': {
      requireAdmin();
      const id = typeof payload.id === 'string' ? payload.id : '';
      const existing = id ? state.locations.find((item) => item.id === id) : undefined;
      if (id && !existing) throw new Error('Lokasi demo tidak ditemukan.');
      const nama = typeof payload.nama === 'string' ? payload.nama.trim() : '';
      const alamat = typeof payload.alamat === 'string' ? payload.alamat.trim() : '';
      const lintang = Number(payload.lintang);
      const bujur = Number(payload.bujur);
      const radiusMeter = Number(payload.radiusMeter);
      if (nama.length < 2) throw new Error('Nama lokasi minimal 2 karakter.');
      if (!Number.isFinite(lintang) || lintang < -90 || lintang > 90) throw new Error('Lintang lokasi tidak valid.');
      if (!Number.isFinite(bujur) || bujur < -180 || bujur > 180) throw new Error('Bujur lokasi tidak valid.');
      if (!Number.isInteger(radiusMeter) || radiusMeter < 20 || radiusMeter > 2000) throw new Error('Radius lokasi harus 20–2000 meter.');
      if (payload.aktif !== undefined && typeof payload.aktif !== 'boolean') throw new Error('Status lokasi tidak valid.');
      const timestamp = now();
      const location: LocationRow = {
        id: existing?.id || `demo-lokasi-${Date.now()}`,
        nama,
        alamat,
        lintang,
        bujur,
        radiusMeter,
        aktif: payload.aktif === undefined ? existing?.aktif ?? true : payload.aktif,
        dibuatPada: existing?.dibuatPada || timestamp,
        diperbaruiPada: timestamp,
      };
      state.locations = existing
        ? state.locations.map((item) => item.id === id ? location : item)
        : [...state.locations, location];
      saveState(state);
      return { lokasi: location, pesan: 'Lokasi demo disimpan secara lokal.' };
    }
    case 'qr.print.list':
      requireAdmin();
      return { qr: [] };
    case 'qr.print.create':
    case 'qr.print.regenerate':
    case 'qr.print.disable':
      requireAdmin();
      throw new Error('Pengelolaan QR cetak tidak tersedia dalam demo; belum ada perubahan yang disimpan.');
    case 'qr.screenToken': {
      requireAdmin();
      const location = state.locations.find((item) => item.aktif);
      if (!location) throw new Error('Aktifkan minimal satu lokasi demo untuk menampilkan QR.');
      return { token: `DEMO-${dateKey(new Date())}`, intervalDetik: 30, berlakuSampai: now() + 30_000, lokasi: { id: location.id, nama: location.nama } };
    }
    case 'attendance.home':
      return homeData(state, user);
    case 'attendance.prepare': {
      const location = state.locations.find((item) => item.aktif);
      if (!location) throw new Error('Tidak ada lokasi demo aktif untuk absensi.');
      return { jenis: payload.jenis === 'pulang' ? 'pulang' : 'masuk', metode: 'qr', tantangan: `DEMO-${Date.now()}`, berlakuSampai: now() + 30_000, lokasi: { id: location.id, nama: location.nama }, jarakMeter: 0, radiusMeter: location.radiusMeter, qrTipe: 'layar', jadwal: { id: `demo-jadwal-${dateKey(new Date())}`, tanggal: dateKey(new Date()), shiftNama: 'Pagi', jamMasuk: '07:00', jamPulang: '14:00' } };
    }
    case 'attendance.submit': {
      const checkedIn = payload.jenis !== 'pulang';
      state.checkedIn = checkedIn
        ? Array.from(new Set([...state.checkedIn, user.id]))
        : state.checkedIn.filter((id) => id !== user.id);
      saveState(state);
      return { pesan: checkedIn ? 'Absen masuk demo berhasil dicatat lokal.' : 'Absen pulang demo berhasil dicatat lokal.', absensi: dayView(dateKey(new Date()), { status: checkedIn ? 'Hadir' : 'Selesai', hadir: checkedIn, masukPada: checkedIn ? now() : 0, pulangPada: checkedIn ? 0 : now(), durasiMenit: checkedIn ? 60 : 420 }) };
    }
    case 'attendance.history':
      return { bulan: month, labelBulan: monthLabel(month), zonaWaktu: state.settings.zonaWaktu, hariIni: dateKey(new Date()), karyawan: employeeMonthly(user, month) };
    case 'attendance.admin.list':
      requireAdmin();
      return adminAttendance(state, typeof payload.userId === 'string' ? payload.userId : undefined);
    case 'attendance.admin.save':
    case 'attendance.admin.delete':
      requireAdmin();
      throw new Error('Perubahan absensi oleh Admin tidak tersedia dalam demo; belum ada perubahan yang disimpan.');
    case 'attendance.team.today':
      return teamToday(state);
    case 'requests.options': {
      const peers = state.users.filter((item) => item.id !== user.id && !item.peran.includes('admin') && !item.peran.includes('kepala'));
      return {
        hariIni: dateKey(new Date()),
        zonaWaktu: state.settings.zonaWaktu,
        kuotaCutiBulanan: user.kuotaCutiBulanan || 4,
        shiftSaya: 'Pagi',
        wajibPengganti: false,
        pengganti: peers.map((peer) => ({ id: peer.id, nama: peer.nama, username: peer.username, shiftNama: 'Pagi' })),
        jadwalSaya: [],
        jadwalRekan: [],
        rekan: peers.map((peer) => ({ id: peer.id, nama: peer.nama, username: peer.username })),
        jadwalKoreksi: [],
      };
    }
    case 'requests.list':
      return { pengajuan: state.requests, peran: { admin: isAdmin, kepala: user.peran.includes('kepala') } };
    case 'requests.create': {
      const id = `demo-pengajuan-${Date.now()}`;
      state.requests.push({
        id,
        jenis: payload.jenis || 'izin',
        pemohonId: user.id,
        status: 'menunggu_kepala',
        data: { tanggal: String(payload.tanggal || dateKey(new Date())), jumlahHari: 1 },
        alasan: String(payload.alasan || 'Permintaan contoh'),
        lampiranId: '',
        lampiranNama: '',
        lampiranMime: '',
        lampiranDihapus: 0,
        riwayat: [],
        dibuatPada: now(),
        diperbaruiPada: now(),
        pemohon: { id: user.id, nama: user.nama, username: user.username },
        rekan: null,
        pengganti: null,
        jadwalSaya: null,
        jadwalRekan: null,
        lampiran: null,
        tahapSaya: isAdmin ? 'kepala' : null,
        bisaSetujui: isAdmin,
        bisaBatalkan: true,
        simulasi: true,
      });
      saveState(state);
      return { id, pesan: 'Pengajuan demo disimpan lokal untuk sesi simulasi ini.' };
    }
    case 'requests.decide':
    case 'requests.cancel':
      state.requests = state.requests.filter((item) => item.id !== payload.id);
      saveState(state);
      return { pesan: 'Perubahan pengajuan demo disimpan lokal.' };
    case 'reports.options':
      requireAdmin();
      return { bulanSekarang: currentMonth(), zonaWaktu: state.settings.zonaWaktu, karyawan: state.users.filter((item) => !item.peran.includes('admin') && !item.peran.includes('kepala')).map(({ id, nama, username }) => ({ id, nama, username })) };
    case 'reports.monthly':
      requireAdmin();
      return reportResponse(state, month);
    case 'dashboard.today': {
      requireAdmin();
      const team = teamToday(state);
      return {
        tanggal: team.tanggal,
        tanggalLengkap: team.tanggalLengkap,
        namaHari: team.namaHari,
        hariLibur: null,
        zonaWaktu: team.zonaWaktu,
        waktuServer: team.waktuServer,
        ringkasan: team.ringkasan,
        karyawan: team.karyawan.map(({ pengguna, jadwal, absensi }) => ({ pengguna, jadwal, absensi })),
      };
    }
    default:
      throw new Error(`Aksi "${action}" tidak tersedia pada simulasi lokal. Tidak ada permintaan yang dikirim ke server.`);
  }
}

export async function runDemoApi<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const state = readState();
  const result = executeDemoAction(action, payload, state);
  return result as T;
}
