import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, PageHeader, Spinner } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { ApiError, api, errorText } from '../../lib/api';
import type { AppSettings, AttendanceMethod, SettingsAdminResponse, Timezone } from '../../types';

type NumericKey = Exclude<keyof AppSettings, 'namaKlinik' | 'urlPublik' | 'zonaWaktu'>;

const FIELD_GROUPS: {
  id: string;
  title: string;
  description: string;
  icon: 'clock' | 'qr' | 'shield' | 'calendar' | 'file';
  fields: { key: NumericKey; label: string; help: string; unit: string }[];
}[] = [
  {
    id: 'absensi',
    title: 'QR & jendela absensi',
    description: 'Aturan waktu di sekitar shift kerja. Semua perhitungan dilakukan server.',
    icon: 'qr',
    fields: [
      { key: 'qrRotasiDetik', label: 'Rotasi QR layar', help: 'QR layar berganti setiap interval ini. Token lama langsung tidak berlaku.', unit: 'detik' },
      { key: 'jendelaMasukSebelumMenit', label: 'Absen masuk dibuka sebelum shift', help: 'Berapa menit sebelum jam masuk tombol absen mulai tersedia.', unit: 'menit' },
      { key: 'jendelaPulangSetelahMenit', label: 'Batas absen pulang setelah shift', help: 'Setelah lewat batas ini, karyawan perlu mengajukan koreksi lupa absen.', unit: 'menit' },
    ],
  },
  {
    id: 'keamanan',
    title: 'Sesi & keamanan login',
    description: 'Melindungi akun karyawan tanpa merepotkan penggunaan sehari-hari.',
    icon: 'shield',
    fields: [
      { key: 'sesiJam', label: 'Masa berlaku sesi', help: 'Setelah masa ini, pengguna perlu masuk kembali.', unit: 'jam' },
      { key: 'maksGagalLogin', label: 'Maksimum PIN salah', help: 'Setelah batas ini, akun dikunci sementara.', unit: 'kali' },
      { key: 'kunciMenit', label: 'Lama kunci akun', help: 'Durasi akun terkunci sebelum bisa mencoba lagi.', unit: 'menit' },
    ],
  },
  {
    id: 'cuti',
    title: 'Cuti & pengingat',
    description: 'Atur pengingat email. Kuota cuti bulanan dikelola per karyawan.',
    icon: 'calendar',
    fields: [
      { key: 'pengingatMasukMenit', label: 'Pengingat masuk dikirim sebelum shift', help: 'Pengingat dikirim ke email karyawan yang belum absen masuk.', unit: 'menit' },
      { key: 'pengingatPulangMenit', label: 'Pengingat pulang sebelum shift berakhir', help: 'Dikirim hanya jika karyawan sudah absen masuk dan belum pulang.', unit: 'menit' },
    ],
  },
  {
    id: 'retensi',
    title: 'Retensi file Drive',
    description: 'Data absensi tetap disimpan, hanya file foto dan surat yang dibersihkan.',
    icon: 'file',
    fields: [
      { key: 'retensiBulan', label: 'Hapus file lebih tua dari', help: 'Trigger harian menghapus foto dan surat yang lebih tua dari batas ini. Baris absensi tetap utuh.', unit: 'bulan' },
    ],
  },
];

export function SettingsPage() {
  const { refresh } = useAuth();
  const { showToast } = useToast();
  const [meta, setMeta] = useState<SettingsAdminResponse | null>(null);
  const [namaKlinik, setNamaKlinik] = useState('');
  const [urlPublik, setUrlPublik] = useState('');
  const [zonaWaktu, setZonaWaktu] = useState<Timezone>('Asia/Jakarta');
  const [metodeAbsensi, setMetodeAbsensi] = useState<AttendanceMethod>('qr');
  const [numeric, setNumeric] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const applySettings = (settings: AppSettings, responseMeta?: SettingsAdminResponse) => {
    setNamaKlinik(settings.namaKlinik);
    setUrlPublik(settings.urlPublik);
    setZonaWaktu(settings.zonaWaktu);
    setMetodeAbsensi(settings.metodeAbsensi === 'selfie' ? 'selfie' : 'qr');
    const strings: Record<string, string> = {};
    for (const group of FIELD_GROUPS) {
      for (const field of group.fields) strings[field.key] = String(settings[field.key]);
    }
    setNumeric(strings);
    if (responseMeta) setMeta(responseMeta);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<SettingsAdminResponse>('settings.get')
      .then((response) => {
        if (!active) return;
        setMeta(response);
        applySettings(response.pengaturan, response);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Pengaturan belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const reloadFromServer = useCallback(() => setReloadKey((value) => value + 1), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!meta) return;
    setError('');
    setFieldErrors({});
    const errors: Record<string, string> = {};
    if (namaKlinik.trim().length < 2) errors.namaKlinik = 'Nama klinik minimal 2 karakter.';
    const url = urlPublik.trim().replace(/\/+$/, '');
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) errors.urlPublik = 'URL publik harus diawali https:// dan tanpa spasi.';
    const payload: Record<string, unknown> = {
      namaKlinik: namaKlinik.trim(),
      urlPublik: url,
      zonaWaktu,
      metodeAbsensi,
    };
    for (const group of FIELD_GROUPS) {
      for (const field of group.fields) {
        const raw = numeric[field.key] ?? '';
        const value = Number(raw);
        const limit = meta.batas[field.key];
        if (raw.trim() === '' || !Number.isInteger(value) || (limit && (value < limit.min || value > limit.max))) {
          errors[field.key] = limit ? `${field.label} harus bilangan bulat ${limit.min}–${limit.max}.` : `${field.label} tidak valid.`;
        } else {
          payload[field.key] = value;
        }
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError('Periksa kembali nilai yang ditandai sebelum menyimpan.');
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ pengaturan: AppSettings; pesan: string }>('settings.update', payload);
      applySettings(response.pengaturan, meta);
      showToast(response.pesan);
      await refresh();
    } catch (caught) {
      setError(errorText(caught, 'Pengaturan belum dapat disimpan.'));
      if (caught instanceof ApiError) setFieldErrors(caught.fields || {});
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik"
        title="Pengaturan aplikasi"
        subtitle="Atur identitas klinik, zona waktu, aturan absensi, keamanan, cuti, pengingat, dan retensi file."
        actions={<Button variant="outline" icon="refresh" loading={loading} onClick={reloadFromServer}>Muat ulang</Button>}
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

      {loading && !meta ? (
        <div className="card"><Spinner label="Memuat pengaturan…" /></div>
      ) : meta ? (
        <form className="settings-form" onSubmit={submit} noValidate>
          <section className="card settings-card">
            <div className="settings-card-head">
              <span className="settings-card-icon pink"><Icon name="sparkles" size={22} /></span>
              <div>
                <span className="eyebrow">Identitas & waktu</span>
                <h2>Informasi klinik</h2>
                <p>Nama klinik tampil pada email dan laporan. Zona waktu dipakai untuk seluruh perhitungan absensi, jadwal, dan tanggal.</p>
              </div>
            </div>
            <div className="form-grid">
              <Field label="Nama klinik" htmlFor="setting-name" required error={fieldErrors.namaKlinik}>
                <input id="setting-name" className="input" value={namaKlinik} onChange={(event) => setNamaKlinik(event.target.value)} maxLength={80} disabled={saving} />
              </Field>
              <Field label="Zona waktu" htmlFor="setting-timezone" required hint="Perubahan zona waktu memengaruhi tanggal absensi dan jadwal ke depan.">
                <select id="setting-timezone" className="input select" value={zonaWaktu} onChange={(event) => setZonaWaktu(event.target.value as Timezone)} disabled={saving}>
                  {meta.opsiZonaWaktu.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </Field>
            </div>
            <Field label="URL publik aplikasi" htmlFor="setting-url" error={fieldErrors.urlPublik} hint="Opsional. Contoh: https://contoh-klinik.pages.dev. Dipakai untuk tombol buka aplikasi pada email.">
              <input id="setting-url" className="input" value={urlPublik} onChange={(event) => setUrlPublik(event.target.value)} placeholder="https://…" maxLength={220} disabled={saving} inputMode="url" autoCapitalize="none" spellCheck={false} />
            </Field>
          </section>

          <section className="card settings-card">
            <div className="settings-card-head">
              <span className="settings-card-icon green"><Icon name="camera" size={22} /></span>
              <div>
                <span className="eyebrow">Verifikasi kehadiran</span>
                <h2>Metode absensi</h2>
                <p>Pilih satu metode yang dipakai seluruh karyawan. Hanya Admin yang dapat mengubah pengaturan ini.</p>
              </div>
            </div>
            <Field
              label="Metode absensi karyawan"
              htmlFor="setting-metode-absensi"
              hint="QR layar/cetak tidak diperlukan pada mode Selfie. Kamera selfie tidak diperlukan pada mode QR. GPS dan radius lokasi tetap diverifikasi server pada kedua mode."
            >
              <select
                id="setting-metode-absensi"
                className="input select"
                value={metodeAbsensi}
                onChange={(event) => setMetodeAbsensi(event.target.value === 'selfie' ? 'selfie' : 'qr')}
                disabled={saving}
              >
                <option value="qr">QR saja — pindai QR layar atau QR cetak, tanpa selfie</option>
                <option value="selfie">Selfie saja — ambil selfie langsung, tanpa pindai QR</option>
              </select>
            </Field>
            <Alert tone="warning">
              Mengubah metode berlaku untuk absensi berikutnya. Karyawan yang sedang berada di tengah alur absensi perlu mengulang dari awal. Data absensi lama tidak diubah.
            </Alert>
          </section>

          {FIELD_GROUPS.map((group) => (
            <section key={group.id} className="card settings-card">
              <div className="settings-card-head">
                <span className={`settings-card-icon ${group.id === 'keamanan' ? 'green' : group.id === 'absensi' ? 'pink' : group.id === 'retensi' ? 'yellow' : 'green'}`}><Icon name={group.icon} size={22} /></span>
                <div>
                  <span className="eyebrow">Aturan {group.id}</span>
                  <h2>{group.title}</h2>
                  <p>{group.description}</p>
                </div>
              </div>
              <div className="settings-fields-grid">
                {group.fields.map((field) => {
                  const limit = meta.batas[field.key];
                  return (
                    <Field key={field.key} label={`${field.label} (${field.unit})`} htmlFor={`setting-${field.key}`} error={fieldErrors[field.key]} hint={`${field.help}${limit ? ` Rentang ${limit.min}–${limit.max}.` : ''}`}>
                      <input
                        id={`setting-${field.key}`}
                        className="input"
                        type="number"
                        min={limit?.min}
                        max={limit?.max}
                        step={1}
                        value={numeric[field.key] ?? ''}
                        onChange={(event) => setNumeric({ ...numeric, [field.key]: event.target.value })}
                        disabled={saving}
                      />
                    </Field>
                  );
                })}
              </div>
            </section>
          ))}

          <div className="settings-save-bar card">
            <div className="settings-save-note">
              <Icon name="shield" size={20} />
              <div><strong>Perubahan berlaku segera</strong><span>QR layar yang sedang tampil mungkin perlu dimuat ulang setelah rotasi diubah. Jadwal lama tetap memakai snapshot jam semula.</span></div>
            </div>
            <Button type="submit" size="lg" icon="save" loading={saving}>{saving ? 'Menyimpan pengaturan…' : 'Simpan semua pengaturan'}</Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
