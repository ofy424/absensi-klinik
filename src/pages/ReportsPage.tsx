import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { MonthControls } from '../components/MonthControls';
import { Alert, Avatar, Badge, Button, EmptyState, PageHeader, Spinner, cx } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import { downloadReportExcel, downloadReportPdf } from '../lib/export';
import {
  formatDateLong,
  formatDateShort,
  formatMinutes,
  formatTime,
  statusTone,
} from '../lib/format';
import type { ReportOptionsResponse, ReportResponse } from '../types';

export function ReportsPage() {
  const { settings } = useAuth();
  const timezoneFallback = settings?.zonaWaktu || 'Asia/Jayapura';
  const [options, setOptions] = useState<ReportOptionsResponse | null>(null);
  const [bulan, setBulan] = useState('');
  const [userId, setUserId] = useState('semua');
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [optionsError, setOptionsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);

  useEffect(() => {
    let active = true;
    setOptionsError('');
    api<ReportOptionsResponse>('reports.options')
      .then((response) => {
        if (!active) return;
        setOptions(response);
        setBulan((current) => current || response.bulanSekarang);
      })
      .catch((caught) => {
        if (active) setOptionsError(errorText(caught, 'Pilihan laporan belum dapat dimuat.'));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const loadReport = useCallback(async (bulanValue: string, userValue: string) => {
    setLoading(true);
    setError('');
    try {
      const response = await api<ReportResponse>('reports.monthly', {
        bulan: bulanValue,
        userId: userValue,
      });
      setReport(response);
    } catch (caught) {
      setError(errorText(caught, 'Rekap bulanan belum dapat dimuat.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!bulan) return;
    void loadReport(bulan, userId);
  }, [bulan, userId, loadReport, reloadKey]);

  const runExport = async (kind: 'excel' | 'pdf') => {
    if (!report) return;
    setExporting(kind);
    setError('');
    try {
      if (kind === 'excel') downloadReportExcel(report);
      else downloadReportPdf(report);
    } catch (caught) {
      setError(errorText(caught, 'File laporan belum dapat dibuat.'));
    } finally {
      setExporting(null);
    }
  };

  const timezone = report?.zonaWaktu || timezoneFallback;
  const isSingle = (report?.karyawan.length || 0) === 1;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Pengawasan klinik"
        title="Laporan bulanan"
        subtitle="Rekap kehadiran per karyawan, lengkap dengan ekspor Excel dan PDF."
      />

      {optionsError ? (
        <Alert tone="error">
          {optionsError}{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi</button>
        </Alert>
      ) : null}

      <section className="report-filter card">
        <div className="report-filter-group">
          <label className="report-filter-label">Periode laporan</label>
          <MonthControls bulan={bulan || options?.bulanSekarang || '2026-01'} onChange={setBulan} label="Pilih bulan laporan" />
        </div>
        <div className="report-filter-group report-filter-employee">
          <label className="report-filter-label" htmlFor="report-employee">Karyawan</label>
          <select
            id="report-employee"
            className="input select"
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
          >
            <option value="semua">Semua karyawan</option>
            {(options?.karyawan || []).map((person) => (
              <option key={person.id} value={person.id}>{person.nama} (@{person.username})</option>
            ))}
          </select>
        </div>
        <div className="report-filter-actions">
          <Button
            variant="outline"
            icon="refresh"
            onClick={() => { if (bulan) void loadReport(bulan, userId); }}
            loading={loading}
          >
            Terapkan
          </Button>
        </div>
      </section>

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => { if (bulan) void loadReport(bulan, userId); }}>Coba lagi</button>
        </Alert>
      ) : null}

      {loading && !report ? (
        <div className="card"><Spinner label="Menyusun rekap bulanan…" /></div>
      ) : report ? (
        <>
          <section className="report-hero card">
            <div>
              <span className="eyebrow">Rekap {report.labelBulan}</span>
              <h2>{report.namaKlinik}</h2>
              <p>Data per {formatDateLong(report.perTanggal)} · zona waktu {report.zonaWaktu}</p>
            </div>
            <div className="report-export">
              <Button
                variant="outline"
                icon="download"
                loading={exporting === 'excel'}
                disabled={Boolean(exporting) || report.karyawan.length === 0}
                onClick={() => void runExport('excel')}
              >
                Unduh Excel
              </Button>
              <Button
                icon="download"
                loading={exporting === 'pdf'}
                disabled={Boolean(exporting) || report.karyawan.length === 0}
                onClick={() => void runExport('pdf')}
              >
                Unduh PDF
              </Button>
            </div>
          </section>

          {report.karyawan.length > 0 ? (
            <section className="work-hours-insight card">
              <span className="work-hours-insight-icon"><Icon name="clock" size={25} /></span>
              <div className="work-hours-insight-copy">
                <span className="eyebrow">Insight jam kerja · {report.labelBulan}</span>
                <h2>Total jam kerja bulan ini</h2>
                <p>Akumulasi seluruh karyawan dalam laporan ini. Dihitung dari jam masuk sampai pulang; absensi yang masih berjalan dihitung sampai sekarang, absensi tanpa jam pulang tidak dihitung.</p>
              </div>
              <strong className="work-hours-insight-value">{formatMinutes(report.totalMenitKerja || 0)}</strong>
            </section>
          ) : null}

          {report.karyawan.length === 0 ? (
            <div className="card">
              <EmptyState icon="chart" title="Belum ada data pada periode ini" text="Pilih bulan atau karyawan lain untuk melihat rekap." />
            </div>
          ) : (
            <>
              {!isSingle ? (
                <section className="card report-summary-card">
                  <div className="card-heading">
                    <div>
                      <span className="eyebrow">Ringkasan tim</span>
                      <h2>Perbandingan kehadiran</h2>
                    </div>
                    <span className="muted small">Klik baris di bawah untuk melihat rincian harian.</span>
                  </div>
                  <div className="table-wrap">
                    <table className="data-table report-table">
                      <thead>
                        <tr>
                          <th>Karyawan</th>
                          <th>Hari kerja</th>
                          <th>Hadir</th>
                          <th>Terlambat</th>
                          <th>Pulang awal</th>
                          <th>Lembur</th>
                          <th>Jam kerja</th>
                          <th>Cuti / izin / sakit</th>
                          <th>Alpa</th>
                          <th>Kehadiran</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.karyawan.map((employee) => {
                          const r = employee.ringkasan;
                          return (
                            <tr key={employee.id}>
                              <td>
                                <div className="table-person">
                                  <Avatar name={employee.nama} size="sm" />
                                  <div><strong>{employee.nama}</strong><small>@{employee.username}</small></div>
                                </div>
                              </td>
                              <td>{r.hariKerja}</td>
                              <td><strong>{r.hadir}</strong></td>
                              <td>{r.terlambat}× <small>{r.menitTerlambat ? `(${formatMinutes(r.menitTerlambat)})` : ''}</small></td>
                              <td>{r.pulangAwal}× <small>{r.menitPulangAwal ? `(${formatMinutes(r.menitPulangAwal)})` : ''}</small></td>
                              <td>{formatMinutes(r.menitLembur)}</td>
                              <td><strong>{formatMinutes(r.totalMenitKerja)}</strong></td>
                              <td>{r.cuti} / {r.izin} / {r.sakit}</td>
                              <td><span className={cx(r.alpa > 0 && 'text-danger')}>{r.alpa}</span></td>
                              <td>
                                <div className="rate-cell">
                                  <div className="rate-track"><span style={{ width: `${Math.max(0, Math.min(100, r.tingkatKehadiran))}%` }} /></div>
                                  <strong>{r.tingkatKehadiran}%</strong>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              <section className="report-details">
                {report.karyawan.map((employee) => {
                  const r = employee.ringkasan;
                  return (
                    <details key={employee.id} className="card report-employee" open={isSingle}>
                      <summary>
                        <div className="report-employee-title">
                          <Avatar name={employee.nama} />
                          <div>
                            <span className="eyebrow">Rincian harian</span>
                            <h3>{employee.nama} <small>@{employee.username}</small></h3>
                          </div>
                        </div>
                        <div className="report-employee-stats">
                          <span><strong>{r.tingkatKehadiran}%</strong><small>kehadiran</small></span>
                          <span><strong>{r.hadir}/{r.hariKerja}</strong><small>hadir</small></span>
                          <span><strong>{formatMinutes(r.totalMenitKerja)}</strong><small>jam kerja</small></span>
                          <span><strong>{r.terlambat}×</strong><small>terlambat</small></span>
                          <span><strong>{r.alpa}</strong><small>alpa</small></span>
                        </div>
                        <span className="report-chevron"><Icon name="chevronDown" size={20} /></span>
                      </summary>
                      <div className="report-employee-body">
                        <div className="report-mini-summary">
                          <Badge tone="green">Hadir {r.hadir}</Badge>
                          <Badge tone="yellow">Terlambat {r.menitTerlambat ? formatMinutes(r.menitTerlambat) : '0 menit'}</Badge>
                          <Badge tone="pink">Pulang awal {r.menitPulangAwal ? formatMinutes(r.menitPulangAwal) : '0 menit'}</Badge>
                          <Badge tone="green">Lembur {formatMinutes(r.menitLembur)}</Badge>
                          <Badge tone="green">Jam kerja {formatMinutes(r.totalMenitKerja)}</Badge>
                          <Badge tone="pink">Cuti {r.cuti}</Badge>
                          <Badge tone="blue">Izin {r.izin}</Badge>
                          <Badge tone="purple">Sakit {r.sakit}</Badge>
                          {r.tanpaPulang > 0 ? <Badge tone="red">Tanpa absen pulang {r.tanpaPulang}</Badge> : null}
                        </div>
                        <div className="table-wrap">
                          <table className="data-table report-daily-table">
                            <thead>
                              <tr>
                                <th>Tanggal</th>
                                <th>Shift</th>
                                <th>Rencana</th>
                                <th>Masuk</th>
                                <th>Pulang</th>
                                <th>Jam kerja</th>
                                <th>Status</th>
                                <th>Catatan</th>
                              </tr>
                            </thead>
                            <tbody>
                              {employee.hari.map((day) => (
                                <tr key={day.tanggal} className={cx(!day.terjadwal && !day.hariLibur && 'row-quiet')}>
                                  <td>
                                    <strong>{formatDateShort(day.tanggal)}</strong>
                                    <small>{day.namaHari}</small>
                                  </td>
                                  <td>{day.shiftNama || (day.hariLibur ? 'Hari libur' : '—')}</td>
                                  <td>{day.rencanaMasuk ? `${day.rencanaMasuk}–${day.rencanaPulang}` : '—'}</td>
                                  <td>{day.masukPada ? formatTime(day.masukPada, timezone) : '—'}</td>
                                  <td>{day.pulangPada ? formatTime(day.pulangPada, timezone) : '—'}</td>
                                  <td>{day.hadir ? formatMinutes(day.durasiMenit || 0) : '—'}</td>
                                  <td><Badge tone={statusTone(day.status)}>{day.status}</Badge></td>
                                  <td>{day.rincian.length ? day.rincian.join(' · ') : day.hariLibur || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </details>
                  );
                })}
              </section>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
