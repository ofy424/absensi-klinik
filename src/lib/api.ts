import { isDemoMode, runDemoApi } from './demo';

export class ApiError extends Error {
  readonly code: string;
  readonly fields?: Record<string, string>;
  readonly status: number;

  constructor(code: string, message: string, status = 200, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}

interface ApiEnvelope<T> {
  ok?: boolean;
  data?: T;
  error?: { code?: string; message?: string; fields?: Record<string, string> };
}

const READ_ACTIONS = new Set([
  'auth.me',
  'users.list',
  'settings.get',
  'shifts.list',
  'schedules.list',
  'holidays.list',
  'locations.list',
  'qr.print.list',
  'qr.screenToken',
  'attendance.home',
  'attendance.history',
  'attendance.admin.list',
  'requests.options',
  'requests.list',
  'reports.monthly',
  'reports.options',
  'dashboard.today',
  'attendance.team.today',
]);
const CACHEABLE_READ_ACTIONS = new Set([
  'users.list',
  'settings.get',
  'shifts.list',
  'schedules.list',
  'holidays.list',
  'locations.list',
  'qr.print.list',
  'attendance.home',
  'attendance.history',
  'attendance.admin.list',
  'requests.options',
  'requests.list',
  'reports.monthly',
  'reports.options',
  'dashboard.today',
  'attendance.team.today',
]);
const CLIENT_READ_CACHE_TTL_MS = 20_000;
const readResultCache = new Map<string, { expiresAt: number; data: unknown }>();
const inFlightReadRequests = new Map<string, Promise<unknown>>();
let readCacheGeneration = 0;

function cloneCachedData<T>(data: T): T {
  if (data === null || typeof data !== 'object') return data;
  if (typeof structuredClone === 'function') return structuredClone(data);
  return JSON.parse(JSON.stringify(data)) as T;
}

function invalidateReadCache(): void {
  readCacheGeneration += 1;
  readResultCache.clear();
  inFlightReadRequests.clear();
}

async function requestRead<T>(
  action: string,
  payload: Record<string, unknown>,
  cacheable: boolean,
): Promise<T> {
  const key = `${action}:${JSON.stringify(payload)}`;
  const cached = readResultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cloneCachedData(cached.data as T);
  if (cached) readResultCache.delete(key);

  const existing = inFlightReadRequests.get(key);
  if (existing) return existing as Promise<T>;

  const generation = readCacheGeneration;
  const request = requestApi<T>(action, payload);
  inFlightReadRequests.set(key, request);
  try {
    const data = await request;
    if (cacheable && generation === readCacheGeneration) {
      readResultCache.set(key, {
        expiresAt: Date.now() + CLIENT_READ_CACHE_TTL_MS,
        data: cloneCachedData(data),
      });
    }
    return data;
  } finally {
    if (inFlightReadRequests.get(key) === request) inFlightReadRequests.delete(key);
  }
}

function notifySessionExpired(): void {
  invalidateReadCache();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('ams:session-expired'));
}

export async function api<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (isDemoMode()) return runDemoApi<T>(action, payload);
  if (READ_ACTIONS.has(action)) {
    return requestRead<T>(action, payload, CACHEABLE_READ_ACTIONS.has(action));
  }

  invalidateReadCache();
  try {
    return await requestApi<T>(action, payload);
  } finally {
    invalidateReadCache();
  }
}

async function requestApi<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload }),
    });
  } catch {
    throw new ApiError(
      'JARINGAN',
      'Tidak dapat terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.',
      0,
    );
  }
  let body: ApiEnvelope<T> | null = null;
  try {
    body = (await response.json()) as ApiEnvelope<T>;
  } catch {
    body = null;
  }
  if (!body) {
    throw new ApiError(
      'LAYANAN_TIDAK_TERSEDIA',
      'Layanan absensi sedang tidak dapat dijangkau. Coba lagi beberapa saat.',
      response.status,
    );
  }
  if (!response.ok || !body.ok) {
    const code = body.error?.code || 'KESALAHAN_SERVER';
    const message = body.error?.message || 'Terjadi kesalahan. Silakan coba lagi.';
    if (code === 'SESI_BERAKHIR' && action !== 'auth.login' && action !== 'auth.me') {
      notifySessionExpired();
    }
    throw new ApiError(code, message, response.status, body.error?.fields);
  }
  return body.data as T;
}

export async function fetchProtectedFile(fileId: string): Promise<Blob> {
  if (isDemoMode()) {
    throw new ApiError('DEMO_FILE_TIDAK_ADA', 'File pribadi tidak tersedia pada simulasi lokal.');
  }
  let response: Response;
  try {
    response = await fetch(`/api/file/${encodeURIComponent(fileId)}`, {
      method: 'GET',
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('JARINGAN', 'Tidak dapat mengambil file. Periksa koneksi internet Anda.', 0);
  }
  if (!response.ok) {
    let message = 'File tidak dapat diambil.';
    let code = 'FILE_GAGAL';
    try {
      const body = (await response.json()) as ApiEnvelope<never>;
      message = body.error?.message || message;
      code = body.error?.code || code;
    } catch {
      // pesan bawaan dipakai
    }
    if (code === 'SESI_BERAKHIR') notifySessionExpired();
    throw new ApiError(code, message, response.status);
  }
  return response.blob();
}

export function errorText(error: unknown, fallback = 'Terjadi kesalahan. Silakan coba lagi.'): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
