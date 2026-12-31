import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { MonthControls } from '../components/MonthControls';
import { Alert, Badge, Button, cx, EmptyState, PageHeader, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import {
  formatMinutes,
  formatTime,
  monthInTimezone,
  monthLabel,
  statusTone,
} from '../lib/format';
import type { DayView, HistoryResponse, MonthlySummary } from '../types';

function SummaryCards({ summary }: { summary: MonthlySummary }) {
  const cards = [
    { label: 'Total jam kerja', value: formatMinutes(summary.totalMenitKerja), note: `${summary.hadir} hari hadir tercatat`, icon: 'chart' as const, tone: 'green' },
    { label: 'Tingkat kehadiran', value: `${summary.tingkatKehadiran}%`, note: `${summary.hadir} hadir dari ${summary.hariKerja} hari kerja`, icon: 'checkCircle' as const, tone: 'green' },
    { label: 'Terlambat', value: `${summary.terlambat}×`, note: formatMinutes(summary.menitTerlambat), icon: 'clock' as const, tone: 'yellow' },
    { label: 'Pulang awal', value: `${summary.pulangAwal}×`, note: formatMinutes(summary.menitPulangAwal), icon: 'logout' as const, tone: 'pink' },
    { label: 'Lembur', value: formatMinutes(summary.menitLembur), note: `${summary.lembur} kali tercatat`, icon: 'sparkles' as const, tone: 'green' },
    { label: 'Cuti', value: `${summary.cuti} hari`, note: `Izin ${summary.izin} hari · Sakit ${summary.sakit} hari`, icon: 'calendar' as const, tone: 'pink' },
    { label: 'Alpa', value: `${summary.alpa} hari`, note: summary.tanpaPulang ? `${summary.tanpaPulang} hari tanpa absen pulang` : 'Tetap jaga kehadiran ya', icon: 'alert' as const, tone: summary.alpa > 0 ? 'red' : 'neutral' },
  ];
  return (
    <div className="stat-grid">
      {cards.map((card) => (
        <div key={card.label} className={`stat-card stat-${card.tone}`}>
          <span className="stat-icon"><Icon name={card.icon} size={19} /></span>
          <span className="stat-label">{card.label}</span>
          <strong className="stat-value">{card.value}</strong>
          <span className="stat-note">{card.note}</span>
        </div>
      ))}
    </div>
  );
}

function HistoryRow({ day, timezone }: { day: DayView; timezone: HistoryResponse['zonaWaktu'] }) {
  const quiet = !day.terjadwal && !day.hariLibur;
  return (
    <div className={cx('history-row', quiet && 'is-quiet')}>
      <div className="history-date">
        <strong>{Number(day.tanggal.slice(8, 10))}</strong>
        <span>{day.namaHari.slice(0, 3)} · {day.tanggal.slice(5, 7)}/{day.tanggal.slice(0, 4)}</span>
      </div>
      <div className="history-shift">
        {day.shiftNama ? (
          <>
            <strong>{day.shiftNama}</strong>
            <span>{day.rencanaMasuk} – {day.rencanaPulang}</span>
          </>
        ) : (
          <span>{day.hariLibur || 'Tidak dijadwalkan'}</span>
        )}
      </div>
      <div className="history-actual">
        {day.hadir ? (
          <>
            <span><Icon name="clock" size={14} /> {day.masukPada ? formatTime(day.masukPada, timezone) : '—'} – {day.pulangPada ? formatTime(day.pulangPada, timezone) : '—'}</span>
            <span className="history-hours"><Icon name="chart" size={14} /> Jam kerja {formatMinutes(day.durasiMenit)}</span>
            {day.rincian.length > 0 ? <small>{day.rincian.join(' · ')}</small> : null}
          </>
        ) : day.cuti || day.izin || day.sakit ? (
          <span>Dicatat sebagai {day.status.toLowerCase()}</span>
        ) : (
          <span>—</span>
        )}
      </div>
      <div className="history-status">
        <Badge tone={statusTone(day.status)}>{day.status}</Badge>
      </div>
    </div>
  );
}

export function HistoryPage() {
  const { settings } = useAuth();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const [bulan, setBulan] = useState(monthInTimezone(timezone));
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [onlyWork, setOnlyWork] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<HistoryResponse>('attendance.history', { bulan })
      .then((response) => {
        if (active) setData(response);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Riwayat belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bulan, reloadKey]);

  const days = data?.karyawan.hari || [];
  const visibleDays = onlyWork
    ? days.filter((day) => day.terjadwal || Boolean(day.hariLibur))
    : days;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Absensi pribadi"
        title="Riwayat & rekap"
        subtitle="Lihat catatan absensi harian dan ringkasan kehadiran Anda setiap bulan."
        actions={<MonthControls bulan={bulan} onChange={setBulan} label="Pilih bulan riwayat" />}
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi</button>
        </Alert>
      ) : null}

      {loading && !data ? (
        <div className="card"><Spinner label={`Memuat riwayat ${monthLabel(bulan)}…`} /></div>
      ) : data ? (
        <>
          <SummaryCards summary={data.karyawan.ringkasan} />

          <section className="card history-card">
            <div className="card-heading">
              <div>
                <span className="eyebrow">Rekap {monthLabel(data.bulan)}</span>
                <h2>Catatan harian</h2>
              </div>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={onlyWork}
                  onChange={(event) => setOnlyWork(event.target.checked)}
                />
                <span>Hanya hari terjadwal & libur</span>
              </label>
            </div>
            {data.karyawan.hari.length === 0 ? (
              <EmptyState icon="calendar" title="Belum ada catatan" text="Belum ada data absensi untuk bulan ini." />
            ) : (
              <div className="history-list">
                <div className="history-list-head" aria-hidden="true">
                  <span>Tanggal</span><span>Shift</span><span>Aktual</span><span>Status</span>
                </div>
                {visibleDays.map((day) => <HistoryRow key={day.tanggal} day={day} timezone={data.zonaWaktu} />)}
                {visibleDays.length === 0 ? (
                  <EmptyState icon="calendar" title="Tidak ada hari terjadwal" text="Coba matikan filter untuk melihat semua tanggal." />
                ) : null}
              </div>
            )}
            <div className="history-footnote">
              <Icon name="info" size={15} />
              <span>Rekap bulan berjalan dihitung sampai hari ini. Jam kerja dihitung dari jam masuk sampai pulang; absensi yang masih berjalan dihitung sampai waktu sekarang. Hari tanpa jam pulang tidak dihitung ke total jam kerja.</span>
            </div>
          </section>

          <div className="history-below">
            <div className="card info-card">
              <Icon name="sparkles" size={22} />
              <div>
                <strong>Ada absensi yang terlewat?</strong>
                <p>Ajukan koreksi lupa absen beserta alasannya. Kepala klinik akan meninjau dan memperbarui rekap setelah disetujui.</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => { window.location.href = '/pengajuan/baru?jenis=koreksi'; }}>
                Ajukan koreksi
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
