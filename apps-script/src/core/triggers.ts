import {
  type Attendance,
  type RequestRecord,
  type Schedule,
  type User,
} from '../models';
import {
  addDaysDate,
  addMonthsDate,
  localDate,
  scheduleBounds,
} from '../time';
import type { CoreBase } from './base';
import { reminderEmail, retryFailedEmails } from './notify';

export function runReminderTick(core: CoreBase) {
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const today = localDate(now, tz);
  const yesterday = addDaysDate(today, -1);
  const holidays = core.getHolidayMap();
  const retry = retryFailedEmails(core);
  const schedules = core.d.store
    .list<Schedule>('Jadwal')
    .filter(
      (row) =>
        (row.tanggal === today || row.tanggal === yesterday) &&
        row.status === 'kerja' &&
        !holidays.has(row.tanggal),
    );
  const attendanceBySchedule = new Map(
    core.d.store.list<Attendance>('Absensi').map((row) => [row.jadwalId, row]),
  );
  const users = core.d.store.list<User>('Pengguna');
  let pengingatMasuk = 0;
  let pengingatPulang = 0;
  let gagal = 0;
  for (const schedule of schedules) {
    const user = users.find((item) => item.id === schedule.userId);
    if (!user || !user.aktif || !user.email) continue;
    const bounds = scheduleBounds(schedule, tz);
    const attendance = attendanceBySchedule.get(schedule.id);
    const hasCheckin = Boolean(attendance && attendance.status === 'hadir' && attendance.masukPada > 0);
    const hasCheckout = Boolean(hasCheckin && attendance && attendance.pulangPada > 0);
    const leadIn = settings.pengingatMasukMenit * 60_000;
    if (!hasCheckin && now >= bounds.mulai - leadIn && now < bounds.selesai) {
      const result = reminderEmail(core, {
        kunci: `pengingat_masuk:${schedule.id}`,
        penerima: user.email,
        jenis: 'pengingat_masuk',
        userId: user.id,
        penerimaNama: user.nama,
        jam: schedule.jamMasuk,
        shiftNama: schedule.shiftNama,
        tanggal: schedule.tanggal,
      });
      if (result === 'terkirim') pengingatMasuk += 1;
      if (result === 'gagal') gagal += 1;
    }
    if (hasCheckin && !hasCheckout) {
      const leadOut = settings.pengingatPulangMenit * 60_000;
      const latest = bounds.selesai + settings.jendelaPulangSetelahMenit * 60_000;
      if (now >= bounds.selesai - leadOut && now <= latest) {
        const result = reminderEmail(core, {
          kunci: `pengingat_pulang:${schedule.id}`,
          penerima: user.email,
          jenis: 'pengingat_pulang',
          userId: user.id,
          penerimaNama: user.nama,
          jam: schedule.jamPulang,
          shiftNama: schedule.shiftNama,
          tanggal: schedule.tanggal,
        });
        if (result === 'terkirim') pengingatPulang += 1;
        if (result === 'gagal') gagal += 1;
      }
    }
  }
  return {
    retry,
    pengingatMasuk,
    pengingatPulang,
    gagal,
    dijalankanPada: now,
  };
}

export function runCleanup(core: CoreBase) {
  const settings = core.getSettings();
  const now = core.now();
  const tz = settings.zonaWaktu;
  const cutoff = addMonthsDate(localDate(now, tz), -settings.retensiBulan);
  let dihapus = 0;
  let gagal = 0;
  let fileTidakAda = 0;
  const attendance = core.d.store.list<Attendance>('Absensi');
  const requests = core.d.store.list<RequestRecord>('Pengajuan');

  const cleanupFile = (
    sheet: 'Absensi' | 'Pengajuan',
    rowId: string,
    fileId: string,
    flagField: 'fotoMasukDihapus' | 'fotoPulangDihapus' | 'lampiranDihapus',
    currentFlag: number,
  ): void => {
    if (!fileId || Number(currentFlag || 0) > 0) return;
    const meta = core.d.drive.getMeta(fileId);
    if (!meta) {
      core.d.store.update(sheet, rowId, { [flagField]: now });
      fileTidakAda += 1;
      return;
    }
    const createdDate = localDate(Number(meta.createdAt), tz);
    if (createdDate >= cutoff) return;
    if (core.d.drive.deleteFile(fileId)) {
      core.d.store.update(sheet, rowId, { [flagField]: now });
      dihapus += 1;
    } else {
      gagal += 1;
    }
  };

  for (const row of attendance) {
    cleanupFile('Absensi', row.id, row.fotoMasukId, 'fotoMasukDihapus', row.fotoMasukDihapus);
    cleanupFile('Absensi', row.id, row.fotoPulangId, 'fotoPulangDihapus', row.fotoPulangDihapus);
  }
  for (const row of requests) {
    cleanupFile('Pengajuan', row.id, row.lampiranId, 'lampiranDihapus', row.lampiranDihapus);
  }
  core.audit('sistem', 'PEMBERSIHAN_FILE', 'Drive', cutoff, {
    batasTanggal: cutoff,
    dihapus,
    gagal,
    fileTidakAda,
    retensiBulan: settings.retensiBulan,
  });
  return { batasTanggal: cutoff, dihapus, gagal, fileTidakAda, dijalankanPada: now };
}
