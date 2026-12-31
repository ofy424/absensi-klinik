import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Field,
  Modal,
  PageHeader,
  Spinner,
  cx,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { ApiError, api, errorText } from '../../lib/api';
import {
  formatDateTime,
  roleLabel,
  toNumber,
} from '../../lib/format';
import type { Role, ShiftRow, User } from '../../types';

interface UserForm {
  id: string;
  username: string;
  nama: string;
  email: string;
  peran: Role[];
  aktif: boolean;
  shiftId: string;
  hariKerja: number[];
  kuotaCutiBulanan: string;
}

const EMPTY_FORM: UserForm = {
  id: '',
  username: '',
  nama: '',
  email: '',
  peran: [],
  aktif: true,
  shiftId: 'shift_pagi',
  hariKerja: [1, 2, 3, 4, 5, 6, 0],
  kuotaCutiBulanan: '4',
};

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
  { value: 0, label: 'Minggu' },
];

function defaultWorkdaysForShift(shift: ShiftRow | undefined): number[] {
  if (!shift) return [1, 2, 3, 4, 5, 6, 0];
  const sore =
    shift.id === 'shift_sore' ||
    shift.nama.toLowerCase().includes('sore') ||
    shift.jamMasuk >= '12:00';
  return sore ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 0];
}

function workdaysLabel(days: number[]): string {
  if (days.length >= 7) return 'Senin–Minggu';
  if ([1, 2, 3, 4, 5, 6].every((day) => days.includes(day)) && !days.includes(0)) return 'Senin–Sabtu';
  const labels: Record<number, string> = { 0: 'Min', 1: 'Sen', 2: 'Sel', 3: 'Rab', 4: 'Kam', 5: 'Jum', 6: 'Sab' };
  return WEEKDAY_OPTIONS.filter((item) => days.includes(item.value)).map((item) => labels[item.value]).join(', ') || '—';
}

export function EmployeesPage() {
  const { user: currentUser, settings, refresh } = useAuth();
  const { showToast } = useToast();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const [users, setUsers] = useState<User[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [userModal, setUserModal] = useState(false);
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tempPin, setTempPin] = useState<{ nama: string; username: string; pin: string; title: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([api<{ pengguna: User[] }>('users.list'), api<{ shift: ShiftRow[] }>('shifts.list')])
      .then(([userResponse, shiftResponse]) => {
        if (!active) return;
        setUsers(userResponse.pengguna);
        setShifts(shiftResponse.shift);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Data karyawan belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  const openCreate = () => {
    const fallbackShift =
      shifts.find((shift) => shift.id === 'shift_pagi' && shift.aktif) ||
      shifts.find((shift) => shift.aktif) ||
      shifts[0];
    setForm({
      ...EMPTY_FORM,
      shiftId: fallbackShift?.id || '',
      hariKerja: defaultWorkdaysForShift(fallbackShift),
    });
    setFieldErrors({});
    setFormError('');
    setUserModal(true);
  };

  const openEdit = (user: User) => {
    setForm({
      id: user.id,
      username: user.username,
      nama: user.nama,
      email: user.email,
      peran: [...user.peran],
      aktif: user.aktif,
      shiftId: user.shiftId || 'shift_pagi',
      hariKerja: Array.isArray(user.hariKerja) && user.hariKerja.length > 0
        ? user.hariKerja
        : [1, 2, 3, 4, 5, 6, 0],
      kuotaCutiBulanan: String(user.kuotaCutiBulanan ?? 4),
    });
    setFieldErrors({});
    setFormError('');
    setUserModal(true);
  };

  const isEditingSelf = form.id === currentUser?.id;
  const toggleRole = (role: Role) => {
    setForm((current) => ({
      ...current,
      peran: current.peran.includes(role)
        ? current.peran.filter((item) => item !== role)
        : [...current.peran, role],
    }));
  };

  const needsSchedule = !form.peran.includes('admin') && !form.peran.includes('kepala');

  const setShift = (shiftId: string) => {
    const shift = shifts.find((item) => item.id === shiftId);
    setForm((current) => ({
      ...current,
      shiftId,
      hariKerja: defaultWorkdaysForShift(shift),
    }));
  };

  const toggleWorkday = (day: number) => {
    setForm((current) => ({
      ...current,
      hariKerja: current.hariKerja.includes(day)
        ? current.hariKerja.filter((item) => item !== day)
        : [...current.hariKerja, day],
    }));
  };

  const submitUser = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});
    if (form.nama.trim().length < 2) {
      setFieldErrors({ nama: 'Nama minimal 2 karakter.' });
      return;
    }
    if (!form.id && !/^[a-z0-9._-]{3,30}$/.test(form.username.trim().toLowerCase())) {
      setFieldErrors({ username: 'Username 3–30 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFieldErrors({ email: 'Masukkan alamat email yang valid.' });
      return;
    }
    if (!form.shiftId) {
      setFieldErrors({ shiftId: 'Pilih jenis shift karyawan.' });
      return;
    }
    if (form.hariKerja.length === 0) {
      setFieldErrors({ hariKerja: 'Pilih minimal satu hari kerja.' });
      return;
    }
    const monthlyLimit = toNumber(form.kuotaCutiBulanan, -1);
    if (!Number.isInteger(monthlyLimit) || monthlyLimit < 0 || monthlyLimit > 31) {
      setFieldErrors({ kuotaCutiBulanan: 'Batas cuti bulanan harus bilangan bulat 0–31 hari.' });
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        const response = await api<{ pesan: string }>('users.update', {
          id: form.id,
          nama: form.nama.trim(),
          email: form.email.trim(),
          peran: isEditingSelf ? undefined : form.peran,
          aktif: isEditingSelf ? undefined : form.aktif,
          shiftId: form.shiftId,
          hariKerja: form.hariKerja,
          kuotaCutiBulanan: monthlyLimit,
        });
        showToast(response.pesan);
        setUserModal(false);
        if (isEditingSelf) await refresh();
      } else {
        const response = await api<{ pinSementara: string; pengguna: User; pesan: string }>('users.create', {
          username: form.username.trim().toLowerCase(),
          nama: form.nama.trim(),
          email: form.email.trim(),
          peran: form.peran,
          aktif: form.aktif,
          shiftId: form.shiftId,
          hariKerja: form.hariKerja,
          kuotaCutiBulanan: monthlyLimit,
        });
        setUserModal(false);
        setTempPin({ nama: response.pengguna.nama, username: response.pengguna.username, pin: response.pinSementara, title: 'Karyawan berhasil ditambahkan' });
        showToast('Karyawan berhasil ditambahkan.');
      }
      reload();
    } catch (caught) {
      if (caught instanceof ApiError) {
        setFormError(caught.message);
        setFieldErrors(caught.fields || {});
      } else {
        setFormError(errorText(caught, 'Data karyawan belum dapat disimpan.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const submitReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    setResetError('');
    try {
      const response = await api<{ pinSementara: string; pengguna: User; pesan: string }>('users.resetPin', { id: resetTarget.id });
      const target = resetTarget;
      setResetTarget(null);
      setTempPin({ nama: target.nama, username: target.username, pin: response.pinSementara, title: 'PIN berhasil direset' });
      showToast('PIN karyawan berhasil direset.');
      reload();
    } catch (caught) {
      setResetError(errorText(caught, 'PIN belum dapat direset.'));
    } finally {
      setResetting(false);
    }
  };

  const copyPin = async () => {
    if (!tempPin) return;
    try {
      await navigator.clipboard.writeText(tempPin.pin);
      showToast('PIN sementara disalin.');
    } catch {
      showToast('Browser menolak akses papan klip. Salin PIN secara manual.', 'error');
    }
  };

  const submitDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const response = await api<{ pesan: string }>('users.delete', {
        id: deleteTarget.id,
        konfirmasiUsername: deleteConfirm.trim().toLowerCase(),
      });
      setDeleteTarget(null);
      setDeleteConfirm('');
      showToast(response.pesan);
      reload();
    } catch (caught) {
      setDeleteError(errorText(caught, 'Karyawan belum dapat dihapus.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik"
        title="Karyawan & kuota cuti"
        subtitle="Kelola akun karyawan dan batas cuti bulanan per orang."
        actions={<Button icon="plus" onClick={openCreate}>Tambah karyawan</Button>}
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={reload}>Coba lagi</button>
        </Alert>
      ) : null}

      <Alert tone="info">
        Akun baru mendapat PIN sementara yang hanya ditampilkan sekali. Karyawan wajib menggantinya saat pertama masuk. Akun terkunci otomatis setelah beberapa kali PIN salah.
      </Alert>

      <section className="card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">Tim klinik</span>
            <h2>Daftar karyawan</h2>
          </div>
          <Badge tone="neutral">{users.filter((user) => user.aktif).length} aktif · {users.length} total</Badge>
        </div>
        {loading && users.length === 0 ? (
          <Spinner label="Memuat karyawan…" />
        ) : (
          <div className="table-wrap">
            <table className="data-table employee-table">
              <thead>
                <tr>
                  <th>Karyawan</th>
                  <th>Email</th>
                  <th>Peran</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((person) => {
                  const self = person.id === currentUser?.id;
                  return (
                    <tr key={person.id}>
                      <td>
                        <div className="table-person">
                          <Avatar
                            name={person.nama}
                            photoUrl={person.fotoProfilId ? `/api/file/${encodeURIComponent(person.fotoProfilId)}` : undefined}
                          />
                          <div>
                            <strong>{person.nama} {self ? <Badge tone="pink">Anda</Badge> : null}</strong>
                            <small>@{person.username} · {shifts.find((shift) => shift.id === person.shiftId)?.nama || 'Pagi'} · {workdaysLabel(person.hariKerja)} · cuti {person.kuotaCutiBulanan ?? 4} hari/bln</small>
                          </div>
                        </div>
                      </td>
                      <td>{person.email || <span className="text-danger">Belum diisi</span>}</td>
                      <td><Badge tone={person.peran.length ? (person.peran.includes('admin') ? 'pink' : 'green') : 'neutral'}>{roleLabel(person.peran)}</Badge></td>
                      <td>
                        <div className="status-stack">
                          <Badge tone={person.aktif ? 'green' : 'neutral'}>{person.aktif ? 'Aktif' : 'Nonaktif'}</Badge>
                          {person.terkunciSementara ? (
                            <span className="lock-note"><Icon name="lock" size={13} /> Terkunci s.d. {formatDateTime(person.terkunciSampai, timezone)}</span>
                          ) : null}
                          {person.harusGantiPin ? <span className="lock-note"><Icon name="key" size={13} /> Perlu ganti PIN</span> : null}
                        </div>
                      </td>
                      <td>
                        <div className="table-actions">
                          <Button variant="outline" size="sm" icon="edit" onClick={() => openEdit(person)}>Edit</Button>
                          {!self ? (
                            <>
                              <Button variant="ghost" size="sm" icon="key" onClick={() => { setResetTarget(person); setResetError(''); }}>Reset PIN</Button>
                              <Button variant="ghost" size="sm" icon="trash" onClick={() => { setDeleteTarget(person); setDeleteConfirm(''); setDeleteError(''); }}>Hapus</Button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={userModal}
        onClose={() => { if (!saving) setUserModal(false); }}
        title={form.id ? 'Edit karyawan' : 'Tambah karyawan'}
        subtitle={form.id ? 'Perbarui data akun. Username tidak dapat diubah.' : 'Akun baru akan langsung mendapat PIN sementara.'}
        size="md"
      >
        <form className="form-stack" onSubmit={submitUser} noValidate>
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <div className="form-grid">
            <Field label="Nama lengkap" htmlFor="user-name" required error={fieldErrors.nama}>
              <input id="user-name" className="input" value={form.nama} onChange={(event) => setForm({ ...form, nama: event.target.value })} maxLength={80} disabled={saving} autoFocus />
            </Field>
            <Field label="Username" htmlFor="user-username" required error={fieldErrors.username} hint={form.id ? 'Username tidak dapat diubah.' : 'Huruf kecil, angka, titik, garis bawah, atau tanda hubung.'}>
              <input id="user-username" className="input" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value.toLowerCase().replace(/\s+/g, '') })} maxLength={30} disabled={saving || Boolean(form.id)} autoCapitalize="none" spellCheck={false} />
            </Field>
          </div>
          <Field label="Email" htmlFor="user-email" required error={fieldErrors.email} hint="Dipakai untuk notifikasi pengajuan dan pengingat absensi.">
            <input id="user-email" className="input" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} maxLength={160} disabled={saving} autoComplete="off" />
          </Field>
          <Field
            label="Batas cuti bulanan (hari)"
            htmlFor="user-monthly-leave-limit"
            required
            error={fieldErrors.kuotaCutiBulanan}
            hint="0–31 hari kerja per bulan. Pengajuan yang menunggu persetujuan ikut dihitung."
          >
            <input
              id="user-monthly-leave-limit"
              className="input"
              type="number"
              min={0}
              max={31}
              step={1}
              value={form.kuotaCutiBulanan}
              onChange={(event) => setForm({ ...form, kuotaCutiBulanan: event.target.value })}
              disabled={saving}
            />
          </Field>
          <div className="form-grid">
            <Field label="Jenis shift karyawan" htmlFor="user-shift" required error={fieldErrors.shiftId} hint={needsSchedule ? 'Pilih Pagi atau Sore. Perubahan jenis shift menyinkronkan jadwal mendatang yang belum memiliki absensi.' : 'Admin dan Kepala klinik tidak dijadwalkan dan tidak wajib absensi.'}>
              <select
                id="user-shift"
                className="input select"
                value={form.shiftId}
                onChange={(event) => setShift(event.target.value)}
                disabled={saving || !needsSchedule}
              >
                {shifts.filter((shift) => shift.aktif || shift.id === form.shiftId).map((shift) => (
                  <option key={shift.id} value={shift.id}>{shift.nama} ({shift.jamMasuk}–{shift.jamPulang}){shift.aktif ? '' : ' · nonaktif'}</option>
                ))}
              </select>
            </Field>
            <div className="field">
              <span className="field-label">Hari kerja {needsSchedule ? <span className="field-required">*</span> : null}</span>
              <div className="employee-checks employee-workdays">
                {WEEKDAY_OPTIONS.map((day) => (
                  <label key={day.value} className={cx('employee-check', form.hariKerja.includes(day.value) && 'is-checked', !needsSchedule && 'is-disabled')}>
                    <input
                      type="checkbox"
                      checked={form.hariKerja.includes(day.value)}
                      onChange={() => toggleWorkday(day.value)}
                      disabled={saving || !needsSchedule}
                    />
                    <span>{day.label}</span>
                  </label>
                ))}
              </div>
              <div className="field-hint">
                Default Pagi: Senin–Minggu. Default Sore: Senin–Sabtu. Admin dapat mengubah pilihan ini. Jadwal otomatis mengikuti pola dan tetap melewati hari libur nasional.
              </div>
              {fieldErrors.hariKerja ? <div className="field-error">{fieldErrors.hariKerja}</div> : null}
            </div>
          </div>
          <div className="field">
            <span className="field-label">Peran akun</span>
            <div className="role-checks">
              <label className="role-check is-base-role" aria-label="Karyawan, selalu aktif">
                <input type="checkbox" checked readOnly disabled />
                <span>
                  <strong>Karyawan <em>dasar</em></strong>
                  <small>Selalu aktif: absen, jadwal, riwayat, dan pengajuan.</small>
                </span>
              </label>
              <label className={cx('role-check', isEditingSelf && 'is-disabled')}>
                <input type="checkbox" checked={form.peran.includes('kepala')} onChange={() => toggleRole('kepala')} disabled={saving || isEditingSelf} />
                <span><strong>Kepala klinik</strong><small>Menyetujui pengajuan, melihat dasbor dan laporan.</small></span>
              </label>
              <label className={cx('role-check', isEditingSelf && 'is-disabled')}>
                <input type="checkbox" checked={form.peran.includes('admin')} onChange={() => toggleRole('admin')} disabled={saving || isEditingSelf} />
                <span><strong>Admin</strong><small>Mengelola karyawan, shift, jadwal, lokasi, QR, dan pengaturan.</small></span>
              </label>
            </div>
            {isEditingSelf ? <div className="field-hint">Anda tidak dapat mengubah peran atau menonaktifkan akun sendiri.</div> : null}
            <div className="field-hint">
              Semua akun otomatis memiliki peran Karyawan. Centang peran tambahan hanya jika akun ini juga perlu menyetujui pengajuan, melihat laporan, atau mengelola data klinik.
            </div>
          </div>
          <label className={cx('checkbox-inline', isEditingSelf && 'is-disabled')}>
            <input type="checkbox" checked={form.aktif} onChange={(event) => setForm({ ...form, aktif: event.target.checked })} disabled={saving || isEditingSelf} />
            <span>Akun aktif</span>
          </label>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setUserModal(false)} disabled={saving}>Batal</Button>
            <Button type="submit" icon="save" loading={saving}>{form.id ? 'Simpan perubahan' : 'Tambah & buat PIN'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => { if (!resetting) setResetTarget(null); }}
        title="Reset PIN karyawan?"
        subtitle={resetTarget ? `${resetTarget.nama} (@${resetTarget.username})` : undefined}
        size="sm"
      >
        <div className="form-stack">
          {resetError ? <Alert tone="error">{resetError}</Alert> : null}
          <Alert tone="warning">PIN lama langsung tidak berlaku dan semua sesi login karyawan ini akan dikeluarkan. PIN sementara baru hanya ditampilkan sekali.</Alert>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setResetTarget(null)} disabled={resetting}>Batal</Button>
            <Button variant="danger" icon="key" loading={resetting} onClick={() => void submitReset()}>Ya, reset PIN</Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(tempPin)}
        onClose={() => setTempPin(null)}
        title={tempPin?.title || 'PIN sementara'}
        subtitle={tempPin ? `${tempPin.nama} · @${tempPin.username}` : undefined}
        size="sm"
      >
        {tempPin ? (
          <div className="temp-pin-box">
            <div className="temp-pin-label"><Icon name="key" size={18} /> PIN sementara</div>
            <div className="temp-pin-value" aria-label={`PIN sementara ${tempPin.pin.split('').join(' ')}`}>{tempPin.pin}</div>
            <Button variant="outline" icon="clipboard" onClick={() => void copyPin()}>Salin PIN</Button>
            <Alert tone="warning">Tampilkan PIN ini hanya kepada karyawan yang bersangkutan. PIN tidak dapat dilihat lagi setelah dialog ditutup. Karyawan wajib menggantinya saat pertama login.</Alert>
            <Button block onClick={() => setTempPin(null)}>Selesai, saya sudah mencatat</Button>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) { setDeleteTarget(null); setDeleteConfirm(''); } }}
        title="Hapus karyawan permanen?"
        subtitle={deleteTarget ? `${deleteTarget.nama} (@${deleteTarget.username})` : undefined}
        size="sm"
      >
        {deleteTarget ? (
          <div className="form-stack">
            {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}
            <Alert tone="error" title="Tindakan ini tidak dapat dibatalkan">
              Menghapus akun akan menghapus permanen seluruh data terkait: <strong>jadwal, absensi, pengajuan, saldo cuti, sesi login, serta foto/surat di Drive</strong>. Jika hanya ingin menutup akses sementara, gunakan <strong>Edit → Akun aktif</strong>.
            </Alert>
            <Field
              label={`Ketik username "${deleteTarget.username}" untuk mengonfirmasi`}
              htmlFor="delete-user-confirm"
              required
            >
              <input
                id="delete-user-confirm"
                className="input"
                value={deleteConfirm}
                onChange={(event) => setDeleteConfirm(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={deleting}
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => { setDeleteTarget(null); setDeleteConfirm(''); }} disabled={deleting}>Batal</Button>
              <Button
                variant="danger"
                icon="trash"
                loading={deleting}
                disabled={deleteConfirm.trim().toLowerCase() !== deleteTarget.username}
                onClick={() => void submitDelete()}
              >
                Hapus permanen
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
