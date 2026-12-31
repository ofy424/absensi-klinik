import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Alert, Avatar, Badge, Button, EmptyState, PageHeader, Spinner, cx } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import {
  formatClock,
  formatDateLong,
  formatMinutes,
  formatTime,
  statusTone,
} from '../lib/format';
import type { DashboardResponse } from '../types';

export function DashboardPage() {
  const { settings } = useAuth();
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      setData(await api<DashboardResponse>('dashboard.today'));
    } catch (caught) {
      setError(errorText(caught, 'Dasbor belum dapat dimuat.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshIfVisible = () => {
      if (!document.hidden) void load(true);
    };
    const timer = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [load]);

  const refresh = () => {
    setRefreshing(true);
    void load(true);
  };

  if (loading && !data) return <Spinner label="Menyusun dasbor kehadiran…" />;

  if (error && !data) {
    return (
      <div className="card">
        <Alert tone="error" title="Dasbor belum dapat dimuat">{error}</Alert>
        <Button className="mt-16" icon="refresh" onClick={() => void load()}>Coba lagi</Button>
      </div>
    );
  }
  if (!data) return null;
  const summary = data.ringkasan;
  const timezone = data.zonaWaktu || settings?.zonaWaktu || 'Asia/Jakarta';
  const summaryCards = [
    { label: 'Hadir', value: summary.hadir, note: `${summary.selesai} sudah pulang`, icon: 'checkCircle' as const, tone: 'green' },
    { label: 'Terlambat', value: summary.terlambat, note: 'Dari yang sudah absen masuk', icon: 'clock' as const, tone: 'yellow' },
    { label: 'Belum masuk', value: summary.belumMasuk, note: 'Masih dalam jadwal', icon: 'history' as const, tone: 'neutral' },
    { label: 'Alpa', value: summary.alpa, note: 'Shift selesai tanpa kabar', icon: 'alert' as const, tone: summary.alpa ? 'red' : 'neutral' },
  ];
  const secondary = [
    { label: 'Cuti', value: summary.cuti, tone: 'pink' as const },
    { label: 'Izin', value: summary.izin, tone: 'blue' as const },
    { label: 'Sakit', value: summary.sakit, tone: 'purple' as const },
    { label: 'Belum pulang', value: summary.belumPulang, tone: 'yellow' as const },
    { label: 'Tanpa absen pulang', value: summary.tanpaPulang, tone: summary.tanpaPulang ? 'red' as const : 'neutral' as const },
  ];

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Pengawasan klinik"
        title="Dasbor kehadiran"
        subtitle="Pantau siapa yang sudah hadir, sedang bekerja, atau belum masuk hari ini."
        actions={
          <Button variant="outline" icon="refresh" loading={refreshing} onClick={refresh}>Muat ulang</Button>
        }
      />

      {error ? <Alert tone="warning">{error} Data yang tampil adalah data terakhir yang berhasil dimuat.</Alert> : null}
      {data.hariLibur ? (
        <Alert tone="info" title="Hari libur klinik">Hari ini: {data.hariLibur.nama}. Tidak ada kewajiban absen.</Alert>
      ) : null}

      <section className="dashboard-banner card">
        <div className="dashboard-banner-copy">
          <span className="eyebrow">Hari ini</span>
          <h2>{formatDateLong(data.tanggal)}</h2>
          <p>
            <Icon name="clock" size={15} /> Diperbarui pukul {formatClock(data.waktuServer, timezone, true)} {timezone} · {summary.totalKaryawanAktif} karyawan aktif · {summary.dijadwalkan} dijadwalkan
          </p>
        </div>
        <div className="dashboard-rate">
          <div className="dashboard-rate-ring" style={{ background: `conic-gradient(#3d9968 ${Math.max(0, Math.min(100, summary.dijadwalkan > 0 ? (summary.hadir / summary.dijadwalkan) * 100 : 0))}%, #e7f1ea 0)` }}>
            <span>{summary.dijadwalkan > 0 ? Math.round((summary.hadir / summary.dijadwalkan) * 100) : 0}%</span>
          </div>
          <div>
            <strong>Kehadiran hari ini</strong>
            <span>{summary.hadir} dari {summary.dijadwalkan} dijadwalkan</span>
          </div>
        </div>
      </section>

      <section className="work-hours-insight card">
        <span className="work-hours-insight-icon"><Icon name="clock" size={25} /></span>
        <div className="work-hours-insight-copy">
          <span className="eyebrow">Insight jam kerja hari ini</span>
          <h2>Total jam masuk kerja karyawan</h2>
          <p>Akumulasi seluruh karyawan hari ini. Absensi yang masih berjalan dihitung sampai waktu sekarang; absensi tanpa jam pulang tidak dihitung.</p>
        </div>
        <strong className="work-hours-insight-value">{formatMinutes(summary.totalMenitKerja || 0)}</strong>
      </section>

      <div className="stat-grid dashboard-stats">
        {summaryCards.map((card) => (
          <div key={card.label} className={`stat-card stat-${card.tone}`}>
            <span className="stat-icon"><Icon name={card.icon} size={20} /></span>
            <span className="stat-label">{card.label}</span>
            <strong className="stat-value">{card.value}</strong>
            <span className="stat-note">{card.note}</span>
          </div>
        ))}
      </div>

      <div className="dashboard-mini-row">
        {secondary.map((item) => (
          <div key={item.label} className="mini-stat">
            <Badge tone={item.tone}>{item.label}</Badge>
            <strong>{item.value}</strong>
          </div>
        ))}
        <div className="mini-stat">
          <Badge tone="green">Lembur</Badge>
          <strong>{summary.lemburMenit} <small>menit</small></strong>
        </div>
      </div>

      <section className="card dashboard-list-card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">Status per karyawan</span>
            <h2>Kehadiran hari ini</h2>
          </div>
          <span className="dashboard-legend"><i className="legend-dot green" /> Hadir <i className="legend-dot yellow" /> Perlu perhatian</span>
        </div>
        {data.karyawan.length === 0 ? (
          <EmptyState icon="users" title="Belum ada karyawan aktif" text="Tambahkan karyawan dan susun jadwal agar dasbor terisi." />
        ) : (
          <div className="dash-list">
            <div className="dash-row dash-head" aria-hidden="true">
              <span>Karyawan</span><span>Shift</span><span>Absensi</span><span>Status</span>
            </div>
            {data.karyawan.map((row) => {
              const view = row.absensi;
              const schedule = row.jadwal;
              const isQuiet = !schedule && !view.hadir && !view.hariLibur;
              return (
                <div key={row.pengguna.id} className={cx('dash-row', isQuiet && 'is-quiet')}>
                  <div className="dash-person">
                    <Avatar name={row.pengguna.nama} />
                    <div>
                      <strong>{row.pengguna.nama}</strong>
                      <small>@{row.pengguna.username}</small>
                    </div>
                  </div>
                  <div className="dash-shift">
                    {schedule ? (
                      <>
                        <strong>{schedule.shiftNama} {schedule.lanjutan ? <em>(lanjutan)</em> : null}</strong>
                        <span>{schedule.jamMasuk}–{schedule.jamPulang}</span>
                      </>
                    ) : (
                      <span>Tidak dijadwalkan</span>
                    )}
                  </div>
                  <div className="dash-times">
                    <span><small>Masuk</small><strong>{view.masukPada ? formatTime(view.masukPada, timezone) : '—'}</strong></span>
                    <span><small>Pulang</small><strong>{view.pulangPada ? formatTime(view.pulangPada, timezone) : '—'}</strong></span>
                    {view.hadir ? <small className="dash-duration"><Icon name="chart" size={13} /> Jam kerja {formatMinutes(view.durasiMenit || 0)}</small> : null}
                    {view.rincian.length > 0 && view.hadir ? <small className="dash-detail">{view.rincian.join(' · ')}</small> : null}
                  </div>
                  <div className="dash-badges">
                    <Badge tone={statusTone(view.status)}>{view.status}</Badge>
                    {row.jadwal?.status === 'kerja' && view.hariLibur ? null : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
