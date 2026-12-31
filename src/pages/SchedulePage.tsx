import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { MonthControls } from '../components/MonthControls';
import { Alert, Badge, Button, cx, PageHeader, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { api, errorText } from '../lib/api';
import {
  addDaysToDate,
  formatDateLong,
  monthInTimezone,
  monthLabel,
  statusTone,
  todayInTimezone,
} from '../lib/format';
import type { ScheduleRow, SchedulesResponse } from '../types';

const CALENDAR_DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function buildCalendar(bulan: string): { tanggal: string; inMonth: boolean }[] {
  const [year, month] = bulan.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1, 12));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
  const start = addDaysToDate(`${bulan}-01`, -offset);
  return Array.from({ length: totalCells }, (_, index) => {
    const tanggal = addDaysToDate(start, index);
    return { tanggal, inMonth: tanggal.startsWith(bulan) };
  });
}

function scheduleNote(row: ScheduleRow): string {
  if (row.status === 'cuti') return 'Cuti';
  if (row.status === 'izin') return 'Izin';
  if (row.status === 'sakit') return 'Sakit';
  return row.shiftNama;
}

export function SchedulePage() {
  const { settings } = useAuth();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const today = todayInTimezone(timezone);
  const [bulan, setBulan] = useState(monthInTimezone(timezone));
  const [data, setData] = useState<SchedulesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedDate, setSelectedDate] = useState(today);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api<SchedulesResponse>('schedules.list', { bulan, scope: 'mine' })
      .then((response) => {
        if (!active) return;
        setData(response);
      })
      .catch((caught) => {
        if (!active) return;
        setError(errorText(caught, 'Jadwal belum dapat dimuat.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bulan, reloadKey]);

  useEffect(() => {
    if (today.startsWith(bulan)) setSelectedDate(today);
    else setSelectedDate(`${bulan}-01`);
  }, [bulan, today]);

  const cells = useMemo(() => buildCalendar(bulan), [bulan]);
  const rowsByDate = useMemo(() => {
    const map = new Map<string, ScheduleRow[]>();
    for (const row of data?.jadwal || []) {
      const list = map.get(row.tanggal) || [];
      list.push(row);
      map.set(row.tanggal, list);
    }
    return map;
  }, [data]);
  const holidayByDate = useMemo(
    () => new Map((data?.hariLibur || []).map((holiday) => [holiday.tanggal, holiday])),
    [data],
  );
  const selectedRows = rowsByDate.get(selectedDate) || [];
  const selectedHoliday = holidayByDate.get(selectedDate);
  const selectedInMonth = selectedDate.startsWith(bulan);
  const showLoading = loading && !data;

  const pickDate = (tanggal: string) => {
    setSelectedDate(tanggal);
    if (!tanggal.startsWith(bulan)) setBulan(tanggal.slice(0, 7));
  };

  const goToday = () => {
    setBulan(today.slice(0, 7));
    setSelectedDate(today);
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Jadwal kerja"
        title="Jadwal saya"
        subtitle="Lihat shift, perubahan jadwal, cuti, dan hari libur dalam satu kalender."
        actions={<MonthControls bulan={bulan} onChange={setBulan} label="Pilih bulan jadwal" />}
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={() => setReloadKey((value) => value + 1)}>Coba lagi</button>
        </Alert>
      ) : null}

      {showLoading ? (
        <div className="card"><Spinner label="Memuat jadwal…" /></div>
      ) : (
        <div className="schedule-layout">
          <section className="card calendar-card">
            <div className="calendar-head">
              <div>
                <span className="eyebrow">Kalender bulanan</span>
                <h2>{monthLabel(bulan)}</h2>
              </div>
              <Button variant="ghost" size="sm" icon="calendar" onClick={goToday}>Hari ini</Button>
            </div>
            <div className="calendar-weekdays" aria-hidden="true">
              {CALENDAR_DAYS.map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="calendar-grid">
              {cells.map(({ tanggal, inMonth }) => {
                const rows = rowsByDate.get(tanggal) || [];
                const holiday = holidayByDate.get(tanggal);
                const isToday = tanggal === today;
                const isSelected = tanggal === selectedDate;
                const first = rows[0];
                const dayNumber = Number(tanggal.slice(8, 10));
                return (
                  <button
                    key={tanggal}
                    type="button"
                    className={cx(
                      'calendar-day',
                      !inMonth && 'is-outside',
                      isToday && 'is-today',
                      isSelected && 'is-selected',
                    )}
                    onClick={() => pickDate(tanggal)}
                    aria-label={`${formatDateLong(tanggal)}${first ? `, ${scheduleNote(first)}` : holiday ? `, ${holiday.nama}` : ''}`}
                    aria-pressed={isSelected}
                  >
                    <span className="cal-day-number">{dayNumber}</span>
                    {holiday ? <span className="cal-event cal-holiday">Libur</span> : null}
                    {first && !holiday ? (
                      <span className={cx('cal-event', first.status === 'cuti' ? 'cal-excused' : first.status === 'kerja' ? 'cal-work' : 'cal-excused-other')}>
                        {first.status === 'kerja' ? `${first.shiftNama} · ${first.jamMasuk}` : scheduleNote(first)}
                      </span>
                    ) : null}
                    {rows.length > 1 ? <span className="cal-more">+{rows.length - 1}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="calendar-legend">
              <span><i className="legend-dot green" /> Shift kerja</span>
              <span><i className="legend-dot pink" /> Cuti / izin / sakit</span>
              <span><i className="legend-dot neutral" /> Hari libur</span>
            </div>
          </section>

          <aside className="card schedule-detail">
            <span className="eyebrow">Rincian tanggal</span>
            <h2>{formatDateLong(selectedDate)}</h2>
            {!selectedInMonth ? (
              <p className="muted">Tanggal ini berada di luar bulan yang sedang ditampilkan.</p>
            ) : null}
            {selectedRows.length === 0 ? (
              <div className="schedule-empty">
                <div className="schedule-empty-icon">
                  <Icon name={selectedHoliday ? 'sparkles' : 'calendar'} size={26} />
                </div>
                <strong>{selectedHoliday ? selectedHoliday.nama : 'Tidak ada jadwal'}</strong>
                <p>
                  {selectedHoliday
                    ? 'Hari libur klinik. Tidak ada kewajiban absen pada tanggal ini.'
                    : 'Anda tidak dijadwalkan bekerja pada tanggal ini.'}
                </p>
              </div>
            ) : (
              <div className="schedule-detail-list">
                {selectedRows.map((row) => (
                  <div key={row.id} className="schedule-detail-item">
                    <div className="schedule-detail-top">
                      <strong>{row.shiftNama}</strong>
                      <Badge tone={statusTone(row.status === 'kerja' ? 'Hadir' : row.status)}>{scheduleNote(row)}</Badge>
                    </div>
                    <div className="schedule-detail-time">
                      <span>{row.jamMasuk}</span>
                      <Icon name="arrowRight" size={17} />
                      <span>{row.jamPulang}</span>
                    </div>
                    <div className="schedule-detail-meta">
                      <span><Icon name="info" size={15} /> Toleransi terlambat {row.toleransiTerlambat} menit</span>
                    </div>
                    {row.status !== 'kerja' ? (
                      <p className="schedule-status-note">
                        Jadwal ini diperbarui otomatis dari pengajuan yang disetujui.
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
            {selectedHoliday && selectedRows.length > 0 ? (
              <Alert tone="info">Tanggal ini juga ditandai sebagai hari libur: {selectedHoliday.nama}.</Alert>
            ) : null}
            <div className="schedule-detail-foot">
              <Icon name="shield" size={15} />
              <span>Perubahan jadwal hanya dapat dilakukan Admin. Hubungi Admin bila ada kekeliruan.</span>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
