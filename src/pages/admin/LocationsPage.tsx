import { useCallback, useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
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
  cx,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api, errorText } from '../../lib/api';
import type { LocationRow, PrintQrRow } from '../../types';

interface LocationForm {
  id: string;
  nama: string;
  alamat: string;
  lintang: string;
  bujur: string;
  radiusMeter: string;
  aktif: boolean;
}

const EMPTY_FORM: LocationForm = {
  id: '',
  nama: '',
  alamat: '',
  lintang: '',
  bujur: '',
  radiusMeter: '100',
  aktif: true,
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'lokasi';
}

function PrintQrCard({
  qr,
  onRegenerate,
  onDisable,
}: {
  qr: PrintQrRow;
  onRegenerate: (qr: PrintQrRow) => void;
  onDisable: (qr: PrintQrRow) => void;
}) {
  const { showToast } = useToast();
  const [dataUrl, setDataUrl] = useState('');
  const [qrError, setQrError] = useState('');

  useEffect(() => {
    let active = true;
    setDataUrl('');
    setQrError('');
    if (!qr.aktif || !qr.payload) return;
    QRCode.toDataURL(qr.payload, {
      width: 420,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#24312c', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setQrError('Gambar QR gagal dibuat. Coba buat ulang QR.');
      });
    return () => {
      active = false;
    };
  }, [qr.aktif, qr.payload]);

  const printQr = () => {
    if (!dataUrl) {
      showToast('QR belum siap atau sedang nonaktif.', 'error');
      return;
    }
    const printWindow = window.open('', '_blank', 'width=820,height=920');
    if (!printWindow) {
      showToast('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini.', 'error');
      return;
    }
    const title = escapeHtml(qr.nama || qr.lokasiNama);
    const location = escapeHtml(qr.lokasiNama);
    const html = [
      '<!doctype html><html lang="id"><head><meta charset="utf-8" />',
      `<title>QR Cetak · ${title}</title>`,
      '<style>',
      '@page{size:A4;margin:18mm}',
      '*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:#24312c;background:#fff}',
      '.sheet{min-height:260mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16mm;border:1px solid #eee;border-radius:24px}',
      '.tag{font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#9a3158;margin-bottom:10px}',
      'h1{margin:0 0 6px;font-size:28px} .loc{font-size:17px;color:#5c6d64;margin:0 0 18px}',
      '.frame{border:10px solid #cdebd8;border-radius:28px;padding:12px;background:#fff} img{display:block;width:78mm;height:78mm}',
      '.instruction{margin:18px auto 0;max-width:125mm;font-size:16px;line-height:1.5}',
      '.steps{display:flex;justify-content:center;gap:20px;margin-top:12px;font-size:13px;color:#5c6d64}',
      '.foot{margin-top:18px;font-size:11px;color:#7b8981}',
      '@media print{.sheet{border:none;border-radius:0;min-height:auto;height:255mm}}',
      '</style></head><body><div class="sheet">',
      '<div class="tag">Absen Studio · QR Cetak</div>',
      `<h1>${title}</h1><p class="loc">${location}</p>`,
      `<div class="frame"><img src="${dataUrl}" alt="QR cetak ${title}" /></div>`,
      '<p class="instruction">Pindai QR ini dari beranda <strong>Absen Studio</strong>, lalu ambil selfie langsung dari kamera.</p>',
      `<div class="steps"><span>1. Pindai QR</span><span>2. Izinkan lokasi</span><span>3. Ambil selfie</span></div>`,
      `<div class="foot">QR tetap berlaku sampai dibuat ulang oleh Admin · versi ${qr.versi} · ${escapeHtml(new Date().toLocaleDateString('id-ID'))}</div>`,
      '</div></body></html>',
    ].join('');
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    window.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 450);
  };

  const downloadPng = () => {
    if (!dataUrl) return;
    const anchor = document.createElement('a');
    anchor.href = dataUrl;
    anchor.download = `qr-cetak-${slug(qr.lokasiNama)}-v${qr.versi}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <article className={cx('print-qr-card card', !qr.aktif && 'is-inactive')}>
      <div className="print-qr-preview">
        {qr.aktif && qr.lokasiAktif ? (
          dataUrl ? <img src={dataUrl} alt={`QR cetak ${qr.nama}`} /> : qrError ? <span className="print-qr-placeholder error"><Icon name="alert" size={26} /><small>{qrError}</small></span> : <span className="print-qr-placeholder"><span className="spinner" /></span>
        ) : (
          <span className="print-qr-placeholder"><Icon name="qr" size={40} /><small>{qr.aktif ? 'Lokasi nonaktif' : 'QR nonaktif'}</small></span>
        )}
      </div>
      <div className="print-qr-info">
        <div className="print-qr-title">
          <div>
            <span className="eyebrow">QR cetak · versi {qr.versi}</span>
            <h3>{qr.nama}</h3>
            <p><Icon name="mapPin" size={14} /> {qr.lokasiNama}</p>
          </div>
          <Badge tone={qr.aktif && qr.lokasiAktif ? 'green' : 'neutral'}>{qr.aktif && qr.lokasiAktif ? 'Aktif' : qr.aktif ? 'Lokasi nonaktif' : 'Nonaktif'}</Badge>
        </div>
        <p className="print-qr-note">QR ini tetap. Buat ulang untuk membatalkan versi lama bila QR bocor atau area berubah.</p>
        <div className="print-qr-actions">
          {qr.aktif && qr.lokasiAktif && dataUrl ? (
            <>
              <Button size="sm" icon="printer" onClick={printQr}>Cetak QR</Button>
              <Button size="sm" variant="outline" icon="download" onClick={downloadPng}>Unduh PNG</Button>
            </>
          ) : null}
          {qr.lokasiAktif ? (
            <Button size="sm" variant="outline" icon="refresh" onClick={() => onRegenerate(qr)}>{qr.aktif ? 'Buat ulang' : 'Aktifkan ulang'}</Button>
          ) : null}
          {qr.aktif ? (
            <Button size="sm" variant="ghost" icon="xCircle" onClick={() => onDisable(qr)}>Nonaktifkan</Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function LocationsPage() {
  const { showToast } = useToast();
  const { settings } = useAuth();
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [qrRows, setQrRows] = useState<PrintQrRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<LocationForm>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [creatingFor, setCreatingFor] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ qr: PrintQrRow; action: 'regenerate' | 'disable' } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api<{ lokasi: LocationRow[] }>('locations.list'),
      api<{ qr: PrintQrRow[] }>('qr.print.list'),
    ])
      .then(([locationResponse, qrResponse]) => {
        if (!active) return;
        setLocations(locationResponse.lokasi);
        setQrRows(qrResponse.qr);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Lokasi dan QR belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (location: LocationRow) => {
    setForm({
      id: location.id,
      nama: location.nama,
      alamat: location.alamat,
      lintang: String(location.lintang),
      bujur: String(location.bujur),
      radiusMeter: String(location.radiusMeter),
      aktif: location.aktif,
    });
    setFieldErrors({});
    setFormError('');
    setModalOpen(true);
  };

  const locateMe = () => {
    setLocating(true);
    if (!('geolocation' in navigator)) {
      setFormError('Browser ini tidak mendukung layanan lokasi.');
      setLocating(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((current) => ({
          ...current,
          lintang: position.coords.latitude.toFixed(6),
          bujur: position.coords.longitude.toFixed(6),
        }));
        showToast('Koordinat lokasi saat ini sudah diisi. Periksa kembali sebelum menyimpan.');
        setLocating(false);
      },
      (geoError) => {
        setFormError(
          geoError.code === 1
            ? 'Izin lokasi ditolak. Isi koordinat secara manual atau izinkan lokasi bagi Admin.'
            : 'Lokasi tidak dapat diambil. Pastikan GPS aktif lalu coba lagi atau isi manual.',
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const submitLocation = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    setFieldErrors({});
    const lintang = Number(form.lintang);
    const bujur = Number(form.bujur);
    const radius = Number(form.radiusMeter);
    const errors: Record<string, string> = {};
    if (form.nama.trim().length < 2) errors.nama = 'Nama lokasi minimal 2 karakter.';
    if (form.lintang.trim() === '' || !Number.isFinite(lintang) || lintang < -90 || lintang > 90) errors.lintang = 'Lintang harus angka antara -90 dan 90.';
    if (form.bujur.trim() === '' || !Number.isFinite(bujur) || bujur < -180 || bujur > 180) errors.bujur = 'Bujur harus angka antara -180 dan 180.';
    if (!Number.isInteger(radius) || radius < 20 || radius > 2000) errors.radiusMeter = 'Radius harus bilangan bulat 20–2000 meter.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ pesan: string }>('locations.save', {
        id: form.id || undefined,
        nama: form.nama.trim(),
        alamat: form.alamat.trim(),
        lintang,
        bujur,
        radiusMeter: radius,
        aktif: form.aktif,
      });
      showToast(response.pesan);
      setModalOpen(false);
      reload();
    } catch (caught) {
      setFormError(errorText(caught, 'Lokasi belum dapat disimpan.'));
    } finally {
      setSaving(false);
    }
  };

  const createQr = async (location: LocationRow) => {
    setCreatingFor(location.id);
    try {
      const response = await api<{ pesan: string }>('qr.print.create', { lokasiId: location.id, nama: location.nama });
      showToast(response.pesan);
      reload();
    } catch (caught) {
      showToast(errorText(caught, 'QR cetak belum dapat dibuat.'), 'error');
    } finally {
      setCreatingFor('');
    }
  };

  const submitConfirm = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    setConfirmError('');
    try {
      const action = confirmAction.action === 'regenerate' ? 'qr.print.regenerate' : 'qr.print.disable';
      const response = await api<{ pesan: string }>(action, { id: confirmAction.qr.id });
      showToast(response.pesan);
      setConfirmAction(null);
      reload();
    } catch (caught) {
      setConfirmError(errorText(caught, 'Tindakan belum dapat dilakukan.'));
    } finally {
      setConfirmBusy(false);
    }
  };

  const activeQrByLocation = new Set(qrRows.filter((qr) => qr.aktif).map((qr) => qr.lokasiId));

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik · Lokasi & QR"
        title="Lokasi & QR absensi"
        subtitle="Atur titik lokasi klinik, radius GPS, QR layar berotasi, dan QR cetak tetap."
        actions={<Button icon="plus" onClick={openCreate}>Tambah lokasi</Button>}
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={reload}>Coba lagi</button>
        </Alert>
      ) : null}

      <div className="qr-info-grid">
        <div className="card qr-info-card">
          <span className="qr-info-icon pink"><Icon name="qr" size={23} /></span>
          <div><strong>QR layar</strong><p>Tampilkan di layar perangkat klinik. Berubah otomatis setiap {settings?.qrRotasiDetik || 30} detik dan tidak dapat dipakai ulang setelah kedaluwarsa.</p></div>
        </div>
        <div className="card qr-info-card">
          <span className="qr-info-icon green"><Icon name="printer" size={23} /></span>
          <div><strong>QR cetak</strong><p>Tetap dan dapat ditempel di area klinik. Buat ulang kapan saja untuk membatalkan versi lama.</p></div>
        </div>
      </div>

      <section>
        <div className="section-heading">
          <h2>Lokasi klinik</h2>
          <span>Server memeriksa jarak Anda ke titik lokasi ini.</span>
        </div>
        {loading && locations.length === 0 ? (
          <div className="card"><Spinner label="Memuat lokasi…" /></div>
        ) : locations.length === 0 ? (
          <div className="card">
            <EmptyState icon="mapPin" title="Belum ada lokasi" text="Tambahkan lokasi klinik beserta koordinat dan radius GPS agar absensi QR dapat digunakan." action={<Button icon="plus" onClick={openCreate}>Tambah lokasi</Button>} />
          </div>
        ) : (
          <div className="location-grid">
            {locations.map((location) => {
              const hasActiveQr = activeQrByLocation.has(location.id);
              return (
                <article key={location.id} className={cx('location-card card', !location.aktif && 'is-inactive')}>
                  <div className="location-card-top">
                    <span className="location-card-icon"><Icon name="mapPin" size={24} /></span>
                    <Badge tone={location.aktif ? 'green' : 'neutral'}>{location.aktif ? 'Aktif' : 'Nonaktif'}</Badge>
                  </div>
                  <div>
                    <h3>{location.nama}</h3>
                    <p className="location-address">{location.alamat || 'Alamat belum diisi'}</p>
                  </div>
                  <div className="location-coords">
                    <span><Icon name="mapPin" size={15} /> {location.lintang.toFixed(6)}, {location.bujur.toFixed(6)}</span>
                    <span><Icon name="filter" size={15} /> Radius <strong>{location.radiusMeter} m</strong></span>
                  </div>
                  <div className="location-card-foot">
                    <Button variant="outline" size="sm" icon="edit" onClick={() => openEdit(location)}>Edit lokasi</Button>
                    {location.aktif ? (
                      <>
                        <Link to={`/qr-layar/${location.id}`} className="btn btn-pink btn-sm"><Icon name="qr" size={16} /><span>Tampilkan QR layar</span></Link>
                        {!hasActiveQr ? (
                          <Button variant="outline" size="sm" icon="printer" loading={creatingFor === location.id} onClick={() => void createQr(location)}>Buat QR cetak</Button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                  {location.aktif ? (
                    <div className="location-qr-links">
                      {hasActiveQr ? (
                        <span><Icon name="checkCircle" size={14} /> QR cetak aktif</span>
                      ) : (
                        <span><Icon name="info" size={14} /> Belum ada QR cetak</span>
                      )}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="section-heading">
          <h2>QR cetak</h2>
          <span>Cetak atau unduh, lalu tempel di area masuk klinik.</span>
        </div>
        {qrRows.length === 0 ? (
          <div className="card">
            <EmptyState icon="printer" title="Belum ada QR cetak" text="Buat QR cetak dari kartu lokasi aktif di atas, lalu cetak atau unduh gambarnya." />
          </div>
        ) : (
          <div className="print-qr-list">
            {qrRows.map((qr) => (
              <PrintQrCard
                key={qr.id}
                qr={qr}
                onRegenerate={(item) => { setConfirmAction({ qr: item, action: 'regenerate' }); setConfirmError(''); }}
                onDisable={(item) => { setConfirmAction({ qr: item, action: 'disable' }); setConfirmError(''); }}
              />
            ))}
          </div>
        )}
      </section>

      <Alert tone="warning" title="Jaga kerahasiaan QR">
        Jangan membagikan foto QR ke luar tim. QR cetak yang bocor dapat dibuat ulang agar versi lama langsung tidak berlaku. GPS, jadwal, dan selfie tetap diperiksa server setiap kali absen.
      </Alert>

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={form.id ? 'Edit lokasi' : 'Tambah lokasi'}
        subtitle="Titik koordinat dan radius dipakai server untuk memverifikasi jarak absensi."
        size="md"
      >
        <form className="form-stack" onSubmit={submitLocation} noValidate>
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <div className="form-grid">
            <Field label="Nama lokasi" htmlFor="loc-name" required error={fieldErrors.nama}>
              <input id="loc-name" className="input" value={form.nama} onChange={(event) => setForm({ ...form, nama: event.target.value })} placeholder="Contoh: Klinik Utama — Resepsionis" maxLength={80} disabled={saving} autoFocus />
            </Field>
            <Field label="Radius GPS (meter)" htmlFor="loc-radius" required error={fieldErrors.radiusMeter} hint="20–2000 meter. Default 100 meter.">
              <input id="loc-radius" className="input" type="number" min={20} max={2000} step={1} value={form.radiusMeter} onChange={(event) => setForm({ ...form, radiusMeter: event.target.value })} disabled={saving} />
            </Field>
          </div>
          <Field label="Alamat (opsional)" htmlFor="loc-address">
            <input id="loc-address" className="input" value={form.alamat} onChange={(event) => setForm({ ...form, alamat: event.target.value })} placeholder="Contoh: Jl. Melati No. 10, Jayapura" maxLength={250} disabled={saving} />
          </Field>
          <div className="coord-head">
            <span className="field-label">Koordinat</span>
            <Button type="button" variant="soft" size="sm" icon="mapPin" loading={locating} onClick={locateMe}>Ambil lokasi saat ini</Button>
          </div>
          <div className="form-grid">
            <Field label="Lintang (latitude)" htmlFor="loc-lat" required error={fieldErrors.lintang} hint="Antara -90 dan 90.">
              <input id="loc-lat" className="input" inputMode="decimal" value={form.lintang} onChange={(event) => setForm({ ...form, lintang: event.target.value })} placeholder="-2.533712" disabled={saving} />
            </Field>
            <Field label="Bujur (longitude)" htmlFor="loc-lng" required error={fieldErrors.bujur} hint="Antara -180 dan 180.">
              <input id="loc-lng" className="input" inputMode="decimal" value={form.bujur} onChange={(event) => setForm({ ...form, bujur: event.target.value })} placeholder="140.718124" disabled={saving} />
            </Field>
          </div>
          <Alert tone="info">Gunakan titik pintu masuk atau area resepsionis. Radius 100 meter berarti karyawan harus berada dalam jarak itu saat memindai QR.</Alert>
          <label className="checkbox-inline">
            <input type="checkbox" checked={form.aktif} onChange={(event) => setForm({ ...form, aktif: event.target.checked })} disabled={saving} />
            <span>Lokasi aktif. Menonaktifkan lokasi juga menonaktifkan QR cetak terkait.</span>
          </label>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>Batal</Button>
            <Button type="submit" icon="save" loading={saving}>Simpan lokasi</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirmAction)}
        onClose={() => { if (!confirmBusy) setConfirmAction(null); }}
        title={confirmAction?.action === 'regenerate' ? 'Buat ulang QR cetak?' : 'Nonaktifkan QR cetak?'}
        subtitle={confirmAction?.qr.nama}
        size="sm"
      >
        <div className="form-stack">
          {confirmError ? <Alert tone="error">{confirmError}</Alert> : null}
          <Alert tone={confirmAction?.action === 'regenerate' ? 'warning' : 'info'}>
            {confirmAction?.action === 'regenerate'
              ? 'Versi QR lama akan langsung tidak berlaku. Cetak dan tempel versi baru; semua QR cetak sebelumnya harus diganti.'
              : 'QR ini tidak dapat dipakai untuk absensi sampai diaktifkan ulang atau dibuat ulang.'}
          </Alert>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setConfirmAction(null)} disabled={confirmBusy}>Batal</Button>
            <Button variant={confirmAction?.action === 'regenerate' ? 'primary' : 'danger'} icon={confirmAction?.action === 'regenerate' ? 'refresh' : 'xCircle'} loading={confirmBusy} onClick={() => void submitConfirm()}>
              {confirmAction?.action === 'regenerate' ? 'Ya, buat ulang' : 'Ya, nonaktifkan'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
