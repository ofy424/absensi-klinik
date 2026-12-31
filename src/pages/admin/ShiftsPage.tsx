import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { Alert, Badge, Button, Field, Modal, PageHeader, Spinner, cx } from '../../components/ui';
import { ApiError, api, errorText } from '../../lib/api';
import type { ShiftRow } from '../../types';

interface ShiftForm {
  id: string;
  nama: string;
  jamMasuk: string;
  jamPulang: string;
  toleransiTerlambat: string;
  aktif: boolean;
}

const EMPTY_FORM: ShiftForm = { id: '', nama: '', jamMasuk: '07:00', jamPulang: '14:00', toleransiTerlambat: '10', aktif: true };

export function ShiftsPage() {
  const { showToast } = useToast();
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ShiftForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ShiftRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<{ shift: ShiftRow[] }>('shifts.list')
      .then((response) => {
        if (active) setShifts(response.shift);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Shift belum dapat dimuat.'));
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
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (shift: ShiftRow) => {
    setForm({
      id: shift.id,
      nama: shift.nama,
      jamMasuk: shift.jamMasuk,
      jamPulang: shift.jamPulang,
      toleransiTerlambat: String(shift.toleransiTerlambat),
      aktif: shift.aktif,
    });
    setFieldErrors({});
    setFormError('');
    setModalOpen(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});
    if (form.nama.trim().length < 2) {
      setFieldErrors({ nama: 'Nama shift minimal 2 karakter.' });
      return;
    }
    if (form.jamMasuk === form.jamPulang) {
      setFieldErrors({ jamPulang: 'Jam pulang harus berbeda dari jam masuk.' });
      return;
    }
    const tolerance = Number(form.toleransiTerlambat);
    if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 120) {
      setFieldErrors({ toleransiTerlambat: 'Toleransi harus bilangan bulat 0–120 menit.' });
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ pesan: string; shift: ShiftRow }>('shifts.save', {
        id: form.id || undefined,
        nama: form.nama.trim(),
        jamMasuk: form.jamMasuk,
        jamPulang: form.jamPulang,
        toleransiTerlambat: tolerance,
        aktif: form.aktif,
      });
      showToast(response.pesan);
      setModalOpen(false);
      reload();
    } catch (caught) {
      setFormError(errorText(caught, 'Shift belum dapat disimpan.'));
      if (caught instanceof ApiError) setFieldErrors(caught.fields || {});
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const response = await api<{ pesan: string }>('shifts.delete', { id: deleteTarget.id });
      showToast(response.pesan);
      setDeleteTarget(null);
      reload();
    } catch (caught) {
      setDeleteError(errorText(caught, 'Shift belum dapat dihapus.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik · Aturan waktu"
        title="Shift kerja"
        subtitle="Tambah, edit, atau hapus shift kerja. Admin dapat mengatur nama shift, jam kerja, dan toleransi terlambat."
        actions={<Button icon="plus" onClick={openCreate}>Tambah shift</Button>}
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={reload}>Coba lagi</button>
        </Alert>
      ) : null}

      <Alert tone="info" title="Snapshot jadwal">
        Jam shift disimpan sebagai salinan pada setiap jadwal. Jadi mengubah jam shift di sini tidak mengubah rekap atau jadwal lama. Untuk jadwal mendatang yang sudah ada, perbarui dari menu Atur jadwal.
      </Alert>

      {loading && shifts.length === 0 ? (
        <div className="card"><Spinner label="Memuat shift…" /></div>
      ) : shifts.length === 0 ? (
        <div className="card"><Alert tone="info">Belum ada shift. Tambahkan shift pertama untuk mulai menyusun jadwal.</Alert></div>
      ) : (
        <div className="shift-grid">
          {shifts.map((shift) => (
            <article key={shift.id} className={cx('shift-card card', !shift.aktif && 'is-inactive')}>
              <div className="shift-card-top">
                <span className="shift-card-icon"><Icon name="clock" size={23} /></span>
                <Badge tone={shift.aktif ? 'green' : 'neutral'}>{shift.aktif ? 'Aktif' : 'Nonaktif'}</Badge>
              </div>
              <div>
                <span className="eyebrow">Shift</span>
                <h2>{shift.nama}</h2>
              </div>
              <div className="shift-card-time">
                <span>{shift.jamMasuk}</span>
                <span className="shift-card-line"><Icon name="arrowRight" size={17} /></span>
                <span>{shift.jamPulang}</span>
              </div>
              <div className="shift-card-meta">
                <span><Icon name="info" size={15} /> Toleransi terlambat {shift.toleransiTerlambat} menit</span>
                <span><Icon name="refresh" size={15} /> {shift.jamPulang <= shift.jamMasuk ? 'Melewati tengah malam' : 'Selesai di hari yang sama'}</span>
              </div>
              <div className="shift-card-foot">
                <Button variant="outline" size="sm" icon="edit" onClick={() => openEdit(shift)}>Edit shift</Button>
                <Button variant="ghost" size="sm" icon="trash" onClick={() => { setDeleteTarget(shift); setDeleteError(''); }}>Hapus</Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={form.id ? 'Edit shift' : 'Tambah shift'}
        subtitle="Perubahan jam hanya memengaruhi jadwal yang dibuat setelahnya."
        size="md"
      >
        <form className="form-stack" onSubmit={submit} noValidate>
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <Field label="Nama shift" htmlFor="shift-name" required error={fieldErrors.nama}>
            <input id="shift-name" className="input" value={form.nama} onChange={(event) => setForm({ ...form, nama: event.target.value })} placeholder="Contoh: Pagi" maxLength={40} disabled={saving} autoFocus />
          </Field>
          <div className="form-grid">
            <Field label="Jam masuk" htmlFor="shift-start" required error={fieldErrors.jamMasuk}>
              <input id="shift-start" className="input" type="time" value={form.jamMasuk} onChange={(event) => setForm({ ...form, jamMasuk: event.target.value })} disabled={saving} />
            </Field>
            <Field label="Jam pulang" htmlFor="shift-end" required error={fieldErrors.jamPulang} hint="Jika jam pulang lebih awal dari jam masuk, shift dianggap melewati tengah malam.">
              <input id="shift-end" className="input" type="time" value={form.jamPulang} onChange={(event) => setForm({ ...form, jamPulang: event.target.value })} disabled={saving} />
            </Field>
          </div>
          <Field label="Toleransi terlambat (menit)" htmlFor="shift-tolerance" required error={fieldErrors.toleransiTerlambat} hint="Masuk sampai batas toleransi belum dihitung terlambat. Setelah lewat, menit terlambat dihitung dari jam masuk.">
            <input id="shift-tolerance" className="input" type="number" min={0} max={120} step={1} value={form.toleransiTerlambat} onChange={(event) => setForm({ ...form, toleransiTerlambat: event.target.value })} disabled={saving} />
          </Field>
          <label className="checkbox-inline">
            <input type="checkbox" checked={form.aktif} onChange={(event) => setForm({ ...form, aktif: event.target.checked })} disabled={saving} />
            <span>Shift aktif dan dapat dipilih untuk jadwal baru</span>
          </label>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>Batal</Button>
            <Button type="submit" icon="save" loading={saving}>{form.id ? 'Simpan perubahan' : 'Tambah shift'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title={`Hapus shift ${deleteTarget?.nama || ''}?`}
        subtitle={deleteTarget ? `${deleteTarget.jamMasuk}–${deleteTarget.jamPulang} · toleransi ${deleteTarget.toleransiTerlambat} menit` : undefined}
        size="sm"
      >
        {deleteTarget ? (
          <div className="form-stack">
            {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}
            <Alert tone="warning">
              Shift ini akan dihapus dari pilihan pembuatan jadwal baru. Jadwal yang sudah ada <strong>tetap tersimpan</strong> dengan snapshot nama dan jam shift saat dibuat, termasuk absensi dan rekap lama. Tindakan ini tidak dapat dibatalkan.
            </Alert>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>Batal</Button>
              <Button variant="danger" icon="trash" loading={deleting} onClick={() => void confirmDelete()}>Ya, hapus shift</Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
