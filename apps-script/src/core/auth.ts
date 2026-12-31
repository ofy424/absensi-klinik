import type {
  Attendance,
  LeaveBalance,
  RequestRecord,
  Role,
  Schedule,
  Session,
  Shift,
  User,
} from '../models';
import { fail } from '../errors';
import type { CoreBase } from './base';
import {
  hashPin,
  isSixDigitPin,
  makeSalt,
  randomPin,
  verifyPin,
} from '../security';
import {
  booleanValue,
  emailValue,
  isObject,
  requiredNumber,
  requiredString,
  usernameValue,
} from '../validation';
import { validateProfilePhoto } from '../media';
import { defaultWorkdaysForShift, normalizeWorkdays } from '../schedule-defaults';
import { fillAutoSchedules, syncUserAutoSchedules } from './auto-schedule';
import {
  DEFAULT_MONTHLY_LEAVE_LIMIT,
  deleteMonthlyLeaveLimit,
  getMonthlyLeaveLimit,
  getMonthlyLeaveLimits,
  setMonthlyLeaveLimit,
} from './monthly-leave';

function workdaysFromPayload(value: unknown): number[] {
  if (!Array.isArray(value)) {
    fail('VALIDASI', 'Pilih minimal satu hari kerja.', { hariKerja: 'Pilih minimal satu hari kerja.' });
  }
  const days = normalizeWorkdays(value, []);
  if (days.length === 0) {
    fail('VALIDASI', 'Pilih minimal satu hari kerja.', { hariKerja: 'Pilih minimal satu hari kerja.' });
  }
  return days;
}

export interface AuthContext {
  actor: User;
  session: Session;
}

export function authenticate(core: CoreBase, token: string | undefined | null): AuthContext {
  if (!token) fail('SESI_BERAKHIR', 'Silakan masuk terlebih dahulu.');
  const tokenHash = core.d.crypto.sha256Hex(token);
  const now = core.now();
  const session = core.d.store
    .list<Session>('Sesi')
    .find((row) => row.tokenHash === tokenHash);
  if (!session || Number(session.dicabutPada || 0) > 0 || Number(session.kedaluwarsaPada) <= now) {
    fail('SESI_BERAKHIR', 'Sesi Anda telah berakhir. Silakan masuk kembali.');
  }
  const user = core.findUserById(session.userId);
  if (!user || !user.aktif) {
    fail('SESI_BERAKHIR', 'Akun Anda tidak aktif. Hubungi Admin klinik.');
  }
  return { actor: user, session };
}

export function login(core: CoreBase, payload: Record<string, unknown>) {
  const settings = core.getSettings();
  const now = core.now();
  const username = typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
  const pin = typeof payload.pin === 'string' ? payload.pin.trim() : '';
  if (!username || !isSixDigitPin(pin)) {
    fail('LOGIN_GAGAL', 'Username atau PIN salah.');
  }
  const user = core.findUserByUsername(username);
  if (!user) {
    // Jalankan hash tiruan agar waktu respons tidak membedakan username terdaftar dan tidak.
    hashPin(core.d.crypto, pin, 'username-tidak-dikenal', core.d.pinPepper, core.d.pinRounds);
    fail('LOGIN_GAGAL', 'Username atau PIN salah.');
  }
  if (Number(user.terkunciSampai || 0) > now) {
    const remaining = Math.max(1, Math.ceil((Number(user.terkunciSampai) - now) / 60_000));
    fail('AKUN_TERKUNCI', `Akun terkunci sementara. Coba lagi dalam ${remaining} menit.`);
  }
  // Masa kunci yang sudah lewat dianggap selesai; hitungan percobaan dimulai dari nol.
  const expiredLock = Number(user.terkunciSampai || 0) > 0 && Number(user.terkunciSampai) <= now;
  const currentFailed = expiredLock ? 0 : Number(user.gagalLogin || 0);

  if (!user.aktif) {
    fail('AKUN_NONAKTIF', 'Akun Anda dinonaktifkan. Hubungi Admin klinik.');
  }

  if (!verifyPin(core.d.crypto, pin, user.pinHash, user.pinSalt, core.d.pinPepper)) {
    const failed = currentFailed + 1;
    if (failed >= settings.maksGagalLogin) {
      const lockUntil = now + settings.kunciMenit * 60_000;
      core.d.store.update('Pengguna', user.id, {
        gagalLogin: failed,
        terkunciSampai: lockUntil,
        diperbaruiPada: now,
      });
      core.audit(user.id, 'AKUN_TERKUNCI', 'Pengguna', user.id, {
        percobaan: failed,
        sampai: lockUntil,
      });
      fail(
        'AKUN_TERKUNCI',
        `PIN salah ${failed} kali. Akun dikunci sementara selama ${settings.kunciMenit} menit.`,
      );
    }
    core.d.store.update('Pengguna', user.id, {
      gagalLogin: failed,
      terkunciSampai: expiredLock ? 0 : user.terkunciSampai || 0,
      diperbaruiPada: now,
    });
    fail('LOGIN_GAGAL', 'Username atau PIN salah.');
  }

  if (currentFailed > 0 || Number(user.gagalLogin || 0) > 0 || expiredLock || Number(user.terkunciSampai || 0) > 0) {
    core.d.store.update('Pengguna', user.id, {
      gagalLogin: 0,
      terkunciSampai: 0,
      diperbaruiPada: now,
    });
  }

  const token = core.d.crypto.randomHex(32);
  const expiresAt = now + settings.sesiJam * 3_600_000;
  core.d.store.insert('Sesi', {
    id: core.makeId('sesi'),
    tokenHash: core.d.crypto.sha256Hex(token),
    userId: user.id,
    kedaluwarsaPada: expiresAt,
    dicabutPada: 0,
    dibuatPada: now,
  });
  core.audit(user.id, 'MASUK', 'Pengguna', user.id, {});
  const fresh = core.findUserById(user.id) || user;
  return {
    user: core.sanitizeUser({ ...fresh, gagalLogin: 0, terkunciSampai: 0 }),
    settings: core.publicSettings(settings),
    serverNow: now,
    sesi: { token, expiresAt },
  };
}

export function me(core: CoreBase, auth: AuthContext) {
  return {
    user: core.sanitizeUser(auth.actor),
    settings: core.publicSettings(),
    serverNow: core.now(),
    sesiBerakhirPada: auth.session.kedaluwarsaPada,
    izin: {
      admin: auth.actor.peran.includes('admin'),
      kepala: auth.actor.peran.includes('kepala') || auth.actor.peran.includes('admin'),
    },
  };
}

export function logout(core: CoreBase, auth: AuthContext) {
  core.d.store.update('Sesi', auth.session.id, { dicabutPada: core.now() });
  return { pesan: 'Anda telah keluar dari aplikasi.' };
}

export function changePin(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const oldPin = typeof payload.pinLama === 'string' ? payload.pinLama.trim() : '';
  const newPin = typeof payload.pinBaru === 'string' ? payload.pinBaru.trim() : '';
  if (!isSixDigitPin(oldPin)) fail('VALIDASI', 'PIN saat ini harus terdiri dari 6 angka.', { pinLama: 'PIN harus 6 angka.' });
  if (!isSixDigitPin(newPin)) fail('VALIDASI', 'PIN baru harus terdiri dari 6 angka.', { pinBaru: 'PIN harus 6 angka.' });
  if (oldPin === newPin) fail('PIN_SAMA', 'PIN baru harus berbeda dari PIN saat ini.');
  if (!verifyPin(core.d.crypto, oldPin, auth.actor.pinHash, auth.actor.pinSalt, core.d.pinPepper)) {
    fail('PIN_LAMA_SALAH', 'PIN saat ini salah.');
  }
  const now = core.now();
  const salt = makeSalt(core.d.crypto);
  const hash = hashPin(core.d.crypto, newPin, salt, core.d.pinPepper, core.d.pinRounds);
  core.d.store.update('Pengguna', auth.actor.id, {
    pinHash: hash,
    pinSalt: salt,
    harusGantiPin: false,
    gagalLogin: 0,
    terkunciSampai: 0,
    diperbaruiPada: now,
  });
  core.revokeSessions(auth.actor.id, auth.session.id);
  core.audit(auth.actor.id, 'UBAH_PIN', 'Pengguna', auth.actor.id, {});
  return { pesan: 'PIN berhasil diubah. Sesi di perangkat lain telah dikeluarkan.' };
}

export function listUsers(core: CoreBase, auth: AuthContext) {
  core.requireAdmin(auth.actor);
  const users = core.d.store.list<User>('Pengguna');
  const monthlyLimits = getMonthlyLeaveLimits(core.d.store, users.map((user) => user.id));
  return {
    pengguna: users
      .map((user) => ({
        ...core.sanitizeUser(user),
        kuotaCutiBulanan: monthlyLimits.get(user.id) ?? DEFAULT_MONTHLY_LEAVE_LIMIT,
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id')),
  };
}

export function createUser(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const now = core.now();
  const users = core.d.store.list<User>('Pengguna');
  const username = usernameValue(payload.username);
  if (users.some((user) => user.username.toLowerCase() === username)) {
    fail('USERNAME_DIPAKAI', 'Username sudah digunakan. Pilih username lain.', {
      username: 'Username sudah digunakan.',
    });
  }
  const nama = requiredString(payload.nama, 'nama', 'Nama lengkap', { min: 2, max: 80 });
  const email = emailValue(payload.email, 'email', 'Email');
  const monthlyLimit =
    payload.kuotaCutiBulanan === undefined
      ? DEFAULT_MONTHLY_LEAVE_LIMIT
      : requiredNumber(payload.kuotaCutiBulanan, 'kuotaCutiBulanan', 'Batas cuti bulanan', {
          min: 0,
          max: 31,
          integer: true,
        });
  const peran = core.rolesFrom(payload.peran);
  const aktif = payload.aktif === undefined ? true : booleanValue(payload.aktif, true);
  const shifts = core.d.store.list<Shift>('Shift');
  const wantedShift = typeof payload.shiftId === 'string' ? payload.shiftId : '';
  const shift =
    shifts.find((row) => row.id === wantedShift) ||
    (wantedShift
      ? undefined
      : shifts.find((row) => row.id === 'shift_pagi') || shifts.find((row) => row.aktif) || shifts[0]);
  if (payload.shiftId !== undefined && !shift) {
    fail('TIDAK_DITEMUKAN', 'Shift kerja untuk karyawan tidak ditemukan.');
  }
  const defaultDays = defaultWorkdaysForShift(shift);
  const hariKerja = payload.hariKerja === undefined ? defaultDays : workdaysFromPayload(payload.hariKerja);
  const pin = randomPin(core.d.crypto);
  const salt = makeSalt(core.d.crypto);
  const hash = hashPin(core.d.crypto, pin, salt, core.d.pinPepper, core.d.pinRounds);
  const user: User = {
    id: core.makeId('usr'),
    username,
    nama,
    email,
    peran,
    aktif,
    pinHash: hash,
    pinSalt: salt,
    fotoProfilId: '',
    fotoProfilDihapus: 0,
    shiftId: shift?.id || wantedShift || 'shift_pagi',
    hariKerja,
    tanggalDikecualikan: [],
    harusGantiPin: true,
    gagalLogin: 0,
    terkunciSampai: 0,
    dibuatPada: now,
    diperbaruiPada: now,
  };
  core.d.store.insert('Pengguna', user as unknown as Record<string, unknown>);
  setMonthlyLeaveLimit(core.d.store, user.id, monthlyLimit);
  if (payload.shiftId !== undefined || payload.hariKerja !== undefined) {
    // Form Admin selalu mengirim jenis shift; jadwal langsung diisi untuk horizon berjalan.
    fillAutoSchedules(core.d.store, now, core.getSettings(), { userId: user.id });
  }
  core.audit(auth.actor.id, 'TAMBAH_PENGGUNA', 'Pengguna', user.id, {
    username,
    peran,
    shiftId: user.shiftId,
    hariKerja: user.hariKerja,
  });
  return {
    pengguna: { ...core.sanitizeUser(user), kuotaCutiBulanan: monthlyLimit },
    pinSementara: pin,
    pesan: 'Karyawan berhasil ditambahkan. Sampaikan PIN sementara secara langsung kepada yang bersangkutan.',
  };
}

export function updateProfile(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  const current = auth.actor;
  const now = core.now();
  const nama =
    payload.nama === undefined
      ? requiredString(current.nama, 'nama', 'Nama lengkap', { min: 2, max: 80 })
      : requiredString(payload.nama, 'nama', 'Nama lengkap', { min: 2, max: 80 });
  const email = emailValue(payload.email === undefined ? current.email : payload.email, 'email', 'Email');
  const oldPhotoId = current.fotoProfilId || '';
  let nextPhotoId = oldPhotoId;
  let nextDeletedAt = Number(current.fotoProfilDihapus || 0);
  let uploadedPhotoId = '';
  if (typeof payload.fotoBase64 === 'string' && payload.fotoBase64) {
    const photo = validateProfilePhoto(payload.fotoBase64);
    uploadedPhotoId = core.d.drive.saveFile(
      'foto',
      `profil_${current.id}_${now}.jpg`,
      'image/jpeg',
      photo.base64,
      now,
    );
    nextPhotoId = uploadedPhotoId;
    nextDeletedAt = 0;
  } else if (payload.hapusFoto === true) {
    nextPhotoId = '';
    nextDeletedAt = oldPhotoId ? now : nextDeletedAt;
  }
  try {
    core.d.store.update('Pengguna', current.id, {
      nama,
      email,
      fotoProfilId: nextPhotoId,
      fotoProfilDihapus: nextDeletedAt,
      diperbaruiPada: now,
    });
  } catch (error) {
    if (uploadedPhotoId) core.d.drive.deleteFile(uploadedPhotoId);
    throw error;
  }
  if (oldPhotoId && oldPhotoId !== nextPhotoId) core.d.drive.deleteFile(oldPhotoId);
  core.audit(current.id, 'UBAH_PROFIL', 'Pengguna', current.id, {
    nama,
    email,
    gantiFoto: Boolean(uploadedPhotoId),
    hapusFoto: payload.hapusFoto === true && !uploadedPhotoId,
  });
  const updated = core.findUserById(current.id) || {
    ...current,
    nama,
    email,
    fotoProfilId: nextPhotoId,
    fotoProfilDihapus: nextDeletedAt,
    diperbaruiPada: now,
  };
  return { pengguna: core.sanitizeUser(updated), pesan: 'Profil berhasil diperbarui.' };
}

function sameRoles(a: Role[], b: Role[]): boolean {
  return a.length === b.length && a.every((role) => b.includes(role));
}

export function updateUser(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID karyawan');
  const users = core.d.store.list<User>('Pengguna');
  const target = core.findUserById(id, users);
  if (!target) fail('TIDAK_DITEMUKAN', 'Data karyawan tidak ditemukan.');
  const nama = payload.nama === undefined ? target.nama : requiredString(payload.nama, 'nama', 'Nama lengkap', { min: 2, max: 80 });
  const email = payload.email === undefined ? target.email : emailValue(payload.email, 'email', 'Email');
  const peran = payload.peran === undefined ? core.rolesFrom(target.peran) : core.rolesFrom(payload.peran);
  const aktif = payload.aktif === undefined ? target.aktif : booleanValue(payload.aktif, target.aktif);
  const monthlyLimit =
    payload.kuotaCutiBulanan === undefined
      ? undefined
      : requiredNumber(payload.kuotaCutiBulanan, 'kuotaCutiBulanan', 'Batas cuti bulanan', {
          min: 0,
          max: 31,
          integer: true,
        });
  if (target.id === auth.actor.id) {
    if (!sameRoles(target.peran, peran)) {
      fail('AKSI_TIDAK_DIIZINKAN', 'Anda tidak dapat mengubah peran akun sendiri.');
    }
    if (aktif !== target.aktif) {
      fail('AKSI_TIDAK_DIIZINKAN', 'Anda tidak dapat menonaktifkan akun sendiri.');
    }
  }
  const wasActiveAdmin = target.aktif && target.peran.includes('admin');
  const willActiveAdmin = aktif && peran.includes('admin');
  if (wasActiveAdmin && !willActiveAdmin) {
    const otherAdmins = users.filter(
      (user) => user.id !== target.id && user.aktif && user.peran.includes('admin'),
    );
    if (otherAdmins.length === 0) {
      fail('ADMIN_TERAKHIR', 'Minimal harus ada satu Admin aktif di klinik.');
    }
  }
  const now = core.now();
  const hasShiftAssignment = payload.shiftId !== undefined || payload.hariKerja !== undefined;
  const shifts = core.d.store.list<Shift>('Shift');
  let nextShiftId = target.shiftId || '';
  const currentShift =
    shifts.find((row) => row.id === nextShiftId) ||
    shifts.find((row) => row.id === 'shift_pagi') ||
    shifts.find((row) => row.aktif) ||
    shifts[0];
  let nextWorkdays = normalizeWorkdays(target.hariKerja, defaultWorkdaysForShift(currentShift));
  if (payload.shiftId !== undefined) {
    const chosen = typeof payload.shiftId === 'string' ? payload.shiftId : '';
    const shift = shifts.find((row) => row.id === chosen);
    if (!shift) fail('TIDAK_DITEMUKAN', 'Shift kerja untuk karyawan tidak ditemukan.');
    nextShiftId = shift.id;
    if (payload.hariKerja === undefined) nextWorkdays = defaultWorkdaysForShift(shift);
  }
  if (payload.hariKerja !== undefined) nextWorkdays = workdaysFromPayload(payload.hariKerja);
  const patch: Record<string, unknown> = { nama, email, peran, aktif, diperbaruiPada: now };
  if (hasShiftAssignment) {
    patch.shiftId = nextShiftId || currentShift?.id || 'shift_pagi';
    patch.hariKerja = nextWorkdays;
  }
  core.d.store.update('Pengguna', target.id, patch);
  if (monthlyLimit !== undefined) setMonthlyLeaveLimit(core.d.store, target.id, monthlyLimit);
  if (target.aktif && !aktif) core.revokeSessions(target.id);
  if (hasShiftAssignment) {
    const refreshed = core.findUserById(target.id);
    if (refreshed) syncUserAutoSchedules(core.d.store, now, core.getSettings(), refreshed);
  }
  const updated = core.findUserById(target.id);
  core.audit(auth.actor.id, 'UBAH_PENGGUNA', 'Pengguna', target.id, {
    nama,
    email,
    peran,
    aktif,
    ...(hasShiftAssignment ? { shiftId: patch.shiftId, hariKerja: patch.hariKerja } : {}),
    ...(monthlyLimit !== undefined ? { kuotaCutiBulanan: monthlyLimit } : {}),
  });
  return {
    pengguna: {
      ...core.sanitizeUser(updated || { ...target, ...patch }),
      kuotaCutiBulanan: monthlyLimit ?? getMonthlyLeaveLimit(core.d.store, target.id),
    },
    pesan: 'Data karyawan berhasil diperbarui.',
  };
}

export function resetUserPin(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID karyawan');
  const target = core.findUserById(id);
  if (!target) fail('TIDAK_DITEMUKAN', 'Data karyawan tidak ditemukan.');
  if (target.id === auth.actor.id) {
    fail('AKSI_TIDAK_DIIZINKAN', 'Gunakan menu Ubah PIN untuk mengganti PIN akun Anda sendiri.');
  }
  const now = core.now();
  const pin = randomPin(core.d.crypto);
  const salt = makeSalt(core.d.crypto);
  const hash = hashPin(core.d.crypto, pin, salt, core.d.pinPepper, core.d.pinRounds);
  core.d.store.update('Pengguna', target.id, {
    pinHash: hash,
    pinSalt: salt,
    harusGantiPin: true,
    gagalLogin: 0,
    terkunciSampai: 0,
    diperbaruiPada: now,
  });
  core.revokeSessions(target.id);
  core.audit(auth.actor.id, 'RESET_PIN', 'Pengguna', target.id, {});
  return {
    pengguna: core.sanitizeUser({ ...target, harusGantiPin: true, terkunciSampai: 0 }),
    pinSementara: pin,
    pesan: 'PIN berhasil direset. Sesi lama karyawan telah dicabut. Sampaikan PIN sementara secara langsung.',
  };
}

export function assertObjectPayload(payload: unknown): Record<string, unknown> {
  if (!isObject(payload)) fail('VALIDASI', 'Format permintaan tidak valid.');
  return payload;
}

export function deleteUser(core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) {
  core.requireAdmin(auth.actor);
  const id = requiredString(payload.id, 'id', 'ID karyawan');
  const users = core.d.store.list<User>('Pengguna');
  const target = core.findUserById(id, users);
  if (!target) fail('TIDAK_DITEMUKAN', 'Data karyawan tidak ditemukan.');
  if (target.id === auth.actor.id) {
    fail('AKSI_TIDAK_DIIZINKAN', 'Anda tidak dapat menghapus akun sendiri.');
  }
  if (
    target.aktif &&
    target.peran.includes('admin') &&
    users.filter((user) => user.id !== target.id && user.aktif && user.peran.includes('admin')).length === 0
  ) {
    fail('ADMIN_TERAKHIR', 'Minimal harus ada satu Admin aktif di klinik.');
  }
  if (payload.konfirmasiUsername !== target.username) {
    fail('KONFIRMASI_TIDAK_COCOK', `Ketik username ${target.username} untuk mengonfirmasi penghapusan.`);
  }

  const schedules = core.d.store.list<Schedule>('Jadwal').filter((row) => row.userId === target.id);
  const scheduleIds = new Set(schedules.map((row) => row.id));
  const attendance = core.d.store
    .list<Attendance>('Absensi')
    .filter((row) => row.userId === target.id || scheduleIds.has(row.jadwalId));
  const requests = core.d.store.list<RequestRecord>('Pengajuan').filter((row) => {
    const data = row.data || {};
    return (
      row.pemohonId === target.id ||
      data.rekanId === target.id ||
      scheduleIds.has(String(data.jadwalSayaId || '')) ||
      scheduleIds.has(String(data.jadwalRekanId || ''))
    );
  });
  const balances = core.d.store.list<LeaveBalance>('SaldoCuti').filter((row) => row.userId === target.id);
  const sessions = core.d.store.list<Session>('Sesi').filter((row) => row.userId === target.id);

  const fileIds = new Set<string>();
  if (target.fotoProfilId) fileIds.add(target.fotoProfilId);
  for (const row of attendance) {
    if (row.fotoMasukId) fileIds.add(row.fotoMasukId);
    if (row.fotoPulangId) fileIds.add(row.fotoPulangId);
  }
  for (const row of requests) {
    if (row.lampiranId) fileIds.add(row.lampiranId);
  }

  for (const row of sessions) core.d.store.remove('Sesi', row.id);
  deleteMonthlyLeaveLimit(core.d.store, target.id);
  for (const row of balances) core.d.store.remove('SaldoCuti', row.id);
  for (const row of attendance) core.d.store.remove('Absensi', row.id);
  for (const row of requests) core.d.store.remove('Pengajuan', row.id);
  for (const row of schedules) core.d.store.remove('Jadwal', row.id);
  core.d.store.remove('Pengguna', target.id);

  let fileGagal = 0;
  for (const fileId of fileIds) {
    if (!core.d.drive.deleteFile(fileId)) fileGagal += 1;
  }
  core.audit(auth.actor.id, 'HAPUS_PENGGUNA', 'Pengguna', target.id, {
    username: target.username,
    nama: target.nama,
    jadwal: schedules.length,
    absensi: attendance.length,
    pengajuan: requests.length,
    file: fileIds.size,
  });
  return {
    pesan: `Pengguna ${target.nama} beserta seluruh data terkait telah dihapus.`,
    dihapus: {
      pengguna: target.username,
      jadwal: schedules.length,
      absensi: attendance.length,
      pengajuan: requests.length,
      file: fileIds.size,
      fileGagal,
    },
  };
}
