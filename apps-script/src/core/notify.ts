import type { RequestRecord, Settings, User } from '../models';
import type { CoreBase } from './base';

export const REQUEST_TYPE_LABELS: Record<string, string> = {
  cuti: 'Cuti',
  izin: 'Izin',
  sakit: 'Sakit',
  tukar: 'Tukar Shift',
  koreksi: 'Koreksi Lupa Absen',
};

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  menunggu_rekan: 'Menunggu persetujuan rekan',
  menunggu_kepala: 'Menunggu persetujuan Kepala klinik',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  dibatalkan: 'Dibatalkan',
};

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function emailLayout(settings: Settings, title: string, paragraphs: string[]): string {
  const url = settings.urlPublik ? esc(settings.urlPublik) : '';
  const button = url
    ? `<p style="margin:24px 0 8px"><a href="${url}" style="display:inline-block;background:#1f6b44;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:700">Buka absensi-klinik</a></p>`
    : '';
  const body = paragraphs.map((text) => `<p style="margin:0 0 12px;line-height:1.6;color:#25352d">${text}</p>`).join('');
  return [
    '<div style="background:#fff6f9;padding:24px;font-family:Arial,Helvetica,sans-serif">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #f2dbe2;border-radius:20px;overflow:hidden">',
    '<div style="background:#f9dce7;padding:20px 24px">',
    `<div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#7c3a55;font-weight:700">absensi-klinik</div>`,
    `<h1 style="margin:6px 0 0;font-size:22px;color:#37262d">${esc(title)}</h1>`,
    '</div>',
    `<div style="padding:24px"><p style="margin:0 0 12px;color:#25352d">Halo,</p>${body}${button}`,
    `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e7efe9;color:#6b7770;font-size:12px">Email otomatis dari ${esc(settings.namaKlinik)}. Jangan membalas email ini.</p>`,
    '</div></div></div>',
  ].join('');
}

export type SendResult = 'terkirim' | 'gagal' | 'dilewati';

export interface EmailInput {
  kunci: string;
  jenis: string;
  referensi: string;
  penerima: string;
  subjek: string;
  isiHtml: string;
}

export function sendEmailLogged(core: CoreBase, input: EmailInput): SendResult {
  const recipient = String(input.penerima || '').trim().toLowerCase();
  if (!recipient) return 'dilewati';
  try {
    const logs = core.d.store.list<Record<string, unknown>>('EmailLog');
    const existing = logs.find((row) => row.kunci === input.kunci);
    if (existing) {
      if (existing.status === 'terkirim' || existing.status === 'proses') return 'dilewati';
      if (Number(existing.percobaan || 0) >= 3) return 'dilewati';
      const now = core.now();
      const attempts = Number(existing.percobaan || 0) + 1;
      core.d.store.update('EmailLog', String(existing.id), {
        percobaan: attempts,
        status: 'proses',
        subjek: input.subjek,
        isiHtml: input.isiHtml,
        galat: '',
      });
      try {
        core.d.mail.send(recipient, input.subjek, input.isiHtml);
        core.d.store.update('EmailLog', String(existing.id), {
          status: 'terkirim',
          dikirimPada: now,
          galat: '',
        });
        return 'terkirim';
      } catch (error) {
        core.d.store.update('EmailLog', String(existing.id), {
          status: 'gagal',
          galat: String(error instanceof Error ? error.message : error).slice(0, 500),
        });
        return 'gagal';
      }
    }

    const now = core.now();
    const log = {
      id: core.makeId('email'),
      kunci: input.kunci,
      jenis: input.jenis,
      referensi: input.referensi,
      penerima: recipient,
      subjek: input.subjek,
      isiHtml: input.isiHtml,
      status: 'proses',
      percobaan: 1,
      dibuatPada: now,
      dikirimPada: 0,
      galat: '',
    };
    core.d.store.insert('EmailLog', log);
    try {
      core.d.mail.send(recipient, input.subjek, input.isiHtml);
      core.d.store.update('EmailLog', String(log.id), {
        status: 'terkirim',
        dikirimPada: now,
        galat: '',
      });
      return 'terkirim';
    } catch (error) {
      core.d.store.update('EmailLog', String(log.id), {
        status: 'gagal',
        galat: String(error instanceof Error ? error.message : error).slice(0, 500),
      });
      return 'gagal';
    }
  } catch {
    return 'gagal';
  }
}

export function retryFailedEmails(core: CoreBase): { dicoba: number; berhasil: number } {
  const failed = core.d.store
    .list<Record<string, unknown>>('EmailLog')
    .filter((row) => row.status === 'gagal' && Number(row.percobaan || 0) < 3);
  let berhasil = 0;
  for (const row of failed) {
    const result = sendEmailLogged(core, {
      kunci: String(row.kunci),
      jenis: String(row.jenis || ''),
      referensi: String(row.referensi || ''),
      penerima: String(row.penerima || ''),
      subjek: String(row.subjek || ''),
      isiHtml: String(row.isiHtml || ''),
    });
    if (result === 'terkirim') berhasil += 1;
  }
  return { dicoba: failed.length, berhasil };
}

function supervisorUsers(users: User[]): User[] {
  return users.filter(
    (user) =>
      user.aktif &&
      Array.isArray(user.peran) &&
      (user.peran.includes('kepala') || user.peran.includes('admin')),
  );
}

function userName(core: CoreBase, id: string | undefined, users?: User[]): string {
  if (!id) return '-';
  return core.findUserById(id, users)?.nama || '-';
}

function requestSummary(core: CoreBase, request: RequestRecord): string {
  const data = request.data || {};
  if (request.jenis === 'tukar') {
    const jadwal = core.d.store.list<Record<string, unknown>>('Jadwal');
    const a = jadwal.find((row) => row.id === data.jadwalSayaId);
    const b = jadwal.find((row) => row.id === data.jadwalRekanId);
    const label = (row: Record<string, unknown> | undefined) =>
      row ? `${esc(row.tanggal)} — ${esc(row.shiftNama)} (${esc(row.jamMasuk)}–${esc(row.jamPulang)})` : '-';
    return `Jadwal pemohon: ${label(a)}<br>Jadwal rekan: ${label(b)}`;
  }
  if (request.jenis === 'koreksi') {
    const text = [data.jamMasuk ? `jam masuk ${esc(data.jamMasuk)}` : '', data.jamPulang ? `jam pulang ${esc(data.jamPulang)}` : '']
      .filter(Boolean)
      .join(', ');
    return `Tanggal ${esc(data.tanggal)} — koreksi ${text}`;
  }
  return `Tanggal ${esc(data.tanggalMulai)} s.d. ${esc(data.tanggalSelesai)}`;
}

function requestDetailParagraphs(core: CoreBase, request: RequestRecord): string[] {
  return [
    `<strong>Jenis:</strong> ${esc(REQUEST_TYPE_LABELS[request.jenis] || request.jenis)}`,
    `<strong>Pemohon:</strong> ${esc(userName(core, request.pemohonId))}`,
    `<strong>Rincian:</strong> ${requestSummary(core, request)}`,
    ...(request.alasan ? [`<strong>Alasan:</strong> ${esc(request.alasan)}`] : []),
  ];
}

function sendIfEmail(
  core: CoreBase,
  user: User | undefined,
  input: Omit<EmailInput, 'penerima'>,
): SendResult {
  if (!user || !user.email) return 'dilewati';
  return sendEmailLogged(core, { ...input, penerima: user.email });
}

export function notifyNewRequest(core: CoreBase, request: RequestRecord): void {
  const settings = core.getSettings();
  const users = core.d.store.list<User>('Pengguna');
  const pemohon = core.findUserById(request.pemohonId, users);
  const pemohonName = pemohon?.nama || 'Karyawan';
  const typeLabel = REQUEST_TYPE_LABELS[request.jenis] || request.jenis;
  if (request.jenis === 'tukar') {
    const rekan = core.findUserById(request.data.rekanId, users);
    const title = 'Permintaan tukar shift';
    const html = emailLayout(settings, title, [
      `<strong>${esc(pemohonName)}</strong> meminta persetujuan Anda untuk tukar shift.`,
      ...requestDetailParagraphs(core, request).slice(2),
      'Buka aplikasi lalu pilih menu Persetujuan untuk menyetujui atau menolak. Persetujuan Anda akan diteruskan ke Kepala klinik.',
    ]);
    sendIfEmail(core, rekan, {
      kunci: `tukar_rekan:${request.id}:${rekan?.id || ''}`,
      jenis: 'tukar_menunggu_rekan',
      referensi: request.id,
      subjek: `[${settings.namaKlinik}] Permintaan tukar shift dari ${pemohonName}`,
      isiHtml: html,
    });
    return;
  }
  const heads = supervisorUsers(users);
  const title = `Pengajuan ${typeLabel.toLowerCase()} baru`;
  const html = emailLayout(settings, title, [
    'Ada pengajuan baru yang menunggu persetujuan Kepala klinik.',
    ...requestDetailParagraphs(core, request),
    'Buka aplikasi lalu pilih menu Persetujuan untuk meninjau pengajuan ini.',
  ]);
  for (const head of heads) {
    sendIfEmail(core, head, {
      kunci: `pengajuan_baru:${request.id}:${head.id}`,
      jenis: 'pengajuan_masuk',
      referensi: request.id,
      subjek: `[${settings.namaKlinik}] Pengajuan ${typeLabel.toLowerCase()} baru — ${pemohonName}`,
      isiHtml: html,
    });
  }
}

export function notifySwapApprovedByPeer(core: CoreBase, request: RequestRecord): void {
  const settings = core.getSettings();
  const users = core.d.store.list<User>('Pengguna');
  const pemohonName = userName(core, request.pemohonId, users);
  const rekanName = userName(core, request.data.rekanId, users);
  const title = 'Tukar shift menunggu persetujuan akhir';
  const html = emailLayout(settings, title, [
    `Permintaan tukar shift dari <strong>${esc(pemohonName)}</strong> telah disetujui oleh <strong>${esc(rekanName)}</strong>.`,
    ...requestDetailParagraphs(core, request),
    'Buka menu Persetujuan untuk menyetujui atau menolak pengajuan ini.',
  ]);
  for (const head of supervisorUsers(users)) {
    if (head.id === request.data.rekanId) continue;
    sendIfEmail(core, head, {
      kunci: `tukar_kepala:${request.id}:${head.id}`,
      jenis: 'tukar_menunggu_kepala',
      referensi: request.id,
      subjek: `[${settings.namaKlinik}] Tukar shift menunggu persetujuan Kepala klinik`,
      isiHtml: html,
    });
  }
}

export function notifyRequestResult(core: CoreBase, request: RequestRecord, actorId: string): void {
  const settings = core.getSettings();
  const users = core.d.store.list<User>('Pengguna');
  const statusText = request.status === 'disetujui' ? 'disetujui' : 'ditolak';
  const typeLabel = REQUEST_TYPE_LABELS[request.jenis] || request.jenis;
  const lastNote = [...(request.riwayat || [])].reverse().find((item) => item.catatan)?.catatan || '';
  const recipients = new Set<string>();
  if (request.pemohonId !== actorId) recipients.add(request.pemohonId);
  if (request.jenis === 'tukar' && request.data.rekanId && request.data.rekanId !== actorId) {
    recipients.add(request.data.rekanId);
  }
  for (const userId of recipients) {
    const user = core.findUserById(userId, users);
    const html = emailLayout(settings, `Pengajuan ${typeLabel.toLowerCase()} ${statusText}`, [
      `Pengajuan ${esc(typeLabel.toLowerCase())} Anda telah <strong>${statusText}</strong>.`,
      ...requestDetailParagraphs(core, request),
      lastNote ? `<strong>Catatan:</strong> ${esc(lastNote)}` : '',
      request.status === 'disetujui' && ['cuti', 'izin', 'sakit', 'tukar'].includes(request.jenis)
        ? 'Jadwal dan catatan absensi terkait sudah diperbarui otomatis oleh sistem.'
        : '',
      'Buka menu Pengajuan untuk melihat rincian lengkap.',
    ].filter(Boolean));
    sendIfEmail(core, user, {
      kunci: `hasil:${request.id}:${request.status}:${userId}`,
      jenis: 'pengajuan_hasil',
      referensi: request.id,
      subjek: `[${settings.namaKlinik}] Pengajuan ${typeLabel.toLowerCase()} ${statusText}`,
      isiHtml: html,
    });
  }
}

export function reminderEmail(
  core: CoreBase,
  options: {
    kunci: string;
    penerima: string;
    jenis: 'pengingat_masuk' | 'pengingat_pulang';
    userId: string;
    penerimaNama: string;
    jam: string;
    shiftNama: string;
    tanggal: string;
  },
): SendResult {
  if (!options.penerima) return 'dilewati';
  const settings = core.getSettings();
  const isIn = options.jenis === 'pengingat_masuk';
  const title = isIn ? 'Pengingat absen masuk' : 'Pengingat absen pulang';
  const body = isIn
    ? `Halo ${esc(options.penerimaNama)}, shift <strong>${esc(options.shiftNama)}</strong> hari ini dimulai pukul <strong>${esc(options.jam)}</strong>. Jangan lupa absen masuk melalui aplikasi sebelum memulai pekerjaan.`
    : `Halo ${esc(options.penerimaNama)}, shift <strong>${esc(options.shiftNama)}</strong> berakhir pukul <strong>${esc(options.jam)}</strong>. Jangan lupa absen pulang melalui aplikasi.`;
  const actionText =
    settings.metodeAbsensi === 'selfie'
      ? 'Buka beranda aplikasi, tekan tombol absen besar, lalu ambil selfie langsung dari kamera. Lokasi Anda diverifikasi server.'
      : 'Buka beranda aplikasi, tekan tombol absen besar, lalu pindai QR layar atau QR cetak di lokasi klinik. Lokasi Anda diverifikasi server.';
  const html = emailLayout(settings, title, [
    body,
    actionText,
  ]);
  return sendEmailLogged(core, {
    kunci: options.kunci,
    jenis: options.jenis,
    referensi: options.userId,
    penerima: options.penerima,
    subjek: `[${settings.namaKlinik}] ${title} — ${options.shiftNama} pukul ${options.jam}`,
    isiHtml: html,
  });
}
