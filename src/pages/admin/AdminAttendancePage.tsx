import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { MonthControls } from '../../components/MonthControls';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Spinner,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, errorText } from '../../lib/api';
import {
  formatDateLong,
  formatTime,
  monthInTimezone,
  statusTone,
} from '../../lib/format';
import type { DayView, Timezone } from '../../types';

interface AdminAttendanceDay extends DayView {
  absensiId: string;
  absensiSumber: string;
  absensiStatus: string;
  absensiCatatan: string;
}

interface AdminAttendanceResponse {
  bulan: string;
  labelBulan: string;
  zonaWaktu: Timezone;
  hariIni: string;
  pengguna: { id: string; nama: string; username: string; aktif: boolean }[];
  userId: string;
  hari: AdminAttendanceDay[];
}

interface EditState {
  mode: 'add' | 'edit';
  day: AdminAttendanceDay;
}

export function AdminAttendancePage() {
  const { settings } = useAuth();
  const { showToast } = useToast();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const [bulan, setBulan] = useState(monthInTimezone(timezone));
  const [userId, setUserId] = useState('');
  const [data, setData] = useState<AdminAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [edit, setEdit] = useState<EditState | null>(null);
  const [masuk, setMasuk] = useState('');
  const [pulang, setPulang] = useState('');
  const [catatan, setCatatan] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteDay, setDeleteDay] = useState<AdminAttendanceDay | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<AdminAttendanceResponse>('attendance.admin.list', { bulan, userId }, )
      .then((response) => {
        if (!active) return;
        setData(response);
        if (!userId) setUserId(response.userId);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Data absensi karyawan belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bulan, userId, reloadKey]);

  const openAdd = (day: AdminAttendanceDay) => {
    setEdit({ mode: 'add', day });
    setMasuk(day.rencanaMasuk || '');
    setPulang('');
    setCatatan('');
    setFormError('');
  };

  const openEdit = (day: AdminAttendanceDay) => {
    setEdit({ mode: 'edit', day });
    setMasuk(day.masukPada ? formatTime(day.masukPada, timezone) : '');
    setPulang(day.pulangPada ? formatTime(day.pulangPada, timezone) : '');
    setCatatan(day.absensiCatatan || '');
    setFormError('');
  };

  const submitAttendance = async (event: FormEvent) => {
    event.preventDefault();
    if (!edit || !data) return;
    if (!/^\d{2}:\d{2}$/.test(masuk)) {
      setFormError('Isi jam masuk dengan format yang benar.');
      return;
    }
    if (pulang && !/^\d{2}:\d{2}$/.test(pulang)) {
      setFormError('Format jam pulang tidak valid.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const response = await api<{ pesan: string }>('attendance.admin.save', {
        userId: data.userId,
        tanggal: edit.day.tanggal,
        masuk,
        pulang,
        catatan,
      });
      showToast(response.pesan, 'success');
      setEdit(null);
      reload();
    } catch (caught) {
      setFormError(errorText(caught, 'Absensi belum dapat disimpan.'));
    } finally {
      setSaving(false);
    }
  };

  const submitDelete = async () => {
    if (!deleteDay?.absensiId) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const response = await api<{ pesan: string }>('attendance.admin.delete', { id: deleteDay.absensiId });
      showToast(response.pesan, 'success');
      setDeleteDay(null);
      reload();
    } catch (caught) {
      setDeleteError(errorText(caught, 'Absensi belum dapat dihapus.'));
    } finally {
      setDeleting(false);
    }
  };

  const selectedUser = data?.pengguna.find((person) => person.id === data.userId);

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik · Kendali penuh"
        title="Kelola absensi karyawan"
        subtitle="Admin dapat menambahkan, mengubah, dan menghapus catatan absensi karyawan kapan pun diperlukan."
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={reload}>Coba lagi</button>
        </Alert>
      ) : null}

      <Alert tone="info" title="Kendali Admin atas absensi">
        Penambahan atau perubahan manual dicatat sebagai sumber <strong>Admin</strong> dan masuk ke riwayat audit. Absensi cuti, izin, atau sakit yang berasal dari pengajuan yang disetujui tetap dikelola melalui menu Pengajuan agar saldo dan riwayatnya konsisten.
      </Alert>

      <div className="schedule-toolbar card">
        <div className="schedule-toolbar-group">
          <span className="toolbar-label">Bulan</span>
          <MonthControls bulan={bulan} onChange={setBulan} label="Pilih bulan absensi" />
        </div>
        <div className="schedule-toolbar-group schedule-filter-select">
          <label className="toolbar-label" htmlFor="attendance-admin-user">Karyawan</label>
          <select
            id="attendance-admin-user"
            className="input select"
            value={data?.userId || ''}
            onChange={(event) => setUserId(event.target.value)}
          >
            {(data?.pengguna || []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.nama}{person.aktif ? '' : ' (nonaktif)'}
              </option>
            ))}
          </select>
        </div>
        <div className="schedule-toolbar-legend">
          <Icon name="edit" size={14} />
          <span>Catatan manual Admin</span>
        </div>
      </div>

      {loading && !data ? (
        <div className="card"><Spinner label="Memuat absensi karyawan…" /></div>
      ) : data ? (
        <section className="card admin-attendance-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">{data.labelBulan}</span>
              <h2>{selectedUser?.nama || 'Karyawan'}</h2>
              <p>Semua tanggal dalam bulan ini. Absensi yang sudah tercatat dapat diedit atau dihapus; hari kerja tanpa absensi dapat ditambahkan manual.</p>
            </div>
            <Badge tone="neutral">{data.hari.filter((day) => day.hadir).length} hari hadir</Badge>
          </div>
          {data.hari.length === 0 ? (
            <EmptyState icon="calendar" title="Belum ada data" />
          ) : (
            <div className="admin-attendance-list">
              <div className="admin-attendance-head" aria-hidden="true">
                <span>Tanggal</span><span>Shift & rencana</span><span>Catatan aktual</span><span>Aksi</span>
              </div>
              {data.hari.map((day) => {
                const hasSchedule = Boolean(day.shiftNama);
                const isExcused = day.cuti || day.izin || day.sakit;
                const future = day.tanggal > data.hariIni;
                const editable = day.hariKerja && day.tanggal <= data.hariIni;
                return (
                  <div key={day.tanggal} className={`admin-attendance-row${!hasSchedule ? ' is-quiet' : ''}`}>
                    <div className="admin-attendance-date">
                      <strong>{Number(day.tanggal.slice(8, 10))}</strong>
                      <span>{day.namaHari.slice(0, 3)} · {day.tanggal.slice(5, 7)}/{day.tanggal.slice(0, 4)}</span>
                    </div>
                    <div className="admin-attendance-shift">
                      {hasSchedule ? (
                        <>
                          <strong>{day.shiftNama}</strong>
                          <span>{day.rencanaMasuk}–{day.rencanaPulang}</span>
                        </>
                      ) : (
                        <span>{day.hariLibur ? `Hari libur · ${day.hariLibur}` : 'Tidak dijadwalkan'}</span>
                      )}
                    </div>
                    <div className="admin-attendance-actual">
                      <div className="admin-attendance-status">
                        <Badge tone={statusTone(day.status)}>{day.status}</Badge>
                        {day.absensiSumber === 'admin' ? <small>Diisi Admin</small> : null}
                      </div>
                      {day.hadir ? (
                        <span className="admin-attendance-times">
                          <Icon name="clock" size={14} />
                          {day.masukPada ? formatTime(day.masukPada, timezone) : '—'} – {day.pulangPada ? formatTime(day.pulangPada, timezone) : '—'}
                          {day.menitTerlambat ? ` · terlambat ${day.menitTerlambat} m` : ''}
                        </span>
                      ) : isExcused ? (
                        <span className="admin-attendance-locked"><Icon name="lock" size={13} /> Dikelola lewat pengajuan</span>
                      ) : null}
                      {day.absensiCatatan ? <small className="admin-attendance-note">{day.absensiCatatan}</small> : null}
                    </div>
                    <div className="admin-attendance-actions">
                      {editable && day.absensiId ? (
                        <>
                          <Button variant="outline" size="sm" icon="edit" onClick={() => openEdit(day)}>Edit</Button>
                          <Button variant="ghost" size="sm" icon="trash" onClick={() => { setDeleteDay(day); setDeleteError(''); }}>Hapus</Button>
                        </>
                      ) : editable && !day.absensiId ? (
                        <Button variant="outline" size="sm" icon="plus" onClick={() => openAdd(day)}>Tambah absen</Button>
                      ) : future && day.hariKerja ? (
                        <span className="admin-attendance-future"><Icon name="clock" size={13} /> Belum waktunya</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      <Modal
        open={Boolean(edit)}
        onClose={() => { if (!saving) setEdit(null); }}
        title={edit?.mode === 'edit' ? 'Edit absensi karyawan' : 'Tambah absensi karyawan'}
        subtitle={edit ? `${selectedUser?.nama || 'Karyawan'} · ${formatDateLong(edit.day.tanggal)} · ${edit.day.shiftNama}` : undefined}
        size="md"
      >
        {edit ? (
          <form className="form-stack" onSubmit={submitAttendance} noValidate>
            {formError ? <Alert tone="error">{formError}</Alert> : null}
            <div className="admin-attendance-modal-summary">
              <span><strong>Tanggal</strong>{formatDateLong(edit.day.tanggal)}</span>
              <span><strong>Shift</strong>{edit.day.shiftNama} · {edit.day.rencanaMasuk}–{edit.day.rencanaPulang}</span>
            </div>
            <div className="form-grid">
              <Field label="Jam masuk" htmlFor="admin-attendance-in" required hint="Waktu server zona klinik.">
                <input id="admin-attendance-in" className="input" type="time" value={masuk} onChange={(event) => setMasuk(event.target.value)} disabled={saving} />
              </Field>
              <Field label="Jam pulang (opsional)" htmlFor="admin-attendance-out" hint="Jika lebih kecil dari jam masuk, dianggap hari berikutnya.">
                <input id="admin-attendance-out" className="input" type="time" value={pulang} onChange={(event) => setPulang(event.target.value)} disabled={saving} />
              </Field>
            </div>
            <Field label="Catatan Admin (opsional)" htmlFor="admin-attendance-note">
              <textarea id="admin-attendance-note" className="input textarea" rows={3} value={catatan} onChange={(event) => setCatatan(event.target.value)} maxLength={500} placeholder="Contoh: ditambahkan berdasarkan konfirmasi tertulis." disabled={saving} />
            </Field>
            <Alert tone="warning">
              {edit.mode === 'edit'
                ? 'Perubahan langsung mengubah rekap kehadiran, keterlambatan, pulang awal, dan lembur. Foto bukti yang sudah ada tidak dihapus.'
                : 'Absensi manual akan tercatat sebagai hadir dengan sumber Admin. Tidak ada foto atau QR yang dibuat.'}
            </Alert>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setEdit(null)} disabled={saving}>Batal</Button>
              <Button type="submit" icon="save" loading={saving}>{edit.mode === 'edit' ? 'Simpan perubahan' : 'Tambah absensi'}</Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(deleteDay)}
        onClose={() => { if (!deleting) setDeleteDay(null); }}
        title="Hapus data absensi?"
        subtitle={deleteDay ? `${selectedUser?.nama || 'Karyawan'} · ${formatDateLong(deleteDay.tanggal)}` : undefined}
        size="sm"
      >
        <div className="form-stack">
          {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}
          <Alert tone="warning">
            Data absensi beserta foto bukti absensi terkait akan dihapus permanen. Tindakan ini tidak dapat dibatalkan. Jadwal kerja karyawan tetap tersimpan dan hari tersebut akan kembali tanpa catatan kehadiran.
          </Alert>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setDeleteDay(null)} disabled={deleting}>Batal</Button>
            <Button variant="danger" icon="trash" loading={deleting} onClick={() => void submitDelete()}>Ya, hapus absensi</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
