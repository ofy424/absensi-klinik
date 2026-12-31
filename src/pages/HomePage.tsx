import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Alert, Badge, Button, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import { formatMinutes, formatTime, statusTone } from '../lib/format';
import type { AttendanceHome } from '../types';

const QUICK_LINKS = [
  { to: '/kehadiran', icon: 'users' as const, title: 'Kehadiran tim hari ini', text: 'Lihat siapa yang sudah masuk dan belum.', color: 'green' },
  { to: '/jadwal', icon: 'calendar' as const, title: 'Jadwal saya', text: 'Lihat shift kerja dan hari libur.', color: 'pink' },
  { to: '/riwayat', icon: 'history' as const, title: 'Riwayat absensi', text: 'Periksa kehadiran dan rekap bulanan.', color: 'green' },
  { to: '/pengajuan/baru?jenis=cuti', icon: 'clipboard' as const, title: 'Ajukan cuti atau izin', text: 'Kirim pengajuan dan pantau statusnya.', color: 'yellow' },
];

export function HomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<AttendanceHome | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<AttendanceHome>('attendance.home'));
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return <Spinner label="Menyiapkan beranda Anda…" />;
  }
  if (error && !data) {
    return (
      <div className="card">
        <Alert tone="error" title="Beranda belum dapat dimuat">{error}</Alert>
        <Button className="mt-16" icon="refresh" onClick={() => void load()}>Coba lagi</Button>
      </div>
    );
  }
  if (!data || !user) return null;

  const timezone = data.zonaWaktu;
  const view = data.absensi;
  const wajibAbsen = data.wajibAbsen !== false;
  const firstName = user.nama.split(/\s+/)[0] || user.nama;
  const hasOpen = view.hadir && !view.pulangPada;
  const actionLabel = data.aksiUtama === 'pulang' || (hasOpen && data.aksiUtama !== 'masuk') ? 'Absen Pulang' : 'Absen Masuk';
  const actionIcon = actionLabel === 'Absen Pulang' ? 'logout' : 'qr';
  const metode = data.pengaturan.metodeAbsensi === 'selfie' ? 'selfie' : 'qr';
  const actionSub = data.aksiUtama
    ? metode === 'selfie'
      ? 'Ambil selfie langsung; lokasi Anda diverifikasi server.'
      : 'Pindai QR di klinik; lokasi Anda diverifikasi server.'
    : 'Tombol aktif saat jadwal absensi Anda tersedia.';
  const homeSteps =
    metode === 'selfie'
      ? [
          { number: '1', title: 'Ambil selfie langsung', text: 'Kamera depan, tanpa pindai QR.' },
          { number: '2', title: 'Lokasi diverifikasi server', text: 'GPS diperiksa terhadap radius klinik.' },
          { number: '3', title: 'Tercatat otomatis', text: 'Waktu dan status dihitung server.' },
        ]
      : [
          { number: '1', title: 'Pindai QR', text: 'QR layar atau QR cetak di klinik.' },
          { number: '2', title: 'Lokasi diverifikasi server', text: 'GPS diperiksa terhadap radius klinik.' },
          { number: '3', title: 'Tercatat otomatis', text: 'Waktu dan status dihitung server.' },
        ];

  return (
    <div className="page-stack">
      {data.hariLibur ? (
        <Alert tone="info" title="Hari libur klinik">
          Hari ini adalah {data.hariLibur.nama}. Tidak ada kewajiban absen.
        </Alert>
      ) : null}
      {error ? <Alert tone="warning">{error}</Alert> : null}

      <section className="home-hero card">
        <div className="home-hero-decoration home-deco-one" aria-hidden="true" />
        <div className="home-hero-decoration home-deco-two" aria-hidden="true" />
        <div className="home-hero-main">
          <div className="date-line">
            <Icon name="calendar" size={16} />
            <span>{data.tanggalLengkap}</span>
          </div>
          <h1>{data.sapaan}, {firstName}! <span aria-hidden="true">♡</span></h1>
          <p className="home-hero-sub">
            {!wajibAbsen
              ? 'Anda tidak perlu melakukan absensi. Pantau kehadiran tim dan kelola klinik dari menu pengelola.'
              : view.terjadwal
                ? `Hari ini Anda memiliki shift ${view.shiftNama || data.jadwal?.shiftNama || ''}.`
                : 'Semoga hari Anda menyenangkan. Berikut ringkasan absensi hari ini.'}
          </p>

          {!wajibAbsen ? (
            <Link to="/kehadiran" className="attend-button attend-button-exempt">
              <span className="attend-icon"><Icon name="users" size={29} /></span>
              <span className="attend-copy">
                <strong>Lihat kehadiran tim</strong>
                <small>Admin dan Kepala klinik tidak perlu absensi</small>
              </span>
              <span className="attend-arrow"><Icon name="arrowRight" size={24} /></span>
            </Link>
          ) : data.aksiUtama ? (
            <Link to={`/absen?jenis=${data.aksiUtama}`} className="attend-button">
              <span className="attend-icon"><Icon name={actionIcon} size={31} /></span>
              <span className="attend-copy">
                <strong>{actionLabel}</strong>
                <small>{data.aksiUtama === 'pulang' ? 'Saatnya menutup shift hari ini' : 'Mulai shift dengan absensi resmi'}</small>
              </span>
              <span className="attend-arrow"><Icon name="arrowRight" size={24} /></span>
            </Link>
          ) : (
            <button type="button" className="attend-button is-disabled" disabled>
              <span className="attend-icon"><Icon name={hasOpen ? 'lock' : 'qr'} size={29} /></span>
              <span className="attend-copy">
                <strong>{hasOpen ? 'Absen Pulang' : 'Absen Masuk'}</strong>
                <small>{data.pesanAksi || actionSub}</small>
              </span>
            </button>
          )}
          <div className="home-action-note">
            <Icon name="info" size={15} />
            <span>{wajibAbsen && data.aksiUtama ? actionSub : data.pesanAksi}</span>
          </div>
          {data.perluKoreksi ? (
            <Link to="/pengajuan/baru?jenis=koreksi" className="btn btn-outline btn-sm home-koreksi-btn">
              <Icon name="clipboard" size={16} /> Ajukan koreksi lupa absen
            </Link>
          ) : null}
        </div>

        {wajibAbsen ? <aside className="home-status">
          <div className="home-status-head">
            <span className="home-status-label">Ringkasan hari ini</span>
            <Badge tone={statusTone(view.status)}>{view.status}</Badge>
          </div>
          {data.jadwal ? (
            <div className="shift-ticket">
              <div>
                <span className="shift-ticket-label">Shift Anda</span>
                <strong>{data.jadwal.shiftNama}</strong>
              </div>
              <div className="shift-ticket-time">
                <span>{data.jadwal.jamMasuk}</span>
                <Icon name="arrowRight" size={15} />
                <span>{data.jadwal.jamPulang}</span>
              </div>
              <div className="shift-ticket-date">{data.jadwal.tanggal}</div>
            </div>
          ) : (
            <div className="shift-ticket shift-ticket-empty">
              <Icon name="coffee" size={22} />
              <div>
                <strong>Tidak ada shift</strong>
                <span>Nikmati waktu istirahat Anda.</span>
              </div>
            </div>
          )}
          <div className="home-actual-grid">
            <div>
              <span><Icon name="clock" size={14} /> Masuk</span>
              <strong>{view.masukPada ? formatTime(view.masukPada, timezone) : '—'}</strong>
            </div>
            <div>
              <span><Icon name="clock" size={14} /> Pulang</span>
              <strong>{view.pulangPada ? formatTime(view.pulangPada, timezone) : '—'}</strong>
            </div>
          </div>
          {view.hadir && (view.terlambat || view.pulangAwal || view.lembur) ? (
            <div className="home-metrics">
              {view.terlambat ? <span>Terlambat {view.menitTerlambat} m</span> : null}
              {view.pulangAwal ? <span>Pulang awal {view.menitPulangAwal} m</span> : null}
              {view.lembur ? <span>Lembur {view.menitLembur} m</span> : null}
            </div>
          ) : null}
          <div className="home-hours-grid">
            <div>
              <span><Icon name="clock" size={14} /> Jam kerja hari ini</span>
              <strong>{formatMinutes(data.jamKerja?.hariIniMenit || 0)}</strong>
            </div>
            <div>
              <span><Icon name="chart" size={14} /> Total jam kerja {data.jamKerja?.labelBulan || 'bulan ini'}</span>
              <strong>{formatMinutes(data.jamKerja?.bulanIniMenit || 0)}</strong>
            </div>
          </div>
        </aside> : (
          <aside className="home-status home-status-exempt">
            <div className="home-status-head">
              <span className="home-status-label">Akses pengelola</span>
              <Badge tone="pink">Tanpa absensi</Badge>
            </div>
            <div className="exempt-panel">
              <span className="exempt-icon"><Icon name="shield" size={25} /></span>
              <strong>Tidak perlu clock-in</strong>
              <p>Admin dan Kepala klinik/pemilik tidak diwajibkan melakukan absensi. Fokus kelola tim dan layanan klinik.</p>
            </div>
            <div className="exempt-links">
              <Link to="/kehadiran" className="btn btn-outline btn-sm"><Icon name="users" size={16} /><span>Kehadiran tim</span></Link>
              <Link to="/dasbor" className="btn btn-outline btn-sm"><Icon name="dashboard" size={16} /><span>Dasbor</span></Link>
            </div>
          </aside>
        )}
      </section>

      {data.aksiUtama ? (
        <div className="steps-strip card">
          {homeSteps.map((step, index) => (
            <Fragment key={step.number}>
              <div className="step-item">
                <span className="step-number">{step.number}</span>
                <div><strong>{step.title}</strong><span>{step.text}</span></div>
              </div>
              {index < homeSteps.length - 1 ? <div className="step-line" aria-hidden="true" /> : null}
            </Fragment>
          ))}
        </div>
      ) : null}

      <section>
        <div className="section-heading">
          <h2>Pintasan</h2>
          <span>Semua yang sering Anda butuhkan</span>
        </div>
        <div className="quick-grid">
          {QUICK_LINKS.map((item) => (
            <Link key={item.to} to={item.to} className={`quick-card card quick-${item.color}`}>
              <span className="quick-icon"><Icon name={item.icon} size={23} /></span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </div>
              <Icon name="arrowRight" size={19} className="quick-arrow" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
