import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Spinner,
  cx,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import { formatMinutes, formatTime, statusTone } from '../lib/format';
import type { DayView, Timezone } from '../types';

interface TeamToday {
  tanggal: string;
  tanggalLengkap: string;
  namaHari: string;
  hariLibur: string;
  zonaWaktu: Timezone;
  waktuServer: number;
  ringkasan: {
    totalKaryawanAktif: number;
    dijadwalkan: number;
    hadir: number;
    terlambat: number;
    belumMasuk: number;
    cuti: number;
    izin: number;
    sakit: number;
    alpa: number;
    selesai: number;
    belumPulang: number;
    tanpaPulang: number;
    totalMenitKerja: number;
  };
  karyawan: {
    pengguna: { id: string; nama: string; username: string; fotoProfilId: string };
    jadwal: {
      id: string;
      tanggal: string;
      shiftNama: string;
      jamMasuk: string;
      jamPulang: string;
      status: string;
      lanjutan: boolean;
    } | null;
    absensi: DayView;
  }[];
}

type TeamFilter = 'semua' | 'hadir' | 'tidak' | 'izin' | 'libur';

function attendanceGroup(absensi: DayView): Exclude<TeamFilter, 'semua'> {
  if (absensi.hadir) return 'hadir';
  if (absensi.cuti || absensi.izin || absensi.sakit) return 'izin';
  if (absensi.hariKerja) return 'tidak';
  return 'libur';
}

export function TeamAttendancePage() {
  const { settings } = useAuth();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const zoneLabel = timezone === 'Asia/Jakarta' ? 'WIB' : timezone === 'Asia/Makassar' ? 'WITA' : 'WIT';
  const [data, setData] = useState<TeamToday | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<TeamFilter>('semua');

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await api<TeamToday>('attendance.team.today');
      setData(response);
    } catch (caught) {
      setError(errorText(caught, 'Kehadiran tim hari ini belum dapat dimuat.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refreshIfVisible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refreshIfVisible, 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [load]);

  const rows = useMemo(
    () => (data?.karyawan || []).filter((row) => filter === 'semua' || attendanceGroup(row.absensi) === filter),
    [data, filter],
  );
  const counts = useMemo(() => {
    const base = { semua: 0, hadir: 0, tidak: 0, izin: 0, libur: 0 };
    for (const row of data?.karyawan || []) {
      base.semua += 1;
      base[attendanceGroup(row.absensi)] += 1;
    }
    return base;
  }, [data]);

  const tabs: { key: TeamFilter; label: string }[] = [
    { key: 'semua', label: 'Semua' },
    { key: 'hadir', label: 'Masuk' },
    { key: 'tidak', label: 'Belum / tidak masuk' },
    { key: 'izin', label: 'Cuti / izin / sakit' },
    { key: 'libur', label: 'Tidak dijadwalkan' },
  ];
  const summary = data?.ringkasan;

  return (
    <div className="page-stack team-attendance-page">
      <PageHeader
        eyebrow="Terbuka untuk seluruh tim"
        title="Kehadiran hari ini"
        subtitle={data ? `${data.tanggalLengkap}${data.hariLibur ? ` · Hari libur: ${data.hariLibur}` : ''}` : 'Melihat siapa yang sudah masuk dan siapa yang belum.'}
        actions={
          <Button variant="outline" icon="refresh" loading={refreshing} onClick={() => void load(true)}>
            Segarkan
          </Button>
        }
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => void load()}>Coba lagi</button>
        </Alert>
      ) : null}

      {loading && !data ? (
        <div className="card"><Spinner label="Memuat kehadiran tim…" /></div>
      ) : data && summary ? (
        <>
          <div className="team-summary-grid">
            <div className="card team-summary-card is-green">
              <span className="team-summary-icon"><Icon name="checkCircle" size={23} /></span>
              <div><small>Sudah masuk</small><strong>{summary.hadir}</strong><span>dari {summary.totalKaryawanAktif} akun aktif</span></div>
            </div>
            <div className="card team-summary-card is-yellow">
              <span className="team-summary-icon"><Icon name="clock" size={23} /></span>
              <div><small>Belum masuk</small><strong>{counts.tidak}</strong><span>{summary.terlambat} orang terlambat hari ini</span></div>
            </div>
            <div className="card team-summary-card is-pink">
              <span className="team-summary-icon"><Icon name="calendar" size={23} /></span>
              <div><small>Cuti / izin / sakit</small><strong>{counts.izin}</strong><span>{summary.cuti} cuti · {summary.izin} izin · {summary.sakit} sakit</span></div>
            </div>
            <div className="card team-summary-card is-neutral">
              <span className="team-summary-icon"><Icon name="users" size={23} /></span>
              <div><small>Dijadwalkan hari ini</small><strong>{summary.dijadwalkan}</strong><span>Total jam kerja tim {formatMinutes(summary.totalMenitKerja || 0)}</span></div>
            </div>
          </div>

          <div className="card team-attendance-board">
            <div className="team-board-head">
              <div>
                <span className="eyebrow">Daftar kehadiran</span>
                <h2>Status tim hari ini</h2>
              </div>
              <span className="team-updated"><Icon name="refresh" size={13} /> Diperbarui {formatTime(data.waktuServer, timezone)} {zoneLabel}</span>
            </div>
            <div className="team-filter-tabs" role="tablist" aria-label="Filter kehadiran">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={cx('team-filter-tab', filter === tab.key && 'is-active')}
                  onClick={() => setFilter(tab.key)}
                  aria-pressed={filter === tab.key}
                >
                  {tab.label} <span>{counts[tab.key]}</span>
                </button>
              ))}
            </div>
            {rows.length === 0 ? (
              <EmptyState icon="users" title="Tidak ada karyawan pada kelompok ini" text="Coba pilih filter lain." />
            ) : (
              <div className="team-attendance-grid">
                {rows.map((row) => {
                  const { pengguna, jadwal, absensi } = row;
                  const isHadir = absensi.hadir;
                  const group = attendanceGroup(absensi);
                  return (
                    <article key={pengguna.id} className={cx('team-person-card', `is-${group}`)}>
                      <div className="team-person-head">
                        <Avatar
                          name={pengguna.nama}
                          size="lg"
                          photoUrl={pengguna.fotoProfilId ? `/api/file/${encodeURIComponent(pengguna.fotoProfilId)}` : undefined}
                        />
                        <div className="team-person-name">
                          <strong>{pengguna.nama}</strong>
                          <small>@{pengguna.username}</small>
                        </div>
                        <Badge tone={statusTone(absensi.status)}>{absensi.status}</Badge>
                      </div>
                      {jadwal ? (
                        <div className="team-person-shift">
                          <span><Icon name="calendar" size={14} />{jadwal.shiftNama}{jadwal.lanjutan ? ' · lanjutan kemarin' : ''}</span>
                          <strong>{jadwal.jamMasuk}–{jadwal.jamPulang}</strong>
                        </div>
                      ) : (
                        <div className="team-person-shift is-quiet"><span><Icon name="calendar" size={14} />{absensi.hariLibur ? `Libur · ${absensi.hariLibur}` : 'Tidak ada jadwal hari ini'}</span></div>
                      )}
                      {isHadir ? (
                        <div className="team-person-times">
                          <span><small>Masuk</small><strong>{formatTime(absensi.masukPada, timezone)}</strong></span>
                          <span><small>Pulang</small><strong>{absensi.pulangPada ? formatTime(absensi.pulangPada, timezone) : 'Belum pulang'}</strong></span>
                          <em>Jam kerja {formatMinutes(absensi.durasiMenit || 0)}</em>
                          {absensi.terlambat ? <em>Terlambat {absensi.menitTerlambat} m</em> : null}
                          {absensi.pulangPada ? <em className="is-done">Sudah pulang</em> : <em className="is-present">Masih di klinik</em>}
                        </div>
                      ) : group === 'izin' ? (
                        <div className="team-person-note"><Icon name="info" size={14} /> Tidak masuk dengan keterangan {absensi.status.toLowerCase()}.</div>
                      ) : group === 'tidak' ? (
                        <div className="team-person-note"><Icon name="clock" size={14} /> Belum ada absensi masuk hari ini.</div>
                      ) : (
                        <div className="team-person-note"><Icon name="calendar" size={14} /> Tidak dijadwalkan bekerja hari ini.</div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
