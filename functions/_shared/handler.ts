export interface Env {
  APPS_SCRIPT_URL: string;
  APP_SHARED_SECRET: string;
}

const SESSION_COOKIE = 'ams_session';
const MAX_BODY_BYTES = 5_000_000;
const UPSTREAM_TIMEOUT_MS = 35_000;

interface ActionEnvelope {
  action?: unknown;
  payload?: unknown;
}

interface UpstreamError {
  code?: unknown;
  message?: unknown;
  fields?: unknown;
}

interface UpstreamResponse {
  ok?: unknown;
  data?: unknown;
  error?: UpstreamError;
  session?: { token?: unknown; expiresAt?: unknown } | null;
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function errorEnvelope(code: string, message: string, status: number): Response {
  return json({ ok: false, error: { code, message } }, status);
}

function parseCookies(header: string | null): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) cookies.set(name, value);
  }
  return cookies;
}

function sessionCookie(token: string, expiresAt: number, requestUrl: URL): string {
  const maxAge = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
  const secure = requestUrl.protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function clearedSessionCookie(requestUrl: URL): string {
  const secure = requestUrl.protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function routeSegments(path: unknown): string[] {
  if (Array.isArray(path)) return path.map(String).filter(Boolean);
  if (typeof path === 'string') return path.split('/').filter(Boolean);
  return [];
}

function sameOriginPost(request: Request, url: URL): boolean {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return false;
  const site = request.headers.get('Sec-Fetch-Site');
  if (site === 'cross-site') return false;
  return true;
}

function timeoutSignal(): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  return controller.signal;
}

async function callAppsScript(
  env: Env,
  body: Record<string, unknown>,
): Promise<{ status: number; data: UpstreamResponse | null }> {
  const upstream = await fetch(env.APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'follow',
    signal: timeoutSignal(),
  });
  let data: UpstreamResponse | null = null;
  try {
    data = (await upstream.json()) as UpstreamResponse;
  } catch {
    data = null;
  }
  return { status: upstream.status, data };
}

function appErrorStatus(error: UpstreamError): number {
  if (error.code === 'SESI_BERAKHIR') return 401;
  if (error.code === 'AKSES_DITOLAK' || error.code === 'PIN_WAJIB_DIGANTI') return 403;
  if (error.code === 'SIBUK') return 409;
  return 200;
}

function appendSetCookie(headers: Headers, cookie: string): void {
  headers.append('Set-Cookie', cookie);
}

async function handleApiPost(request: Request, env: Env, url: URL): Promise<Response> {
  if (!sameOriginPost(request, url)) {
    return errorEnvelope('ASAL_TIDAK_DIIZINKAN', 'Permintaan lintas situs ditolak.', 403);
  }
  const length = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return errorEnvelope('PERMINTAAN_TERLALU_BESAR', 'Ukuran permintaan terlalu besar.', 413);
  }
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return errorEnvelope('VALIDASI', 'Permintaan tidak dapat dibaca.', 400);
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return errorEnvelope('PERMINTAAN_TERLALU_BESAR', 'Ukuran permintaan terlalu besar.', 413);
  }
  let parsed: ActionEnvelope;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('bukan objek');
    parsed = value as ActionEnvelope;
  } catch {
    return errorEnvelope('VALIDASI', 'Format permintaan tidak valid.', 400);
  }
  if (typeof parsed.action !== 'string' || !parsed.action.trim()) {
    return errorEnvelope('VALIDASI', 'Aksi wajib diisi.', 400);
  }
  if (
    parsed.payload !== undefined &&
    (typeof parsed.payload !== 'object' || parsed.payload === null || Array.isArray(parsed.payload))
  ) {
    return errorEnvelope('VALIDASI', 'Format permintaan tidak valid.', 400);
  }
  const sessionToken = parseCookies(request.headers.get('Cookie')).get(SESSION_COOKIE) || '';
  let upstream: { status: number; data: UpstreamResponse | null };
  try {
    upstream = await callAppsScript(env, {
      secret: env.APP_SHARED_SECRET,
      action: parsed.action,
      payload: parsed.payload ?? {},
      ...(sessionToken ? { sessionToken } : {}),
    });
  } catch (error) {
    console.error('Apps Script fetch failed', error instanceof Error ? error.name : 'unknown');
    return errorEnvelope(
      'APPS_SCRIPT_TIDAK_TERJANGKAU',
      'Layanan absensi sedang tidak dapat dijangkau. Coba lagi beberapa saat.',
      502,
    );
  }
  const data = upstream.data;
  if (!data || typeof data.ok !== 'boolean') {
    return errorEnvelope(
      'APPS_SCRIPT_TIDAK_TERJANGKAU',
      'Layanan absensi sedang tidak dapat dijangkau. Coba lagi beberapa saat.',
      502,
    );
  }
  const headers = new Headers();
  let status = 200;
  let publicData = data.data;
  if (data.ok) {
    if (data.session && typeof data.session === 'object') {
      const token = data.session.token;
      const expiresAt = Number(data.session.expiresAt);
      if (typeof token === 'string' && token && Number.isFinite(expiresAt)) {
        appendSetCookie(headers, sessionCookie(token, expiresAt, url));
      }
    } else if (data.session === null) {
      appendSetCookie(headers, clearedSessionCookie(url));
    }
  } else if (data.error) {
    status = appErrorStatus(data.error);
  } else {
    status = 502;
  }
  if (!data.ok) publicData = undefined;
  return json(
    data.ok
      ? { ok: true, data: publicData }
      : {
          ok: false,
          error: {
            code: typeof data.error?.code === 'string' ? data.error.code : 'KESALAHAN_SERVER',
            message:
              typeof data.error?.message === 'string'
                ? data.error.message
                : 'Terjadi kesalahan pada layanan absensi.',
            ...(data.error?.fields && typeof data.error.fields === 'object'
              ? { fields: data.error.fields }
              : {}),
          },
        },
    status,
    Object.fromEntries(headers.entries()),
  );
}

function safeFileName(name: string): string {
  const cleaned = name.replace(/[\r\n"\\]/g, '_').slice(0, 120) || 'file';
  return encodeURIComponent(cleaned);
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function handleFileGet(request: Request, env: Env, fileId: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{4,100}$/.test(fileId)) {
    return errorEnvelope('FILE_TIDAK_DITEMUKAN', 'File tidak ditemukan.', 404);
  }
  const sessionToken = parseCookies(request.headers.get('Cookie')).get(SESSION_COOKIE) || '';
  let upstream: { status: number; data: UpstreamResponse | null };
  try {
    upstream = await callAppsScript(env, {
      secret: env.APP_SHARED_SECRET,
      action: 'files.get',
      payload: { id: fileId },
      ...(sessionToken ? { sessionToken } : {}),
    });
  } catch {
    return errorEnvelope('APPS_SCRIPT_TIDAK_TERJANGKAU', 'Layanan file sedang tidak dapat dijangkau.', 502);
  }
  const data = upstream.data;
  if (!data) {
    return errorEnvelope('APPS_SCRIPT_TIDAK_TERJANGKAU', 'Layanan file sedang tidak dapat dijangkau.', 502);
  }
  if (!data.ok) {
    const code = typeof data.error?.code === 'string' ? data.error.code : 'KESALAHAN_SERVER';
    const status =
      code === 'SESI_BERAKHIR'
        ? 401
        : code === 'AKSES_DITOLAK'
          ? 403
          : code === 'FILE_TIDAK_DITEMUKAN' || code === 'TIDAK_DITEMUKAN'
            ? 404
            : 400;
    return json(
      {
        ok: false,
        error: { code, message: typeof data.error?.message === 'string' ? data.error.message : 'File gagal diambil.' },
      },
      status,
    );
  }
  const file = (data.data as { file?: Record<string, unknown> } | undefined)?.file;
  if (!file || typeof file.base64 !== 'string') {
    return errorEnvelope('FILE_TIDAK_DITEMUKAN', 'File tidak ditemukan.', 404);
  }
  const mime = typeof file.mime === 'string' ? file.mime : 'application/octet-stream';
  const allowedInline = mime === 'image/jpeg' || mime === 'image/png' || mime === 'application/pdf';
  const safeMime = allowedInline ? mime : 'application/octet-stream';
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(file.base64);
  } catch {
    return errorEnvelope('FILE_TIDAK_VALID', 'File rusak atau tidak dapat dibaca.', 500);
  }
  const fileName = safeFileName(typeof file.name === 'string' ? file.name : 'file');
  // Salin ke ArrayBuffer agar tipe BodyInit sama di runtime Workers maupun DOM.
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': safeMime,
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': `${allowedInline ? 'inline' : 'attachment'}; filename*=UTF-8''${fileName}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    },
  });
}

export async function handlePagesRequest(request: Request, env: Env, routePath: unknown): Promise<Response> {
  if (!env.APPS_SCRIPT_URL || !env.APP_SHARED_SECRET) {
    return errorEnvelope(
      'SERVER_BELUM_SIAP',
      'Layanan belum dikonfigurasi. Atur environment variable APPS_SCRIPT_URL dan APP_SHARED_SECRET.',
      503,
    );
  }
  const url = new URL(request.url);
  const segments = routeSegments(routePath);
  if (request.method === 'POST' && segments.length === 0) {
    return handleApiPost(request, env, url);
  }
  if (request.method === 'GET' && segments[0] === 'file' && segments.length === 2) {
    return handleFileGet(request, env, segments[1]);
  }
  if (request.method !== 'POST' && request.method !== 'GET') {
    return errorEnvelope('METODE_TIDAK_DIDUKUNG', 'Metode HTTP tidak didukung.', 405);
  }
  return errorEnvelope('TIDAK_DITEMUKAN', 'Alamat API tidak ditemukan.', 404);
}
