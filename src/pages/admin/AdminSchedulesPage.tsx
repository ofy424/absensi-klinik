import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../../components/Icon';
import { MonthControls } from '../../components/MonthControls';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Avatar,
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
import {
  addDaysToDate,
  formatDateLong,
  formatDateShort,
  monthInTimezone,
  monthLabel,
  todayInTimezone,
} from '../../lib/format';
import type { HolidayRow, ScheduleRow, SchedulesResponse, ShiftRow, User } from '../../types';

const WEEKDAYS = [
  { value: 1, label: 'Senin', short: 'Sen' },
  { value: 2, label: 'Selasa', short: 'Sel' },
  { value: 3, label: 'Rabu', short: 'Rab' },
  { value: 4, label: 'Kamis', short: 'Kam' },
  { value: 5, label: 'Jumat', short: 'Jum' },
  { value: 6, label: 'Sabtu', short: 'Sab' },
  { value: 0, label: 'Minggu', short: 'Min' },
];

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

function scheduleStatusLabel(status: string): string {
  if (status === 'kerja') return 'Kerja';
  if (status === 'cuti') return 'Cuti';
  if (status === 'izin') return 'Izin';
  return 'Sakit';
}

export function AdminSchedulesPage() {
  const { settings } = useAuth();
  const { showToast } = useToast();
  const timezone = settings?.zonaWaktu || 'Asia/Jayapura';
  const today = todayInTimezone(timezone);
  const [bulan, setBulan] = useState(monthInTimezone(timezone));
  const [data, setData] = useState<SchedulesResponse | null>(null);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [filterUser, setFilterUser] = useState('semua');
  const [selectedDate, setSelectedDate] = useState(today);

  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'single' | 'bulk'>('single');
  const [singleUserId, setSingleUserId] = useState('');
  const [singleTanggal, setSingleTanggal] = useState(today);
  const [bulkUsers, setBulkUsers] = useState<string[]>([]);
  const [bulkMulai, setBulkMulai] = useState(today);
  const [bulkSelesai, setBulkSelesai] = useState(today);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [shiftId, setShiftId] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [holidayOpen, setHolidayOpen] = useState(false);
  const [holidayTanggal, setHolidayTanggal] = useState(today);
  const [holidayNama, setHolidayNama] = useState('');
  const [holidayError, setHolidayError] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{ type: 'jadwal' | 'libur'; id: string; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const reload = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      api<SchedulesResponse>('schedules.list', { bulan, scope: 'all' }),
      api<{ pengguna: User[] }>('users.list'),
      api<{ shift: ShiftRow[] }>('shifts.list'),
    ])
      .then(([scheduleResponse, userResponse, shiftResponse]) => {
        if (!active) return;
        setData(scheduleResponse);
        setAllUsers(userResponse.pengguna);
        setShifts(shiftResponse.shift);
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, 'Data jadwal belum dapat dimuat.'));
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

  const activeUsers = useMemo(
    () =>
      allUsers
        .filter((user) => user.aktif && !user.peran.includes('admin') && !user.peran.includes('kepala'))
        .sort((a, b) => a.nama.localeCompare(b.nama, 'id')),
    [allUsers],
  );
  const activeShifts = useMemo(() => shifts.filter((shift) => shift.aktif), [shifts]);
  const userName = useCallback(
    (id: string) => allUsers.find((user) => user.id === id)?.nama || 'Karyawan',
    [allUsers],
  );
  const filteredSchedules = useMemo(
    () => (data?.jadwal || []).filter((row) => filterUser === 'semua' || row.userId === filterUser),
    [data, filterUser],
  );
  const rowsByDate = useMemo(() => {
    const map = new Map<string, ScheduleRow[]>();
    for (const row of filteredSchedules) {
      const list = map.get(row.tanggal) || [];
      list.push(row);
      map.set(row.tanggal, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.jamMasuk.localeCompare(b.jamMasuk));
    return map;
  }, [filteredSchedules]);
  const holidayByDate = useMemo(
    () => new Map((data?.hariLibur || []).map((holiday) => [holiday.tanggal, holiday])),
    [data],
  );
  const cells = useMemo(() => buildCalendar(bulan), [bulan]);
  const selectedRows = rowsByDate.get(selectedDate) || [];
  const selectedHoliday = holidayByDate.get(selectedDate) || null;

  const pickDate = (tanggal: string) => {
    setSelectedDate(tanggal);
    if (!tanggal.startsWith(bulan)) setBulan(tanggal.slice(0, 7));
  };

  const openAdd = (mode: 'single' | 'bulk', tanggal?: string) => {
    setAddMode(mode);
    const date = tanggal || (today.startsWith(bulan) ? today : `${bulan}-01`);
    setSingleUserId(activeUsers[0]?.id || '');
    setSingleTanggal(date);
    setBulkUsers([]);
    setBulkMulai(date);
    setBulkSelesai(date);
    setWeekdays([1, 2, 3, 4, 5]);
    setShiftId(activeShifts[0]?.id || '');
    setFormError('');
    setAddOpen(true);
  };

  const openHoliday = () => {
    setHolidayTanggal(selectedDate);
    setHolidayNama('');
    setHolidayError('');
    setHolidayOpen(true);
  };

  const toggleBulkUser = (id: string) => {
    setBulkUsers((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const toggleWeekday = (value: number) => {
    setWeekdays((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  };

  const submitAdd = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    if (!shiftId) {
      setFormError('Pilih shift terlebih dahulu.');
      return;
    }
    if (addMode === 'single') {
      if (!singleUserId) {
        setFormError('Pilih karyawan yang akan dijadwalkan.');
        return;
      }
      if (!singleTanggal) {
        setFormError('Pilih tanggal jadwal.');
        return;
      }
      setSaving(true);
      try {
        const response = await api<{ pesan: string }>('schedules.save', {
          userId: singleUserId,
          tanggal: singleTanggal,
          shiftId,
        });
        showToast(response.pesan);
        setAddOpen(false);
        setNotice('');
        if (singleTanggal.slice(0, 7) !== bulan) setBulan(singleTanggal.slice(0, 7));
        else reload();
      } catch (caught) {
        setFormError(errorText(caught, 'Jadwal belum dapat disimpan.'));
      } finally {
        setSaving(false);
      }
      return;
    }
    if (bulkUsers.length === 0) {
      setFormError('Pilih minimal satu karyawan.');
      return;
    }
    if (weekdays.length === 0) {
      setFormError('Pilih minimal satu hari dalam minggu.');
      return;
    }
    if (!bulkMulai || !bulkSelesai) {
      setFormError('Pilih tanggal mulai dan tanggal selesai.');
      return;
    }
    if (bulkSelesai < bulkMulai) {
      setFormError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }
    setSaving(true);
    try {
      const response = await api<{ pesan: string; dibuat: number; diperbarui: number; dilewati: unknown[] }>('schedules.bulk', {
        userIds: bulkUsers,
        shiftId,
        tanggalMulai: bulkMulai,
        tanggalSelesai: bulkSelesai,
        hariDalamMinggu: weekdays,
      });
      showToast(response.pesan);
      setNotice(response.pesan);
      setAddOpen(false);
      if (bulkMulai.slice(0, 7) !== bulan) setBulan(bulkMulai.slice(0, 7));
      else reload();
    } catch (caught) {
      setFormError(errorText(caught, 'Jadwal massal belum dapat diterapkan.'));
    } finally {
      setSaving(false);
    }
  };

  const submitHoliday = async (event: FormEvent) => {
    event.preventDefault();
    setHolidayError('');
    if (holidayNama.trim().length < 2) {
      setHolidayError('Nama hari libur minimal 2 karakter.');
      return;
    }
    setSavingHoliday(true);
    try {
      const response = await api<{ pesan: string }>('holidays.save', { tanggal: holidayTanggal, nama: holidayNama.trim() });
      showToast(response.pesan);
      setHolidayOpen(false);
      if (holidayTanggal.slice(0, 7) !== bulan) setBulan(holidayTanggal.slice(0, 7));
      else reload();
    } catch (caught) {
      setHolidayError(errorText(caught, 'Hari libur belum dapat disimpan.'));
    } finally {
      setSavingHoliday(false);
    }
  };

  const submitDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const action = confirmDelete.type === 'jadwal' ? 'schedules.delete' : 'holidays.delete';
      const response = await api<{ pesan: string }>(action, { id: confirmDelete.id });
      showToast(response.pesan);
      setConfirmDelete(null);
      reload();
    } catch (caught) {
      setDeleteError(errorText(caught, 'Data belum dapat dihapus.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Admin klinik · Penjadwalan"
        title="Atur jadwal"
        subtitle="Susun jadwal harian, mingguan, atau bulanan untuk seluruh karyawan."
        actions={
          <div className="page-head-button-group">
            <Button variant="outline" icon="plus" onClick={() => openAdd('single', selectedDate)}>Satu hari</Button>
            <Button icon="calendar" onClick={() => openAdd('bulk', selectedDate)}>Terapkan jadwal</Button>
          </div>
        }
      />

      {error ? (
        <Alert tone="error">
          {error}{' '}
          <button type="button" className="link-button" onClick={reload}>Coba lagi</button>
        </Alert>
      ) : null}
      {notice ? <Alert tone="info" title="Hasil penerapan jadwal">{notice}</Alert> : null}
      {activeShifts.length === 0 && !loading ? (
        <Alert tone="warning">Belum ada shift aktif. Tambahkan atau aktifkan shift di menu Shift kerja sebelum menyusun jadwal.</Alert>
      ) : null}

      <div className="schedule-toolbar card">
        <div className="schedule-toolbar-group">
          <span className="toolbar-label">Bulan</span>
          <MonthControls bulan={bulan} onChange={setBulan} label="Pilih bulan jadwal" />
        </div>
        <div className="schedule-toolbar-group schedule-filter-select">
          <label className="toolbar-label" htmlFor="schedule-user-filter">Tampilkan</label>
          <select id="schedule-user-filter" className="input select" value={filterUser} onChange={(event) => setFilterUser(event.target.value)}>
            <option value="semua">Semua karyawan</option>
            {allUsers.map((person) => <option key={person.id} value={person.id}>{person.nama}{person.aktif ? '' : ' (nonaktif)'}</option>)}
          </select>
        </div>
        <div className="schedule-toolbar-legend">
          <span><i className="legend-dot green" /> Kerja</span>
          <span><i className="legend-dot pink" /> Cuti/izin/sakit</span>
          <span><i className="legend-dot neutral" /> Libur</span>
        </div>
      </div>

      {loading && !data ? (
        <div className="card"><Spinner label="Memuat kalender jadwal…" /></div>
      ) : (
        <div className="schedule-layout admin-schedule-layout">
          <section className="card calendar-card">
            <div className="calendar-head">
              <div>
                <span className="eyebrow">Kalender semua karyawan</span>
                <h2>{monthLabel(bulan)}</h2>
              </div>
              <Button variant="ghost" size="sm" icon="calendar" onClick={() => { setBulan(today.slice(0, 7)); setSelectedDate(today); }}>Hari ini</Button>
            </div>
            <div className="calendar-weekdays" aria-hidden="true">
              {CALENDAR_DAYS.map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="calendar-grid admin-calendar">
              {cells.map(({ tanggal, inMonth }) => {
                const rows = rowsByDate.get(tanggal) || [];
                const holiday = holidayByDate.get(tanggal);
                const dayNumber = Number(tanggal.slice(8, 10));
                return (
                  <button
                    key={tanggal}
                    type="button"
                    className={cx('calendar-day', !inMonth && 'is-outside', tanggal === today && 'is-today', tanggal === selectedDate && 'is-selected')}
                    onClick={() => pickDate(tanggal)}
                    aria-pressed={tanggal === selectedDate}
                    aria-label={`${formatDateLong(tanggal)}, ${holiday ? holiday.nama : `${rows.length} jadwal`}`}
                  >
                    <span className="cal-day-number">{dayNumber}</span>
                    {holiday ? <span className="cal-event cal-holiday">Libur</span> : null}
                    {rows.slice(0, 2).map((row) => (
                      <span key={row.id} className={cx('cal-person', `person-${row.status}`)}>
                        {userName(row.userId).split(/\s+/)[0]} · {row.status === 'kerja' ? row.shiftNama : scheduleStatusLabel(row.status)}
                      </span>
                    ))}
                    {rows.length > 2 ? <span className="cal-more">+{rows.length - 2} lainnya</span> : null}
                  </button>
                );
              })}
            </div>
          </section>

          <aside className="card schedule-detail admin-day-detail">
            <div className="admin-day-detail-head">
              <div>
                <span className="eyebrow">Jadwal tanggal terpilih</span>
                <h2>{formatDateLong(selectedDate)}</h2>
              </div>
              <Button variant="outline" size="sm" icon="plus" onClick={() => openAdd('single', selectedDate)} disabled={activeShifts.length === 0}>Tambah</Button>
            </div>
            {selectedHoliday ? <Alert tone="info">Hari libur: {selectedHoliday.nama}. Jadwal tidak dapat ditambahkan pada tanggal ini.</Alert> : null}
            {selectedRows.length === 0 ? (
              <EmptyState icon="calendar" title="Belum ada jadwal" text={selectedHoliday ? 'Tanggal ini hari libur.' : 'Belum ada karyawan yang dijadwalkan pada tanggal ini.'} />
            ) : (
              <div className="admin-day-list">
                {selectedRows.map((row) => {
                  const editable = row.status === 'kerja' && row.tanggal >= today;
                  return (
                    <div key={row.id} className="admin-day-row">
                      <Avatar name={userName(row.userId)} size="sm" />
                      <div className="admin-day-copy">
                        <strong>{userName(row.userId)}</strong>
                        <span>{row.shiftNama} · {row.jamMasuk}–{row.jamPulang}</span>
                      </div>
                      <Badge tone={row.status === 'kerja' ? 'green' : row.status === 'cuti' ? 'pink' : row.status === 'izin' ? 'blue' : 'purple'}>{scheduleStatusLabel(row.status)}</Badge>
                      {editable ? (
                        <button type="button" className="icon-btn subtle" aria-label={`Hapus jadwal ${userName(row.userId)}`} onClick={() => { setConfirmDelete({ type: 'jadwal', id: row.id, label: `${userName(row.userId)} · ${formatDateShort(row.tanggal)} · ${row.shiftNama}` }); setDeleteError(''); }}>
                          <Icon name="trash" size={17} />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="admin-day-note">
              <Icon name="info" size={15} />
              <span>Jadwal yang sudah memiliki absensi atau terkait pengajuan tidak dapat dihapus. Jadwal cuti/izin/sakit dikelola lewat persetujuan.</span>
            </div>
          </aside>
        </div>
      )}

      <section className="card holiday-card">
        <div className="card-heading">
          <div>
            <span className="eyebrow">Hari libur · {monthLabel(bulan)}</span>
            <h2>Hari libur klinik</h2>
            <p>Hari libur tidak dihitung alpa dan tidak dapat dijadwalkan.</p>
          </div>
          <Button variant="outline" size="sm" icon="plus" onClick={openHoliday}>Tambah hari libur</Button>
        </div>
        {(data?.hariLibur || []).length === 0 ? (
          <p className="muted">Belum ada hari libur pada bulan ini.</p>
        ) : (
          <div className="holiday-list">
            {(data?.hariLibur || []).map((holiday: HolidayRow) => (
              <div key={holiday.id} className="holiday-row">
                <span className="holiday-date"><strong>{Number(holiday.tanggal.slice(8, 10))}</strong><small>{formatDateShort(holiday.tanggal)}</small></span>
                <div><strong>{holiday.nama}</strong><span>{formatDateLong(holiday.tanggal)}</span></div>
                <button type="button" className="icon-btn subtle" aria-label={`Hapus hari libur ${holiday.nama}`} onClick={() => { setConfirmDelete({ type: 'libur', id: holiday.id, label: `${holiday.nama} · ${formatDateLong(holiday.tanggal)}` }); setDeleteError(''); }}>
                  <Icon name="trash" size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={addOpen}
        onClose={() => { if (!saving) setAddOpen(false); }}
        title="Tambah jadwal"
        subtitle="Pilih satu hari, atau terapkan pola mingguan/bulanan ke beberapa karyawan sekaligus."
        size="lg"
      >
        <form className="form-stack" onSubmit={submitAdd} noValidate>
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <div className="segmented">
            <button type="button" role="tab" aria-selected={addMode === 'single'} className={cx('segment', addMode === 'single' && 'is-active')} onClick={() => setAddMode('single')}>Satu hari</button>
            <button type="button" role="tab" aria-selected={addMode === 'bulk'} className={cx('segment', addMode === 'bulk' && 'is-active')} onClick={() => setAddMode('bulk')}>Rentang / mingguan</button>
          </div>
          <Field label="Shift" htmlFor="add-shift" required hint="Jam dan toleransi diambil dari shift saat jadwal diterapkan.">
            <select id="add-shift" className="input select" value={shiftId} onChange={(event) => setShiftId(event.target.value)} disabled={saving}>
              <option value="">Pilih shift…</option>
              {activeShifts.map((shift) => <option key={shift.id} value={shift.id}>{shift.nama} ({shift.jamMasuk}–{shift.jamPulang}) · toleransi {shift.toleransiTerlambat} m</option>)}
            </select>
          </Field>
          {addMode === 'single' ? (
            <div className="form-grid">
              <Field label="Karyawan" htmlFor="add-user" required>
                <select id="add-user" className="input select" value={singleUserId} onChange={(event) => setSingleUserId(event.target.value)} disabled={saving}>
                  <option value="">Pilih karyawan…</option>
                  {activeUsers.map((person) => <option key={person.id} value={person.id}>{person.nama}</option>)}
                </select>
              </Field>
              <Field label="Tanggal" htmlFor="add-date" required>
                <input id="add-date" className="input" type="date" value={singleTanggal} onChange={(event) => setSingleTanggal(event.target.value)} disabled={saving} />
              </Field>
            </div>
          ) : (
            <>
              <div className="field">
                <span className="field-label">Karyawan <span className="field-required">*</span></span>
                <div className="employee-checks">
                  {activeUsers.map((person) => (
                    <label key={person.id} className={cx('employee-check', bulkUsers.includes(person.id) && 'is-checked')}>
                      <input type="checkbox" checked={bulkUsers.includes(person.id)} onChange={() => toggleBulkUser(person.id)} disabled={saving} />
                      <span>{person.nama}</span>
                    </label>
                  ))}
                  {activeUsers.length === 0 ? <span className="muted">Belum ada karyawan aktif.</span> : null}
                </div>
                {activeUsers.length > 1 ? (
                  <div className="check-helper">
                    <button type="button" className="link-button" onClick={() => setBulkUsers(activeUsers.map((person) => person.id))}>Pilih semua</button>
                    <button type="button" className="link-button" onClick={() => setBulkUsers([])}>Kosongkan</button>
                  </div>
                ) : null}
              </div>
              <div className="form-grid">
                <Field label="Tanggal mulai" htmlFor="bulk-start" required>
                  <input id="bulk-start" className="input" type="date" value={bulkMulai} onChange={(event) => setBulkMulai(event.target.value)} disabled={saving} />
                </Field>
                <Field label="Tanggal selesai" htmlFor="bulk-end" required hint="Maksimal 62 hari per penerapan.">
                  <input id="bulk-end" className="input" type="date" value={bulkSelesai} min={bulkMulai || undefined} onChange={(event) => setBulkSelesai(event.target.value)} disabled={saving} />
                </Field>
              </div>
              <div className="field">
                <span className="field-label">Hari yang dijadwalkan <span className="field-required">*</span></span>
                <div className="weekday-checks">
                  {WEEKDAYS.map((day) => (
                    <button
                      key={day.value}
                      type="button"
                      className={cx('weekday-toggle', weekdays.includes(day.value) && 'is-active')}
                      aria-pressed={weekdays.includes(day.value)}
                      onClick={() => toggleWeekday(day.value)}
                      disabled={saving}
                    >
                      {day.short}
                    </button>
                  ))}
                </div>
                <div className="field-hint">Hari libur, jadwal yang sudah ada absensinya, dan pengajuan yang belum diputuskan akan dilewati serta dilaporkan.</div>
              </div>
            </>
          )}
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={saving}>Batal</Button>
            <Button type="submit" icon="save" loading={saving} disabled={activeShifts.length === 0}>{addMode === 'single' ? 'Simpan jadwal' : 'Terapkan jadwal'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={holidayOpen}
        onClose={() => { if (!savingHoliday) setHolidayOpen(false); }}
        title="Tambah hari libur"
        subtitle="Hari libur berlaku untuk seluruh karyawan dan tidak dihitung alpa."
        size="sm"
      >
        <form className="form-stack" onSubmit={submitHoliday} noValidate>
          {holidayError ? <Alert tone="error">{holidayError}</Alert> : null}
          <Field label="Tanggal" htmlFor="holiday-date" required>
            <input id="holiday-date" className="input" type="date" value={holidayTanggal} onChange={(event) => setHolidayTanggal(event.target.value)} disabled={savingHoliday} />
          </Field>
          <Field label="Nama hari libur" htmlFor="holiday-name" required>
            <input id="holiday-name" className="input" value={holidayNama} onChange={(event) => setHolidayNama(event.target.value)} maxLength={80} placeholder="Contoh: Hari Raya Idulfitri" disabled={savingHoliday} />
          </Field>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setHolidayOpen(false)} disabled={savingHoliday}>Batal</Button>
            <Button type="submit" icon="save" loading={savingHoliday}>Simpan hari libur</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(confirmDelete)}
        onClose={() => { if (!deleting) setConfirmDelete(null); }}
        title={confirmDelete?.type === 'jadwal' ? 'Hapus jadwal?' : 'Hapus hari libur?'}
        subtitle={confirmDelete?.label}
        size="sm"
      >
        <div className="form-stack">
          {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}
          <p>{confirmDelete?.type === 'jadwal' ? 'Jadwal akan dihapus dari kalender karyawan. Tindakan ini tidak dapat dibatalkan. Jadwal yang sudah memiliki absensi atau pengajuan aktif akan ditolak server.' : 'Menghapus hari libur akan menjadikan tanggal tersebut sebagai hari biasa. Pastikan tidak ada jadwal yang bergantung padanya.'}</p>
          <div className="modal-actions">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)} disabled={deleting}>Batal</Button>
            <Button variant="danger" icon="trash" loading={deleting} onClick={() => void submitDelete()}>Ya, hapus</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
