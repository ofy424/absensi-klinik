// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('simulasi lokal GitHub Pages', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/?demo=1');
    vi.resetModules();
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('menyediakan login Admin dan karyawan serta menyimpan akun contoh lokal', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    await api('auth.login', { username: 'admin.demo', pin: '123456' });
    const result = await api<{ pengguna: { username: string; nama: string }[] }>('users.list');

    expect(result.pengguna).toEqual(expect.arrayContaining([
      expect.objectContaining({ username: 'admin.demo', nama: 'Admin Demo' }),
      expect.objectContaining({ username: 'karyawan.demo', nama: 'Siti Rahma' }),
    ]));
    expect(localStorage.getItem('absensi-klinik:demo-state:v1')).toContain('Siti Rahma');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('menerima login karyawan dan tetap mengisolasi aksi yang tidak tersedia dari jaringan', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    const login = await api<{ user: { username: string; peran: string[] } }>('auth.login', {
      username: 'karyawan.demo',
      pin: '123456',
    });
    const session = await api<{ user: { username: string } }>('auth.me');

    expect(login.user).toMatchObject({ username: 'karyawan.demo', peran: [] });
    expect(session.user.username).toBe('karyawan.demo');
    await expect(api('production-only.action')).rejects.toThrow('Tidak ada permintaan yang dikirim ke server.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('menyimpan perubahan shift, jadwal, dan lokasi lokal serta menolak aksi demo yang belum didukung', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');
    await api('auth.login', { username: 'admin.demo', pin: '123456' });

    const savedShift = await api<{ shift: { id: string } }>('shifts.save', {
      nama: 'Malam',
      jamMasuk: '20:00',
      jamPulang: '06:00',
      toleransiTerlambat: 5,
      aktif: true,
    });
    const shiftList = await api<{ shift: { id: string; nama: string }[] }>('shifts.list');
    expect(shiftList.shift).toContainEqual(expect.objectContaining({ id: savedShift.shift.id, nama: 'Malam' }));

    await api('locations.save', {
      id: 'demo-lokasi-1',
      nama: 'Klinik Demo Barat',
      alamat: 'Jl. Contoh 1',
      lintang: -6.2,
      bujur: 106.8,
      radiusMeter: 150,
      aktif: true,
    });
    const locationList = await api<{ lokasi: { id: string; nama: string }[] }>('locations.list');
    expect(locationList.lokasi).toContainEqual(expect.objectContaining({ id: 'demo-lokasi-1', nama: 'Klinik Demo Barat' }));

    await api('schedules.save', {
      userId: 'demo-karyawan-1',
      tanggal: '2099-01-05',
      shiftId: savedShift.shift.id,
    });
    const scheduleList = await api<{ jadwal: { tanggal: string; shiftNama: string }[] }>('schedules.list', {
      bulan: '2099-01',
      scope: 'all',
    });
    expect(scheduleList.jadwal).toContainEqual(expect.objectContaining({ tanggal: '2099-01-05', shiftNama: 'Malam' }));
    const bulkResult = await api<{ dibuat: number; diperbarui: number }>('schedules.bulk', {
      userIds: ['demo-karyawan-1'],
      shiftId: 'shift-sore',
      tanggalMulai: '2099-01-05',
      tanggalSelesai: '2099-01-09',
      hariDalamMinggu: [1, 3],
    });
    expect(bulkResult).toMatchObject({ dibuat: 1, diperbarui: 1 });
    expect((await api<{ jadwal: { tanggal: string; shiftNama: string }[] }>('schedules.list', {
      bulan: '2099-01',
      scope: 'all',
    })).jadwal).toEqual(expect.arrayContaining([
      expect.objectContaining({ tanggal: '2099-01-05', shiftNama: 'Sore' }),
      expect.objectContaining({ tanggal: '2099-01-07', shiftNama: 'Sore' }),
    ]));

    await expect(api('attendance.admin.save')).rejects.toThrow('belum ada perubahan yang disimpan');
    await expect(api('qr.print.create')).rejects.toThrow('belum ada perubahan yang disimpan');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
