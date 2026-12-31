// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handlePagesRequest, type Env } from '../functions/_shared/handler';

const env: Env = {
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/deployment-uji/exec',
  APP_SHARED_SECRET: 'rahasia-uji-yang-panjang',
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function postRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://absensi-klinik.test/api', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://absensi-klinik.test',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare Pages Function /api — perantara rahasia Apps Script', () => {
  it('mengembalikan 503 bila environment variable belum diatur', async () => {
    const response = await handlePagesRequest(postRequest({ action: 'auth.me' }), { APPS_SCRIPT_URL: '', APP_SHARED_SECRET: '' }, []);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('SERVER_BELUM_SIAP');
  });

  it('menyisipkan kunci rahasia dan sesi dari cookie, lalu menyembunyikan token sesi dari browser', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      jsonResponse({
        ok: true,
        data: { user: { id: 'usr_1', nama: 'Siti' }, settings: { zonaWaktu: 'Asia/Jakarta' } },
        session: { token: 'token-sesi-rahasia', expiresAt: Date.now() + 3_600_000 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const response = await handlePagesRequest(
      postRequest(
        { action: 'auth.login', payload: { username: 'siti', pin: '246810' } },
        { Cookie: 'ams_session=token-lama-dari-browser' },
      ),
      env,
      [],
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.data.user.nama).toBe('Siti');
    expect(JSON.stringify(body)).not.toContain('token-sesi-rahasia');
    expect(body.session).toBeUndefined();
    const cookie = response.headers.get('Set-Cookie') || '';
    expect(cookie).toContain('ams_session=token-sesi-rahasia');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('Path=/');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(env.APPS_SCRIPT_URL);
    expect(init.method).toBe('POST');
    const forwarded = JSON.parse(String(init.body));
    expect(forwarded).toMatchObject({
      secret: env.APP_SHARED_SECRET,
      action: 'auth.login',
      payload: { username: 'siti', pin: '246810' },
      sessionToken: 'token-lama-dari-browser',
    });
  });

  it('menghapus cookie saat logout berhasil', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: true, data: { pesan: 'keluar' }, session: null })));
    const response = await handlePagesRequest(postRequest({ action: 'auth.logout' }, { Cookie: 'ams_session=abc' }), env, []);
    expect(response.status).toBe(200);
    expect(response.headers.get('Set-Cookie')).toContain('ams_session=;');
    expect(response.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('memetakan sesi kedaluwarsa menjadi HTTP 401 tanpa membocorkan detail upstream', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: false, error: { code: 'SESI_BERAKHIR', message: 'Sesi Anda telah berakhir.' } })));
    const response = await handlePagesRequest(postRequest({ action: 'attendance.home' }), env, []);
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, error: { code: 'SESI_BERAKHIR', message: 'Sesi Anda telah berakhir.' } });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('menolak POST lintas situs sebelum meneruskan ke Apps Script', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = postRequest({ action: 'auth.me' }, { Origin: 'https://jahat.example' });
    const response = await handlePagesRequest(request, env, []);
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('menolak body yang terlalu besar dan JSON yang tidak valid', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const huge = postRequest({ action: 'auth.me' }, { 'Content-Length': '6000000' });
    const hugeResponse = await handlePagesRequest(huge, env, []);
    expect(hugeResponse.status).toBe(413);
    const bad =     new Request('https://absensi-klinik.test/api', {
      method: 'POST',
      headers: { Origin: 'https://absensi-klinik.test', 'Content-Type': 'application/json' },
      body: '{bukan-json',
    });
    const badResponse = await handlePagesRequest(bad, env, []);
    expect(badResponse.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mengembalikan 502 yang ramah bila Apps Script tidak dapat dijangkau', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`jaringan putus ${env.APP_SHARED_SECRET}`); }));
    const response = await handlePagesRequest(postRequest({ action: 'auth.me' }), env, []);
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error.code).toBe('APPS_SCRIPT_TIDAK_TERJANGKAU');
    expect(JSON.stringify(body)).not.toContain(env.APP_SHARED_SECRET);
  });

  it('meneruskan unduhan file terautentikasi dengan header aman', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      ok: true,
      data: { file: { name: 'surat izin.pdf', mime: 'application/pdf', base64: Buffer.from('%PDF-1.4 isi surat').toString('base64') } },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const request =     new Request('https://absensi-klinik.test/api/file/file_1234', {
      method: 'GET',
      headers: { Cookie: 'ams_session=sesi-uji' },
    });
    const response = await handlePagesRequest(request, env, ['file', 'file_1234']);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(response.headers.get('Content-Disposition')).toContain("inline; filename*=UTF-8''surat%20izin.pdf");
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(await response.text()).toBe('%PDF-1.4 isi surat');
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const forwarded = JSON.parse(String(init.body));
    expect(forwarded).toMatchObject({
      action: 'files.get',
      payload: { id: 'file_1234' },
      sessionToken: 'sesi-uji',
      secret: env.APP_SHARED_SECRET,
    });
  });

  it('menolak ID file tidak valid dan mengembalikan 404 untuk rute tak dikenal', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const invalid = await handlePagesRequest(
      new Request('https://absensi-klinik.test/api/file/..%2Fjahat', { method: 'GET' }),
      env,
      ['file', '../jahat'],
    );
    expect(invalid.status).toBe(404);
    const unknown = await handlePagesRequest(
      new Request('https://absensi-klinik.test/api/lain', { method: 'GET' }),
      env,
      ['lain'],
    );
    expect(unknown.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('menolak metode HTTP yang tidak didukung', async () => {
    const response = await handlePagesRequest(
      new Request('https://absensi-klinik.test/api', { method: 'DELETE' }),
      env,
      [],
    );
    expect(response.status).toBe(405);
  });
});
