import {
  type Attendance,
  type Location,
  type Schedule,
  type Settings,
  type User,
} from '../models';
import { fail } from '../errors';
import { evaluateDay, type DayEvaluation } from '../evaluation';
import { validateSelfie } from '../media';
import {
  addDaysDate,
  DAY_NAMES,
  indonesianDate,
  localDate,
  localParts,
  localTime,
  monthLabel,
  scheduleBounds,
  weekdayOf,
} from '../time';
import { requiredNumber, requiredString } from '../validation';
import { openSignedToken, signedToken } from '../security';
import type { AuthContext } from './auth';
import { isAttendanceExempt, type CoreBase } from './base';
import { resolveQrToken } from './master';
import { buildEmployeeMonthly } from './reports';

export interface CheckInCandidate {
  ok: boolean;
  code?: string;
  message: string;
  schedule?: Schedule;
}

export interface CheckOutCandidate {
  ok: boolean;
  code?: string;
  message: string;
  attendance?: Attendance;
  schedule?: Schedule;
}

const EXCUSED_LABEL: Record<string, string> = { cuti: 'cuti', izin: 'izin', sakit: 'sakit' };

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getOpenAttendance(core: CoreBase, userId: string): Attendance | undefined {
  return core.d.store
    .list<Attendance>('Absensi')
    .filter(
      (row) =>
        row.userId === userId &&
        row.status === 'hadir' &&
        Number(row.masukPada || 0) > 0 &&
        !Number(row.pulangPada || 0),
    )
    .sort((a, b) => b.masukPada - a.masukPada)[0];
}

export function findCheckInCandidate(
  core: CoreBase,
  userId: string,
  now: number,
  settings: Settings,
): CheckInCandidate {
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const yesterday = addDaysDate(today, -1);
  const holidays = core.getHolidayMap();
  const rows = core.d.store
    .list<Schedule>('Jadwal')
    .filter((row) => row.userId === userId && (row.tanggal === today || row.tanggal === yesterday));
  const withBounds = rows
    .map((row) => ({ row, ...scheduleBounds(row, tz) }))
    .sort((a, b) => a.mulai - b.mulai);
  const windowMs = settings.jendelaMasukSebelumMenit * 60_000;
  const active = withBounds.find(
    (item) =>
      item.row.status === 'kerja' &&
      !holidays.has(item.row.tanggal) &&
      now >= item.mulai - windowMs &&
      now <= item.selesai,
  );
  if (active) {
    const attendance = core.getAttendanceForSchedule(active.row.id);
    if (attendance && Number(attendance.masukPada || 0) > 0) {
      if (Number(attendance.pulangPada || 0) > 0) {
        return {
          ok: false,
          code: 'SUDAH_SELESAI',
          message: `Anda sudah menyelesaikan absensi shift ${active.row.shiftNama} hari ini.`,
        };
      }
      return {
        ok: false,
        code: 'SUDAH_ABSEN',
        message: `Anda sudah absen masuk pukul ${localTime(attendance.masukPada, tz)}. Gunakan tombol Absen Pulang untuk menyelesaikan shift.`,
      };
    }
    if (attendance) {
      return {
        ok: false,
        code: 'SUDAH_TERCATAT',
        message: `Shift ${active.row.shiftNama} sudah tercatat sebagai ${EXCUSED_LABEL[attendance.status] || attendance.status}.`,
      };
    }
    return { ok: true, schedule: active.row, message: '' };
  }

  const open = getOpenAttendance(core, userId);
  if (open) {
    return {
      ok: false,
      code: 'BELUM_PULANG',
      message: `Masih ada absensi tanggal ${open.tanggal} yang belum dipulangkan. Selesaikan Absen Pulang atau ajukan koreksi terlebih dahulu.`,
    };
  }

  const holidayToday = holidays.get(today);
  if (holidayToday) {
    return { ok: false, code: 'HARI_LIBUR', message: `Hari ini adalah hari libur: ${holidayToday.nama}.` };
  }
  const excusedToday = rows.find((row) => row.tanggal === today && row.status !== 'kerja');
  if (excusedToday) {
    return {
      ok: false,
      code: 'SEDANG_CUTI_IZIN',
      message: `Hari ini Anda tercatat ${EXCUSED_LABEL[excusedToday.status] || excusedToday.status} sehingga tidak perlu absen.`,
    };
  }
  const working = withBounds.filter((item) => item.row.status === 'kerja' && !holidays.has(item.row.tanggal));
  if (working.length === 0) {
    return {
      ok: false,
      code: 'TIDAK_ADA_JADWAL',
      message:
        rows.length === 0
          ? 'Tidak ada jadwal kerja untuk Anda hari ini.'
          : 'Tidak ada jadwal shift yang dapat diabsen saat ini.',
    };
  }
  const tooEarly = working.find((item) => now < item.mulai - windowMs);
  if (tooEarly) {
    return {
      ok: false,
      code: 'TERLALU_AWAL',
      message: `Absen masuk untuk shift ${tooEarly.row.shiftNama} baru dibuka pukul ${localTime(tooEarly.mulai - windowMs, tz)}.`,
    };
  }
  const ended = working.filter((item) => now > item.selesai).sort((a, b) => b.selesai - a.selesai)[0];
  if (ended) {
    return {
      ok: false,
      code: 'SHIFT_SELESAI',
      message: `Shift ${ended.row.shiftNama} sudah berakhir pukul ${localTime(ended.selesai, tz)}. Ajukan koreksi lupa absen melalui menu Pengajuan bila perlu.`,
    };
  }
  return { ok: false, code: 'TIDAK_ADA_JADWAL', message: 'Tidak ada jadwal shift yang dapat diabsen saat ini.' };
}

export function findCheckOutCandidate(
  core: CoreBase,
  userId: string,
  now: number,
  settings: Settings,
): CheckOutCandidate {
  const open = getOpenAttendance(core, userId);
  if (!open) {
    return {
      ok: false,
      code: 'TIDAK_ADA_ABSEN_MASUK',
      message: 'Belum ada absensi masuk yang perlu dipulangkan saat ini.',
    };
  }
  const schedule = core.getScheduleById(open.jadwalId);
  if (!schedule) {
    return { ok: false, code: 'DATA_TIDAK_LENGKAP', message: 'Jadwal untuk absensi ini tidak ditemukan.' };
  }
  const tz = settings.zonaWaktu;
  const bounds = scheduleBounds(schedule, tz);
  const latest = bounds.selesai + settings.jendelaPulangSetelahMenit * 60_000;
  if (now > latest) {
    return {
      ok: false,
      code: 'BATAS_PULANG_LEWAT',
      message: `Batas absen pulang untuk shift ${schedule.shiftNama} sudah lewat pada pukul ${localTime(latest, tz)}. Ajukan koreksi lupa absen melalui menu Pengajuan.`,
      attendance: open,
      schedule,
    };
  }
  const earliest = Math.max(bounds.mulai, Number(open.masukPada));
  if (now < earliest) {
    return {
      ok: false,
      code: 'TERLALU_AWAL_PULANG',
      message: `Absen pulang tersedia mulai pukul ${localTime(earliest, tz)}.`,
      attendance: open,
      schedule,
    };
  }
  return { ok: true, message: '', attendance: open, schedule };
}

function getLocation(core: CoreBase, id: string): Location | undefined {
  return core.d.store.list<Location>('Lokasi').find((row) => row.id === id);
}

function greeting(now: number, settings: Settings): string {
  const hour = localParts(now, settings.zonaWaktu).hour;
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

export function attendanceHome(core: CoreBase, auth: AuthContext) {
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const holidays = core.getHolidayMap();
  const holidayToday = holidays.get(today) || null;
  const open = getOpenAttendance(core, auth.actor.id);
  let schedule: Schedule | null = null;
  let attendance: Attendance | null = null;
  let aksiUtama: 'masuk' | 'pulang' | null = null;
  let bisaMasuk = false;
  let bisaPulang = false;
  let perluKoreksi = false;
  let pesanAksi = '';
  const wajibAbsen = !isAttendanceExempt(auth.actor);

  if (!wajibAbsen) {
    pesanAksi = 'Admin dan Kepala klinik (pemilik/pengelola klinik) tidak diwajibkan melakukan absensi.';
  } else if (open) {
    attendance = open;
    schedule = core.getScheduleById(open.jadwalId) || null;
    const checkOut = findCheckOutCandidate(core, auth.actor.id, now, settings);
    bisaPulang = checkOut.ok;
    aksiUtama = checkOut.ok ? 'pulang' : null;
    perluKoreksi = checkOut.code === 'BATAS_PULANG_LEWAT';
    pesanAksi = checkOut.ok
      ? `Anda sudah absen masuk pukul ${localTime(open.masukPada, tz)}. Jangan lupa absen pulang sebelum batas waktu.`
      : checkOut.message;
  } else {
    const checkIn = findCheckInCandidate(core, auth.actor.id, now, settings);
    if (checkIn.ok && checkIn.schedule) {
      schedule = checkIn.schedule;
      bisaMasuk = true;
      aksiUtama = 'masuk';
      const actionHint =
        settings.metodeAbsensi === 'selfie'
          ? 'Ambil selfie langsung dari kamera; lokasi dan waktu diverifikasi server.'
          : 'Pindai QR di klinik; lokasi dan waktu diverifikasi server.';
      pesanAksi = `Absen masuk untuk shift ${schedule.shiftNama} (${schedule.jamMasuk}–${schedule.jamPulang}). ${actionHint}`;
    } else {
      pesanAksi = checkIn.message;
      const todayRows = core.d.store
        .list<Schedule>('Jadwal')
        .filter((row) => row.userId === auth.actor.id && row.tanggal === today)
        .sort((a, b) => a.jamMasuk.localeCompare(b.jamMasuk));
      schedule = todayRows[0] || null;
      attendance = schedule ? core.getAttendanceForSchedule(schedule.id) || null : null;
    }
  }

  let view: DayEvaluation;
  if (schedule) {
    view = evaluateDay({
      schedule,
      attendance,
      holiday: holidays.get(schedule.tanggal) || null,
      now,
      today,
      settings,
      tz,
    });
  } else {
    view = evaluateDay({
      schedule: null,
      attendance: null,
      holiday: holidayToday,
      now,
      today,
      settings,
      tz,
    });
    view.tanggal = today;
    view.namaHari = DAY_NAMES[weekdayOf(today)];
  }
  const bounds = schedule ? scheduleBounds(schedule, tz) : null;
  const bulan = today.slice(0, 7);
  let jamKerja = {
    hariIniMenit: view.durasiMenit,
    bulanIniMenit: 0,
    bulan,
    labelBulan: monthLabel(bulan),
  };
  if (wajibAbsen) {
    const monthly = buildEmployeeMonthly(core, auth.actor, bulan);
    jamKerja = {
      ...jamKerja,
      bulanIniMenit: monthly.karyawan.ringkasan.totalMenitKerja,
      labelBulan: monthly.labelBulan,
    };
  }
  return {
    sekarang: now,
    tanggal: today,
    tanggalLengkap: indonesianDate(today),
    namaHari: DAY_NAMES[weekdayOf(today)],
    zonaWaktu: tz,
    sapaan: greeting(now, settings),
    hariLibur: holidayToday,
    jadwal: schedule
      ? {
          id: schedule.id,
          tanggal: schedule.tanggal,
          shiftId: schedule.shiftId,
          shiftNama: schedule.shiftNama,
          jamMasuk: schedule.jamMasuk,
          jamPulang: schedule.jamPulang,
          status: schedule.status,
          rencanaMulai: bounds?.mulai || 0,
          rencanaSelesai: bounds?.selesai || 0,
        }
      : null,
    absensi: view,
    aksiUtama,
    bisaMasuk,
    bisaPulang,
    perluKoreksi,
    pesanAksi,
    wajibAbsen,
    jamKerja,
    pengaturan: core.publicSettings(settings),
  };
}

function resolveSelfieLocation(
  core: CoreBase,
  lintang: number,
  bujur: number,
): { location: Location; distance: number } {
  const active = core.d.store.list<Location>('Lokasi').filter((row) => row.aktif);
  if (active.length === 0) {
    fail('LOKASI_TIDAK_TERSEDIA', 'Belum ada lokasi aktif. Minta Admin mengaktifkan lokasi klinik.');
  }
  let nearest: { location: Location; distance: number } | null = null;
  let eligible: { location: Location; distance: number } | null = null;
  for (const item of active) {
    const d = haversineMeters(lintang, bujur, Number(item.lintang), Number(item.bujur));
    if (!nearest || d < nearest.distance) nearest = { location: item, distance: d };
    if (d <= Number(item.radiusMeter) && (!eligible || d < eligible.distance)) {
      eligible = { location: item, distance: d };
    }
  }
  if (eligible) return eligible;
  fail(
    'DI_LUAR_RADIUS',
    `Lokasi Anda berjarak ${Math.round(nearest!.distance)} m dari ${nearest!.location.nama} (batas ${nearest!.location.radiusMeter} m). Mendekatlah ke lokasi klinik lalu coba lagi.`,
  );
}

export function prepareAttendance(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const settings = core.getSettings();
  const now = core.now();
  if (isAttendanceExempt(auth.actor)) {
    fail('TIDAK_WAJIB_ABSEN', 'Admin dan Kepala klinik tidak diwajibkan melakukan absensi.');
  }
  const metode = settings.metodeAbsensi;
  const jenis = payload.jenis === 'masuk' || payload.jenis === 'pulang' ? payload.jenis : null;
  if (!jenis) fail('VALIDASI', 'Jenis absensi tidak valid.');
  const lintang = requiredNumber(payload.lintang, 'lintang', 'Lintang GPS', { min: -90, max: 90, integer: false });
  const bujur = requiredNumber(payload.bujur, 'bujur', 'Bujur GPS', { min: -180, max: 180, integer: false });

  let location: Location | undefined;
  let distance = 0;
  let qrTipe: 'layar' | 'cetak' | '' = '';
  if (metode === 'qr') {
    const qrToken = payload.qrToken ?? payload.qrPayload;
    const resolved = resolveQrToken(core, qrToken, settings, now);
    location = getLocation(core, resolved.lokasiId);
    if (!location || !location.aktif) {
      fail('LOKASI_NONAKTIF', 'Lokasi QR sedang nonaktif. Hubungi Admin klinik.');
    }
    qrTipe = resolved.tipe;
    distance = haversineMeters(lintang, bujur, Number(location.lintang), Number(location.bujur));
    if (distance > Number(location.radiusMeter)) {
      fail(
        'DI_LUAR_RADIUS',
        `Lokasi Anda berjarak ${Math.round(distance)} m dari ${location.nama} (batas ${location.radiusMeter} m). Mendekatlah ke lokasi klinik lalu coba lagi.`,
      );
    }
  } else if (jenis === 'pulang') {
    // Pulang selalu di lokasi tempat absen masuk, tanpa perlu memilih lokasi terdekat.
    const preCandidate = findCheckOutCandidate(core, auth.actor.id, now, settings);
    if (!preCandidate.ok || !preCandidate.attendance) {
      fail(preCandidate.code || 'TIDAK_BISA_ABSEN', preCandidate.message);
    }
    const origin = getLocation(core, preCandidate.attendance.lokasiMasukId);
    if (!origin || !origin.aktif) {
      fail('LOKASI_NONAKTIF', 'Lokasi absen masuk Anda sudah nonaktif. Hubungi Admin klinik.');
    }
    location = origin;
    distance = haversineMeters(lintang, bujur, Number(origin.lintang), Number(origin.bujur));
    if (distance > Number(origin.radiusMeter)) {
      fail(
        'DI_LUAR_RADIUS',
        `Lokasi Anda berjarak ${Math.round(distance)} m dari ${origin.nama} (batas ${origin.radiusMeter} m). Mendekatlah ke lokasi klinik lalu coba lagi.`,
      );
    }
  } else {
    const chosen = resolveSelfieLocation(core, lintang, bujur);
    location = chosen.location;
    distance = chosen.distance;
  }

  const activeLocation = location;
  let challenge: Record<string, unknown>;
  let response: Record<string, unknown>;
  if (jenis === 'masuk') {
    const candidate = findCheckInCandidate(core, auth.actor.id, now, settings);
    if (!candidate.ok || !candidate.schedule) {
      fail(candidate.code || 'TIDAK_BISA_ABSEN', candidate.message);
    }
    const schedule = candidate.schedule;
    challenge = {
      type: 'attendance',
      uid: auth.actor.id,
      act: 'masuk',
      ref: schedule.id,
      loc: activeLocation.id,
      qr: qrTipe,
      metode,
      jarak: Math.round(distance),
      iat: now,
      exp: now + 180_000,
      nonce: core.d.crypto.randomHex(6),
    };
    response = {
      jadwal: {
        id: schedule.id,
        tanggal: schedule.tanggal,
        shiftNama: schedule.shiftNama,
        jamMasuk: schedule.jamMasuk,
        jamPulang: schedule.jamPulang,
      },
    };
  } else {
    const candidate = findCheckOutCandidate(core, auth.actor.id, now, settings);
    if (!candidate.ok || !candidate.attendance || !candidate.schedule) {
      fail(candidate.code || 'TIDAK_BISA_ABSEN', candidate.message);
    }
    const attendance = candidate.attendance;
    if (attendance.lokasiMasukId !== activeLocation.id) {
      const origin = getLocation(core, attendance.lokasiMasukId);
      fail(
        'LOKASI_BERBEDA',
        `Absen pulang harus dilakukan di lokasi tempat Anda absen masuk: ${origin?.nama || 'lokasi awal'}.`,
      );
    }
    challenge = {
      type: 'attendance',
      uid: auth.actor.id,
      act: 'pulang',
      ref: attendance.id,
      loc: activeLocation.id,
      qr: qrTipe,
      metode,
      jarak: Math.round(distance),
      iat: now,
      exp: now + 180_000,
      nonce: core.d.crypto.randomHex(6),
    };
    response = {
      jadwal: {
        id: candidate.schedule.id,
        tanggal: candidate.schedule.tanggal,
        shiftNama: candidate.schedule.shiftNama,
        jamMasuk: candidate.schedule.jamMasuk,
        jamPulang: candidate.schedule.jamPulang,
      },
    };
  }
  return {
    ...response,
    jenis,
    metode,
    tantangan: signedToken(core.d.crypto, core.d.qrSecret, challenge),
    berlakuSampai: now + 180_000,
    lokasi: { id: activeLocation.id, nama: activeLocation.nama },
    jarakMeter: Math.round(distance),
    radiusMeter: activeLocation.radiusMeter,
    qrTipe,
  };
}

interface AttendanceChallenge {
  [key: string]: unknown;
  type: string;
  uid: string;
  act: 'masuk' | 'pulang';
  ref: string;
  loc: string;
  qr: string;
  metode?: string;
  jarak: number;
  iat: number;
  exp: number;
  nonce: string;
}

export function submitAttendance(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const settings = core.getSettings();
  const now = core.now();
  if (isAttendanceExempt(auth.actor)) {
    fail('TIDAK_WAJIB_ABSEN', 'Admin dan Kepala klinik tidak diwajibkan melakukan absensi.');
  }
  const challenge = openSignedToken<AttendanceChallenge>(core.d.crypto, core.d.qrSecret, payload.tantangan, {
    now,
    type: 'attendance',
  });
  if (challenge.uid !== auth.actor.id) {
    fail('TANTANGAN_TIDAK_VALID', 'Tantangan absensi bukan milik akun ini. Silakan ulangi proses.');
  }
  if (challenge.act !== 'masuk' && challenge.act !== 'pulang') {
    fail('TANTANGAN_TIDAK_VALID', 'Jenis tantangan absensi tidak valid.');
  }
  const metode = challenge.metode === 'selfie' ? 'selfie' : 'qr';
  if (metode !== settings.metodeAbsensi) {
    fail('METODE_BERUBAH', 'Metode absensi telah diubah Admin. Silakan ulangi proses absensi.');
  }
  const location = getLocation(core, String(challenge.loc || ''));
  if (!location || !location.aktif) {
    fail('LOKASI_NONAKTIF', 'Lokasi absensi sedang nonaktif. Hubungi Admin klinik.');
  }
  const selfie = metode === 'selfie' ? validateSelfie(payload.fotoBase64) : null;
  const distance = Math.max(0, Number(challenge.jarak) || 0);
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const holidays = core.getHolidayMap();

  if (challenge.act === 'masuk') {
    const candidate = findCheckInCandidate(core, auth.actor.id, now, settings);
    if (!candidate.ok || !candidate.schedule || candidate.schedule.id !== challenge.ref) {
      fail(candidate.code || 'TIDAK_BISA_ABSEN', candidate.message || 'Absensi masuk tidak dapat diproses.');
    }
    const schedule = candidate.schedule;
    let fileId = '';
    if (selfie) {
      const fileName = `selfie_masuk_${schedule.id}_${now}.jpg`;
      fileId = core.d.drive.saveFile('foto', fileName, 'image/jpeg', selfie.base64, now);
    }
    const row: Attendance = {
      id: core.makeId('abs'),
      jadwalId: schedule.id,
      userId: auth.actor.id,
      tanggal: schedule.tanggal,
      status: 'hadir',
      masukPada: now,
      pulangPada: 0,
      fotoMasukId: fileId,
      fotoPulangId: '',
      lokasiMasukId: location.id,
      lokasiPulangId: '',
      jarakMasuk: distance,
      jarakPulang: 0,
      qrMasuk: String(challenge.qr || ''),
      qrPulang: '',
      fotoMasukDihapus: 0,
      fotoPulangDihapus: 0,
      sumber: selfie ? 'selfie' : 'qr',
      catatan: '',
      dibuatPada: now,
      diperbaruiPada: now,
    };
    try {
      core.d.store.insert('Absensi', row as unknown as Record<string, unknown>);
    } catch (error) {
      if (fileId) core.d.drive.deleteFile(fileId);
      throw error;
    }
    core.audit(auth.actor.id, 'ABSEN_MASUK', 'Absensi', row.id, {
      jadwalId: schedule.id,
      jarak: distance,
      lokasiId: location.id,
      metode,
    });
    const view = evaluateDay({
      schedule,
      attendance: row,
      holiday: holidays.get(schedule.tanggal) || null,
      now,
      today,
      settings,
      tz,
    });
    return {
      pesan:
        view.terlambat
          ? `Absen masuk berhasil pada pukul ${localTime(now, tz)}. Anda terlambat ${view.menitTerlambat} menit.`
          : `Absen masuk berhasil pada pukul ${localTime(now, tz)}. Selamat bekerja!`,
      absensi: view,
    };
  }

  const attendance = core.d.store
    .list<Attendance>('Absensi')
    .find((row) => row.id === challenge.ref);
  if (!attendance || attendance.userId !== auth.actor.id) {
    fail('TIDAK_DITEMUKAN', 'Data absensi masuk tidak ditemukan. Silakan ulangi proses.');
  }
  const candidate = findCheckOutCandidate(core, auth.actor.id, now, settings);
  if (
    !candidate.ok ||
    !candidate.attendance ||
    !candidate.schedule ||
    candidate.attendance.id !== attendance.id
  ) {
    fail(candidate.code || 'TIDAK_BISA_ABSEN', candidate.message || 'Absen pulang tidak dapat diproses.');
  }
  if (attendance.lokasiMasukId !== location.id) {
    const origin = getLocation(core, attendance.lokasiMasukId);
    fail(
      'LOKASI_BERBEDA',
      `Absen pulang harus dilakukan di lokasi tempat Anda absen masuk: ${origin?.nama || 'lokasi awal'}.`,
    );
  }
  let fileId = '';
  if (selfie) {
    const fileName = `selfie_pulang_${attendance.jadwalId}_${now}.jpg`;
    fileId = core.d.drive.saveFile('foto', fileName, 'image/jpeg', selfie.base64, now);
  }
  const patch = {
    pulangPada: now,
    fotoPulangId: fileId,
    lokasiPulangId: location.id,
    jarakPulang: distance,
    qrPulang: String(challenge.qr || ''),
    diperbaruiPada: now,
  };
  try {
    core.d.store.update('Absensi', attendance.id, patch);
  } catch (error) {
    if (fileId) core.d.drive.deleteFile(fileId);
    throw error;
  }
  const saved = { ...attendance, ...patch };
  core.audit(auth.actor.id, 'ABSEN_PULANG', 'Absensi', attendance.id, {
    jarak: distance,
    lokasiId: location.id,
    metode,
  });
  const schedule = candidate.schedule;
  const view = evaluateDay({
    schedule,
    attendance: saved,
    holiday: holidays.get(schedule.tanggal) || null,
    now,
    today,
    settings,
    tz,
  });
  const extra = view.lembur ? ` Lembur ${view.menitLembur} menit telah dicatat.` : '';
  return {
    pesan: `Absen pulang berhasil pada pukul ${localTime(now, tz)}.${extra}`,
    absensi: view,
  };
}

export function attendanceHistory(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  return buildEmployeeMonthly(core, auth.actor, payload.bulan as string);
}

export function getFile(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const id = requiredString(payload.id, 'id', 'ID file');
  const canManage = auth.actor.peran.includes('admin') || auth.actor.peran.includes('kepala');
  const profileOwner = core.d.store
    .list<User>('Pengguna')
    .find((row) => row.fotoProfilId === id);
  const attendance = core.d.store
    .list<Attendance>('Absensi')
    .find((row) => row.fotoMasukId === id || row.fotoPulangId === id);
  if (profileOwner) {
    // Foto profil boleh dilihat semua pengguna yang sudah masuk (mis. avatar pada daftar karyawan).
  } else if (attendance) {
    const allowed = canManage || attendance.userId === auth.actor.id;
    if (!allowed) fail('AKSES_DITOLAK', 'Anda tidak memiliki akses ke file ini.');
  } else {
    const request = core.d.store
      .list<{ lampiranId: string; pemohonId: string }>('Pengajuan')
      .find((row) => row.lampiranId === id);
    if (!request) fail('FILE_TIDAK_DITEMUKAN', 'File tidak ditemukan atau tautannya tidak berlaku.');
    const allowed = canManage || request.pemohonId === auth.actor.id;
    if (!allowed) fail('AKSES_DITOLAK', 'Anda tidak memiliki akses ke file ini.');
  }
  const content = core.d.drive.getContent(id);
  if (!content) fail('FILE_TIDAK_DITEMUKAN', 'File sudah dihapus atau tidak tersedia.');
  return { file: content };
}
