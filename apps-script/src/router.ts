import { AppError, fail } from './errors';
import { secureEqual } from './security';
import type { Deps } from './ports';
import { isObject } from './validation';
import { authenticate, changePin, createUser, deleteUser, listUsers, login, logout, me, resetUserPin, updateProfile, updateUser } from './core/auth';
import type { AuthContext } from './core/auth';
import { CoreBase } from './core/base';
import { RequestCachedStore } from './request-store';
import {
  attendanceHistory,
  attendanceHome,
  getFile,
  prepareAttendance,
  submitAttendance,
} from './core/attendance';
import {
  bulkSchedules,
  createPrintQr,
  deleteShift,
  deleteHoliday,
  deleteSchedule,
  disablePrintQr,
  getSettingsAdmin,
  listHolidays,
  listLocations,
  listPrintQr,
  listSchedules,
  listShifts,
  regeneratePrintQr,
  saveHoliday,
  saveLocation,
  saveSchedule,
  saveShift,
  screenQrToken,
  updateSettings,
} from './core/master';
import {
  cancelRequest,
  createRequest,
  decideRequest,
  listRequests,
  requestFormOptions,
} from './core/requests';
import { dashboardToday, reportMonthly, reportOptions, teamToday } from './core/reports';
import {
  deleteAdminAttendance,
  listAdminAttendance,
  saveAdminAttendance,
} from './core/admin-attendance';

export interface ApiRequest {
  secret?: unknown;
  action?: unknown;
  payload?: unknown;
  sessionToken?: unknown;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export interface ApiResponse {
  ok: boolean;
  data?: unknown;
  error?: ApiErrorPayload;
  session?: { token: string; expiresAt: number } | null;
}

type Handler = (core: CoreBase, auth: AuthContext, payload: Record<string, unknown>) => unknown;

const HANDLERS: Record<string, Handler> = {
  'auth.me': (core, auth) => me(core, auth),
  'auth.logout': (core, auth) => logout(core, auth),
  'auth.changePin': (core, auth, payload) => changePin(core, auth, payload),
  'users.list': (core, auth) => listUsers(core, auth),
  'users.create': (core, auth, payload) => createUser(core, auth, payload),
  'users.update': (core, auth, payload) => updateUser(core, auth, payload),
  'users.resetPin': (core, auth, payload) => resetUserPin(core, auth, payload),
  'users.delete': (core, auth, payload) => deleteUser(core, auth, payload),
  'profile.update': (core, auth, payload) => updateProfile(core, auth, payload),
  'settings.get': (core, auth) => getSettingsAdmin(core, auth),
  'settings.update': (core, auth, payload) => updateSettings(core, auth, payload),
  'shifts.list': (core, auth) => listShifts(core, auth),
  'shifts.save': (core, auth, payload) => saveShift(core, auth, payload),
  'shifts.delete': (core, auth, payload) => deleteShift(core, auth, payload),
  'schedules.list': (core, auth, payload) => listSchedules(core, auth, payload),
  'schedules.save': (core, auth, payload) => saveSchedule(core, auth, payload),
  'schedules.bulk': (core, auth, payload) => bulkSchedules(core, auth, payload),
  'schedules.delete': (core, auth, payload) => deleteSchedule(core, auth, payload),
  'holidays.list': (core, auth, payload) => listHolidays(core, auth, payload),
  'holidays.save': (core, auth, payload) => saveHoliday(core, auth, payload),
  'holidays.delete': (core, auth, payload) => deleteHoliday(core, auth, payload),
  'locations.list': (core, auth) => listLocations(core, auth),
  'locations.save': (core, auth, payload) => saveLocation(core, auth, payload),
  'qr.screenToken': (core, auth, payload) => screenQrToken(core, auth, payload),
  'qr.print.list': (core, auth) => listPrintQr(core, auth),
  'qr.print.create': (core, auth, payload) => createPrintQr(core, auth, payload),
  'qr.print.regenerate': (core, auth, payload) => regeneratePrintQr(core, auth, payload),
  'qr.print.disable': (core, auth, payload) => disablePrintQr(core, auth, payload),
  'attendance.home': (core, auth) => attendanceHome(core, auth),
  'attendance.prepare': (core, auth, payload) => prepareAttendance(core, auth, payload),
  'attendance.submit': (core, auth, payload) => submitAttendance(core, auth, payload),
  'attendance.history': (core, auth, payload) => attendanceHistory(core, auth, payload),
  'attendance.admin.list': (core, auth, payload) => listAdminAttendance(core, auth, payload),
  'attendance.admin.save': (core, auth, payload) => saveAdminAttendance(core, auth, payload),
  'attendance.admin.delete': (core, auth, payload) => deleteAdminAttendance(core, auth, payload),
  'files.get': (core, auth, payload) => getFile(core, auth, payload),
  'requests.options': (core, auth) => requestFormOptions(core, auth),
  'requests.list': (core, auth) => listRequests(core, auth),
  'requests.create': (core, auth, payload) => createRequest(core, auth, payload),
  'requests.decide': (core, auth, payload) => decideRequest(core, auth, payload),
  'requests.cancel': (core, auth, payload) => cancelRequest(core, auth, payload),
  'reports.monthly': (core, auth, payload) => reportMonthly(core, auth, payload),
  'reports.options': (core, auth) => reportOptions(core, auth),
  'dashboard.today': (core, auth) => dashboardToday(core, auth),
  'attendance.team.today': (core, auth) => teamToday(core, auth),
};

const PIN_CHANGE_ALLOWED = new Set(['auth.me', 'auth.changePin', 'auth.logout']);

function failure(error: unknown): ApiResponse {
  if (error instanceof AppError) {
    return { ok: false, error: { code: error.code, message: error.message, fields: error.fields } };
  }
  try {
    console.error('[absensi-klinik API]', error);
  } catch {
    // abaikan kegagalan logging
  }
  return {
    ok: false,
    error: {
      code: 'KESALAHAN_SERVER',
      message: 'Terjadi kesalahan pada server. Silakan coba lagi beberapa saat.',
    },
  };
}

export function handleApiRequest(deps: Deps, req: ApiRequest): ApiResponse {
  if (!deps.appSecret) {
    return {
      ok: false,
      error: {
        code: 'SERVER_BELUM_SIAP',
        message: 'Server belum dikonfigurasi. Hubungi Admin klinik.',
      },
    };
  }
  if (typeof req.secret !== 'string' || !secureEqual(req.secret, deps.appSecret)) {
    return {
      ok: false,
      error: { code: 'AKSES_DITOLAK', message: 'Permintaan tidak memiliki akses.' },
    };
  }
  const action = typeof req.action === 'string' ? req.action.trim() : '';
  if (!action) {
    return { ok: false, error: { code: 'AKSI_TIDAK_DIKENAL', message: 'Aksi tidak dikenal.' } };
  }
  if (req.payload !== undefined && !isObject(req.payload)) {
    return { ok: false, error: { code: 'VALIDASI', message: 'Format permintaan tidak valid.' } };
  }
  const payload = isObject(req.payload) ? req.payload : {};
  const requestDeps: Deps = { ...deps, store: new RequestCachedStore(deps.store) };
  try {
    return deps.lock.run(() => {
      const core = new CoreBase(requestDeps);
      if (action === 'auth.login') {
        const result = login(core, payload);
        const { sesi, ...data } = result;
        return { ok: true, data, session: sesi };
      }
      const handler = HANDLERS[action];
      if (!handler) {
        fail('AKSI_TIDAK_DIKENAL', 'Aksi tidak dikenal.');
      }
      const auth = authenticate(core, typeof req.sessionToken === 'string' ? req.sessionToken : undefined);
      if (auth.actor.harusGantiPin && !PIN_CHANGE_ALLOWED.has(action)) {
        fail('PIN_WAJIB_DIGANTI', 'Anda harus mengganti PIN sementara sebelum melanjutkan.');
      }
      const data = handler(core, auth, payload);
      const response: ApiResponse = { ok: true, data };
      if (action === 'auth.logout') response.session = null;
      return response;
    });
  } catch (error) {
    return failure(error);
  }
}
