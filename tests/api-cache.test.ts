import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function response(data: unknown): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('cache bacaan API di browser', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('menggabungkan bacaan bersamaan dan memakai hasil selama 20 detik', async () => {
    const fetchMock = vi.fn(async () => response({ pengguna: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    const [first, second] = await Promise.all([
      api<{ pengguna: unknown[] }>('users.list'),
      api<{ pengguna: unknown[] }>('users.list'),
    ]);
    const third = await api<{ pengguna: unknown[] }>('users.list');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(third).toEqual(first);

    vi.advanceTimersByTime(20_001);
    await api('users.list');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('mengosongkan cache bacaan setelah operasi tulis', async () => {
    const fetchMock = vi.fn(async () => response({ pesan: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    await api('users.list');
    await api('users.list');
    await api('users.update', { id: 'usr_1', nama: 'Baru' });
    await api('users.list');

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('mengisolasi nilai cache dari mutasi objek oleh pemanggil', async () => {
    const fetchMock = vi.fn(async () => response({ pengguna: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    const first = await api<{ pengguna: unknown[] }>('users.list');
    first.pengguna.push({ id: 'local-only' });
    const second = await api<{ pengguna: unknown[] }>('users.list');

    expect(second.pengguna).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tidak menyimpan hasil auth.me agar status sesi selalu diverifikasi', async () => {
    const fetchMock = vi.fn(async () => response({ user: { id: 'usr_1' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { api } = await import('../src/lib/api');

    await api('auth.me');
    await api('auth.me');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
