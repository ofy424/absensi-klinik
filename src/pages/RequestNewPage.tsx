import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Alert, Button, Field, PageHeader, Spinner, cx } from '../components/ui';
import { api, errorText } from '../lib/api';
import {
  formatDateShort,
  formatTime,
} from '../lib/format';
import { readLetterFile } from '../lib/image';
import type { RequestOptions } from '../types';

type RequestKind = 'cuti' | 'izin' | 'sakit' | 'tukar' | 'koreksi';

const TYPES: {
  key: RequestKind;
  label: string;
  short: string;
  icon: IconName;
  description: string;
}[] = [
  { key: 'cuti', label: 'Cuti', short: 'Cuti', icon: 'calendar', description: 'Ajukan cuti sesuai batas bulanan karyawan.' },
  { key: 'izin', label: 'Izin', short: 'Izin', icon: 'file', description: 'Keperluan di luar cuti, wajib surat.' },
  { key: 'sakit', label: 'Sakit', short: 'Sakit', icon: 'file', description: 'Tidak dapat bekerja karena sakit.' },
  { key: 'tukar', label: 'Tukar shift', short: 'Tukar', icon: 'refresh', description: 'Bertukar jadwal dengan rekan.' },
  { key: 'koreksi', label: 'Koreksi lupa absen', short: 'Koreksi', icon: 'clock', description: 'Lengkapi jam masuk atau pulang yang terlewat.' },
];

function parseKind(value: string | null): RequestKind {
  return value === 'izin' || value === 'sakit' || value === 'tukar' || value === 'koreksi' ? value : 'cuti';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function RequestNewPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [kind, setKind] = useState<RequestKind>(() => parseKind(searchParams.get('jenis')));
  const [options, setOptions] = useState<RequestOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [alasan, setAlasan] = useState('');
  const [tanggalMulai, setTanggalMulai] = useState('');
  const [tanggalSelesai, setTanggalSelesai] = useState('');
  const [letter, setLetter] = useState<{ base64: string; mime: string; nama: string; ukuran: number } | null>(null);
  const [letterError, setLetterError] = useState('');
  const [jadwalSayaId, setJadwalSayaId] = useState('');
  const [rekanId, setRekanId] = useState('');
  const [jadwalRekanId, setJadwalRekanId] = useState('');
  const [penggantiId, setPenggantiId] = useState('');
  const [jadwalKoreksiId, setJadwalKoreksiId] = useState('');
  const [jamMasuk, setJamMasuk] = useState('');
  const [jamPulang, setJamPulang] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setKind(parseKind(searchParams.get('jenis')));
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setOptionsLoading(true);
    setOptionsError('');
    api<RequestOptions>('requests.options')
      .then((response) => {
        if (!active) return;
        setOptions(response);
        setTanggalMulai((current) => current || response.hariIni);
        setTanggalSelesai((current) => current || response.hariIni);
      })
      .catch((caught) => {
        if (active) setOptionsError(errorText(caught, 'Pilihan pengajuan belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const rekanSchedules = useMemo(
    () => (options?.jadwalRekan || []).filter((row) => row.userId === rekanId),
    [options, rekanId],
  );
  const selectedKoreksi = useMemo(
    () => options?.jadwalKoreksi.find((row) => row.id === jadwalKoreksiId) || null,
    [options, jadwalKoreksiId],
  );
  const selectedSaya = useMemo(
    () => options?.jadwalSaya.find((row) => row.id === jadwalSayaId) || null,
    [options, jadwalSayaId],
  );
  const selectedRekan = useMemo(
    () => rekanSchedules.find((row) => row.id === jadwalRekanId) || null,
    [rekanSchedules, jadwalRekanId],
  );

  useEffect(() => {
    if (kind === 'koreksi' && options && options.jadwalKoreksi.length > 0) {
      const exists = options.jadwalKoreksi.some((row) => row.id === jadwalKoreksiId);
      if (!exists || !jadwalKoreksiId) {
        const preferred = options.jadwalKoreksi.find((row) => !row.masukPada || !row.pulangPada) || options.jadwalKoreksi[0];
        setJadwalKoreksiId(preferred.id);
      }
    }
  }, [kind, options, jadwalKoreksiId]);

  useEffect(() => {
    setJamMasuk('');
    setJamPulang('');
  }, [jadwalKoreksiId]);

  const selectKind = (next: RequestKind) => {
    setKind(next);
    setError('');
    setLetterError('');
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('jenis', next);
    setSearchParams(nextParams, { replace: true });
  };

  const handleLetter = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setLetterError('');
    if (!file) {
      setLetter(null);
      return;
    }
    try {
      setLetter(await readLetterFile(file));
    } catch (caught) {
      setLetter(null);
      setLetterError(errorText(caught, 'Surat tidak dapat dibaca.'));
      event.target.value = '';
    }
  };

  const validate = (): string => {
    if (kind !== 'cuti' && alasan.trim().length < 3) return 'Tuliskan alasan pengajuan minimal 3 karakter.';
    if (['cuti', 'izin', 'sakit'].includes(kind)) {
      if (!tanggalMulai || !tanggalSelesai) return 'Pilih tanggal mulai dan tanggal selesai.';
      if (tanggalSelesai < tanggalMulai) return 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.';
      if ((kind === 'izin' || kind === 'sakit') && !letter) {
        return `Unggah surat ${kind === 'izin' ? 'izin' : 'sakit'} terlebih dahulu.`;
      }
      if (options?.wajibPengganti && !penggantiId) {
        return 'Karyawan dengan shift Sore wajib memilih karyawan pengganti.';
      }
    }
    if (kind === 'tukar') {
      if (!jadwalSayaId) return 'Pilih jadwal Anda yang akan ditukar.';
      if (!rekanId) return 'Pilih rekan kerja yang akan diajak tukar shift.';
      if (!jadwalRekanId) return 'Pilih jadwal rekan yang akan ditukar.';
    }
    if (kind === 'koreksi') {
      if (!selectedKoreksi) return 'Pilih tanggal jadwal yang ingin dikoreksi.';
      if (selectedKoreksi.masukPada && selectedKoreksi.pulangPada) return 'Absensi pada tanggal tersebut sudah lengkap.';
      if (!selectedKoreksi.masukPada && !jamMasuk) return 'Isi jam masuk yang seharusnya tercatat.';
      if (selectedKoreksi.masukPada && !selectedKoreksi.pulangPada && !jamPulang) return 'Isi jam pulang yang seharusnya tercatat.';
    }
    if (letterError) return letterError;
    return '';
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setSubmitting(true);
    setError('');
    let payload: Record<string, unknown> = { jenis: kind, alasan: alasan.trim() };
    if (kind === 'cuti' || kind === 'izin' || kind === 'sakit') {
      payload = { ...payload, tanggalMulai, tanggalSelesai, ...(penggantiId ? { penggantiId } : {}) };
      if (letter) {
        payload = {
          ...payload,
          lampiranNama: letter.nama,
          lampiranMime: letter.mime,
          lampiranBase64: letter.base64,
        };
      }
    } else if (kind === 'tukar') {
      payload = { ...payload, jadwalSayaId, jadwalRekanId };
    } else if (selectedKoreksi) {
      payload = {
        ...payload,
        tanggal: selectedKoreksi.tanggal,
        ...(!selectedKoreksi.masukPada && jamMasuk ? { jamMasuk } : {}),
        ...(!selectedKoreksi.pulangPada && jamPulang ? { jamPulang } : {}),
      };
    }
    try {
      const response = await api<{ id: string; pesan: string }>('requests.create', payload);
      showToast(response.pesan, 'success');
      navigate('/pengajuan?tab=saya', { replace: true });
    } catch (caught) {
      setError(errorText(caught, 'Pengajuan belum berhasil dikirim. Silakan coba lagi.'));
    } finally {
      setSubmitting(false);
    }
  };

  const typeInfo = TYPES.find((item) => item.key === kind) || TYPES[0];
  const koreksiComplete = Boolean(selectedKoreksi?.masukPada && selectedKoreksi?.pulangPada);
  const koreksiNeedsMasuk = Boolean(selectedKoreksi && !selectedKoreksi.masukPada);
  const koreksiNeedsPulang = Boolean(selectedKoreksi && !selectedKoreksi.pulangPada);

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Formulir pengajuan"
        title="Pengajuan baru"
        subtitle="Pilih jenis pengajuan, lengkapi datanya, lalu kirim untuk ditinjau."
        actions={<Link to="/pengajuan" className="btn btn-ghost btn-sm"><Icon name="chevronLeft" size={17} /> Kembali</Link>}
      />

      <div className="type-picker" role="tablist" aria-label="Jenis pengajuan">
        {TYPES.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={kind === item.key}
            className={cx('type-option', kind === item.key && 'is-active', `type-option-${item.key}`)}
            onClick={() => selectKind(item.key)}
          >
            <span className="type-option-icon"><Icon name={item.icon} size={21} /></span>
            <span><strong>{item.label}</strong><small>{item.description}</small></span>
            {kind === item.key ? <Icon name="checkCircle" size={19} className="type-option-check" /> : null}
          </button>
        ))}
      </div>

      {optionsLoading ? (
        <div className="card"><Spinner label="Menyiapkan pilihan jadwal dan kuota cuti…" /></div>
      ) : optionsError ? (
        <Alert tone="error">
          {optionsError}{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi</button>
        </Alert>
      ) : options ? (
        <div className="request-form-layout">
          <form className="card request-form" onSubmit={handleSubmit} noValidate>
            <div className="request-form-head">
              <div className="request-form-icon"><Icon name={typeInfo.icon} size={23} /></div>
              <div>
                <h2>{typeInfo.label}</h2>
                <p>{typeInfo.description}</p>
              </div>
            </div>
            {error ? <Alert tone="error">{error}</Alert> : null}

            {(kind === 'cuti' || kind === 'izin' || kind === 'sakit') && (
              <>
                {kind === 'cuti' ? (
                  <div className="leave-balance-strip">
                    <div>
                      <span>Batas cuti bulanan</span>
                      <strong>{options.kuotaCutiBulanan} <small>hari kerja</small></strong>
                    </div>
                    <span className="leave-balance-note">Berlaku per bulan kalender; pengajuan menunggu persetujuan ikut dihitung.</span>
                  </div>
                ) : null}
                <div className="form-grid">
                  <Field label="Tanggal mulai" htmlFor="req-start" required>
                    <input id="req-start" className="input" type="date" value={tanggalMulai} onChange={(event) => setTanggalMulai(event.target.value)} disabled={submitting} />
                  </Field>
                  <Field label="Tanggal selesai" htmlFor="req-end" required hint="Hari libur dan hari tanpa jadwal tidak dihitung.">
                    <input id="req-end" className="input" type="date" value={tanggalSelesai} min={tanggalMulai || undefined} onChange={(event) => setTanggalSelesai(event.target.value)} disabled={submitting} />
                  </Field>
                </div>
                <Field
                  label={`Karyawan pengganti${options.wajibPengganti ? '' : ' (opsional)'}`}
                  htmlFor="req-substitute"
                  required={options.wajibPengganti}
                  hint={options.wajibPengganti
                    ? `Shift Anda ${options.shiftSaya || 'Sore'} (14:00–20:00). Wajib pilih pengganti. Jika pengganti shift Pagi, jadwalnya menjadi Full Day (Pagi + Sore).`
                    : `Shift Anda ${options.shiftSaya || 'Pagi'}; pengganti tidak wajib. Jika dipilih dan ia shift Pagi, jadwalnya menjadi Full Day (Pagi + Sore).`}
                >
                  <select
                    id="req-substitute"
                    className="input select"
                    value={penggantiId}
                    onChange={(event) => setPenggantiId(event.target.value)}
                    disabled={submitting}
                  >
                    <option value="">{options.wajibPengganti ? 'Pilih karyawan pengganti…' : 'Tanpa pengganti (opsional)'}</option>
                    {options.pengganti.map((person) => (
                      <option key={person.id} value={person.id}>{person.nama} · {person.shiftNama || 'Karyawan'}</option>
                    ))}
                  </select>
                </Field>
                {kind === 'cuti' || kind === 'izin' || kind === 'sakit' ? (
                  <Field
                    label={kind === 'cuti' ? 'Surat pendukung cuti' : `Surat ${kind}`}
                    htmlFor="req-letter"
                    required={kind !== 'cuti'}
                    hint={`${kind === 'cuti' ? 'Opsional. ' : ''}PDF, JPG, atau PNG. Maksimal 2 MB.`}
                    error={letterError || undefined}
                  >
                    <label className={cx('file-drop', letter && 'has-file')} htmlFor="req-letter">
                      <span className="file-drop-icon"><Icon name={letter ? 'checkCircle' : 'upload'} size={24} /></span>
                      <span className="file-drop-copy">
                        <strong>{letter ? letter.nama : 'Pilih file surat'}</strong>
                        <small>{letter ? `${formatBytes(letter.ukuran)} · siap diunggah` : 'Ketuk untuk memilih PDF, JPG, atau PNG dari perangkat.'}</small>
                      </span>
                      {letter ? <Icon name="edit" size={18} /> : null}
                    </label>
                    <input id="req-letter" className="visually-hidden" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={(event) => void handleLetter(event)} disabled={submitting} />
                  </Field>
                ) : null}
              </>
            )}

            {kind === 'tukar' && (
              <>
                {options.jadwalSaya.length === 0 ? (
                  <Alert tone="warning">Belum ada jadwal kerja mendatang yang bisa ditukar. Tukar shift harus diajukan sebelum shift dimulai.</Alert>
                ) : null}
                <Field label="Jadwal saya yang ditukar" htmlFor="req-own-schedule" required>
                  <select id="req-own-schedule" className="input select" value={jadwalSayaId} onChange={(event) => setJadwalSayaId(event.target.value)} disabled={submitting}>
                    <option value="">Pilih jadwal Anda…</option>
                    {options.jadwalSaya.map((row) => (
                      <option key={row.id} value={row.id}>{formatDateShort(row.tanggal)} · {row.shiftNama} ({row.jamMasuk}–{row.jamPulang})</option>
                    ))}
                  </select>
                </Field>
                <div className="form-grid">
                  <Field label="Rekan kerja" htmlFor="req-peer" required>
                    <select id="req-peer" className="input select" value={rekanId} onChange={(event) => { setRekanId(event.target.value); setJadwalRekanId(''); }} disabled={submitting}>
                      <option value="">Pilih rekan kerja…</option>
                      {options.rekan.map((person) => <option key={person.id} value={person.id}>{person.nama}</option>)}
                    </select>
                  </Field>
                  <Field label="Jadwal rekan yang ditukar" htmlFor="req-peer-schedule" required hint={!rekanId ? 'Pilih rekan kerja terlebih dahulu.' : undefined}>
                    <select id="req-peer-schedule" className="input select" value={jadwalRekanId} onChange={(event) => setJadwalRekanId(event.target.value)} disabled={!rekanId || submitting}>
                      <option value="">{rekanId ? (rekanSchedules.length ? 'Pilih jadwal rekan…' : 'Rekan ini tidak punya jadwal mendatang') : 'Pilih rekan terlebih dahulu'}</option>
                      {rekanSchedules.map((row) => (
                        <option key={row.id} value={row.id}>{formatDateShort(row.tanggal)} · {row.shiftNama} ({row.jamMasuk}–{row.jamPulang})</option>
                      ))}
                    </select>
                  </Field>
                </div>
                {selectedSaya && selectedRekan ? (
                  <div className="swap-preview request-swap-preview">
                    <div className="swap-side">
                      <span>Jadwal Anda</span>
                      <strong>{selectedSaya.shiftNama}</strong>
                      <small>{formatDateShort(selectedSaya.tanggal)} · {selectedSaya.jamMasuk}–{selectedSaya.jamPulang}</small>
                    </div>
                    <span className="swap-icon"><Icon name="refresh" size={19} /></span>
                    <div className="swap-side">
                      <span>Jadwal {options.rekan.find((person) => person.id === rekanId)?.nama || 'rekan'}</span>
                      <strong>{selectedRekan.shiftNama}</strong>
                      <small>{formatDateShort(selectedRekan.tanggal)} · {selectedRekan.jamMasuk}–{selectedRekan.jamPulang}</small>
                    </div>
                  </div>
                ) : null}
                <div className="info-strip">
                  <Icon name="users" size={18} />
                  <span>Rekan tujuan harus menyetujui terlebih dahulu, lalu Kepala klinik memberi persetujuan akhir. Jadwal baru berubah setelah keduanya setuju.</span>
                </div>
              </>
            )}

            {kind === 'koreksi' && (
              <>
                {options.jadwalKoreksi.length === 0 ? (
                  <Alert tone="warning">Belum ada jadwal 90 hari terakhir yang dapat dikoreksi. Koreksi lupa absen tersedia setelah shift berakhir.</Alert>
                ) : (
                  <>
                    <Field label="Tanggal absensi yang dikoreksi" htmlFor="req-correct-schedule" required hint="Menampilkan jadwal 90 hari terakhir yang sudah selesai.">
                      <select id="req-correct-schedule" className="input select" value={jadwalKoreksiId} onChange={(event) => setJadwalKoreksiId(event.target.value)} disabled={submitting}>
                        <option value="">Pilih tanggal…</option>
                        {options.jadwalKoreksi.map((row) => (
                          <option key={row.id} value={row.id}>
                            {formatDateShort(row.tanggal)} · {row.shiftNama} · masuk {row.masukPada ? formatTime(row.masukPada, options.zonaWaktu) : 'belum ada'} · pulang {row.pulangPada ? formatTime(row.pulangPada, options.zonaWaktu) : 'belum ada'}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {selectedKoreksi ? (
                      <div className="correction-summary">
                        <div>
                          <span>Jadwal</span>
                          <strong>{selectedKoreksi.shiftNama}</strong>
                          <small>{selectedKoreksi.jamMasuk}–{selectedKoreksi.jamPulang}</small>
                        </div>
                        <div>
                          <span>Masuk tercatat</span>
                          <strong>{selectedKoreksi.masukPada ? formatTime(selectedKoreksi.masukPada, options.zonaWaktu) : 'Belum ada'}</strong>
                          <small>{selectedKoreksi.masukPada ? 'Tidak perlu diisi ulang' : 'Isi jam masuk di bawah'}</small>
                        </div>
                        <div>
                          <span>Pulang tercatat</span>
                          <strong>{selectedKoreksi.pulangPada ? formatTime(selectedKoreksi.pulangPada, options.zonaWaktu) : 'Belum ada'}</strong>
                          <small>{selectedKoreksi.pulangPada ? 'Tidak perlu diisi ulang' : 'Isi jam pulang bila lupa'}</small>
                        </div>
                      </div>
                    ) : null}
                    {koreksiComplete ? (
                      <Alert tone="info">Absensi pada tanggal ini sudah lengkap. Pilih tanggal lain yang masih kosong.</Alert>
                    ) : (
                      <div className="form-grid">
                        {koreksiNeedsMasuk ? (
                          <Field label="Jam masuk yang benar" htmlFor="req-correct-in" required>
                            <input id="req-correct-in" className="input" type="time" value={jamMasuk} onChange={(event) => setJamMasuk(event.target.value)} disabled={submitting} />
                          </Field>
                        ) : null}
                        {koreksiNeedsPulang ? (
                          <Field
                            label="Jam pulang yang benar"
                            htmlFor="req-correct-out"
                            required={!koreksiNeedsMasuk}
                            hint={koreksiNeedsMasuk ? 'Opsional bila Anda juga lupa absen pulang.' : 'Isi jam pulang yang terlewat.'}
                          >
                            <input id="req-correct-out" className="input" type="time" value={jamPulang} onChange={(event) => setJamPulang(event.target.value)} disabled={submitting} />
                          </Field>
                        ) : null}
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            <Field
              label={kind === 'cuti' ? 'Alasan pengajuan (opsional)' : kind === 'koreksi' ? 'Alasan lupa absen' : 'Alasan pengajuan'}
              htmlFor="req-reason"
              required={kind !== 'cuti'}
              hint={kind === 'cuti' ? 'Boleh dikosongkan.' : 'Tuliskan secara singkat dan jelas.'}
            >
              <textarea
                id="req-reason"
                className="input textarea"
                rows={4}
                maxLength={500}
                value={alasan}
                onChange={(event) => setAlasan(event.target.value)}
                placeholder={kind === 'cuti' ? 'Contoh: keperluan keluarga di luar kota.' : kind === 'tukar' ? 'Contoh: ada acara keluarga, sudah sepakat dengan rekan.' : kind === 'koreksi' ? 'Contoh: lupa tekan tombol absen pulang karena jam sibuk.' : 'Tuliskan alasan Anda…'}
                disabled={submitting}
              />
            </Field>

            <div className="request-form-actions">
              <Link to="/pengajuan" className="btn btn-ghost btn-md">Batal</Link>
              <Button
                type="submit"
                size="lg"
                icon="arrowRight"
                iconRight="check"
                loading={submitting}
                disabled={options.jadwalKoreksi.length === 0 && kind === 'koreksi' || (kind === 'tukar' && options.jadwalSaya.length === 0) || koreksiComplete}
              >
                {submitting ? 'Mengirim pengajuan…' : 'Kirim pengajuan'}
              </Button>
            </div>
          </form>

          <aside className="request-form-aside">
            <div className="card process-card">
              <span className="eyebrow">Setelah dikirim</span>
              <h3>Alur persetujuan</h3>
              <ol className="process-list">
                {(kind === 'tukar'
                  ? [
                      ['1', 'Rekan kerja meninjau', 'Rekan tujuan menerima notifikasi dan memberi persetujuan.'],
                      ['2', 'Kepala klinik memutuskan', 'Jika rekan setuju, pengajuan naik ke Kepala klinik.'],
                      ['3', 'Jadwal diperbarui', 'Kedua jadwal ditukar otomatis setelah disetujui.'],
                    ]
                  : [
                      ['1', 'Pengajuan masuk antrean', 'Kepala klinik menerima pemberitahuan pengajuan baru.'],
                      ['2', 'Kepala klinik meninjau', 'Bukti, jadwal, dan batas cuti bulanan diperiksa sebelum keputusan.'],
                      ['3', 'Data diperbarui', 'Jika disetujui, jadwal, absensi, dan kuota ikut menyesuaikan.'],
                    ]
                ).map(([number, title, text]) => (
                  <li key={number}>
                    <span>{number}</span>
                    <div><strong>{title}</strong><p>{text}</p></div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="card note-card">
              <div className="note-card-icon"><Icon name={kind === 'cuti' ? 'calendar' : kind === 'tukar' ? 'refresh' : kind === 'koreksi' ? 'clock' : 'file'} size={21} /></div>
              <h3>Ketentuan {typeInfo.short.toLowerCase()}</h3>
              {kind === 'cuti' ? (
                <ul className="mini-rules">
                  <li>Batas {options.kuotaCutiBulanan} hari kerja per bulan kalender.</li>
                  <li>Pengajuan yang menunggu persetujuan ikut dihitung.</li>
                  <li>Hanya hari kerja terjadwal yang mengurangi kuota.</li>
                  <li>Surat pendukung dan alasan bersifat opsional.</li>
                  <li>Diajukan sebelum tanggal cuti, diputuskan Kepala klinik.</li>
                </ul>
              ) : kind === 'tukar' ? (
                <ul className="mini-rules">
                  <li>Harus disetujui rekan tujuan lalu Kepala klinik.</li>
                  <li>Tidak bisa jika shift sudah dimulai atau sudah ada absensi.</li>
                  <li>Jadwal kedua karyawan bertukar setelah disetujui.</li>
                </ul>
              ) : kind === 'koreksi' ? (
                <ul className="mini-rules">
                  <li>Hanya untuk jam yang belum tercatat.</li>
                  <li>Jam harus dalam rentang shift dan tidak melewati waktu sekarang.</li>
                  <li>Koreksi yang disetujui mengubah status terlambat, lembur, atau pulang awal.</li>
                </ul>
              ) : (
                <ul className="mini-rules">
                  <li>Wajib melampirkan surat izin/sakit yang jelas.</li>
                  <li>Format PDF, JPG, atau PNG maksimal 2 MB.</li>
                  <li>Surat hanya dapat dibuka oleh Anda, Kepala klinik, dan Admin.</li>
                </ul>
              )}
            </div>
            <div className="aside-tip">
              <Icon name="shield" size={17} />
              <span>Setiap keputusan tercatat beserta nama pemutus dan waktunya.</span>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
