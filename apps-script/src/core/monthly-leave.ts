import type { DataStore } from '../ports';

export const DEFAULT_MONTHLY_LEAVE_LIMIT = 4;
const MAX_MONTHLY_LEAVE_LIMIT = 31;
const SETTING_PREFIX = 'kuotaCutiBulanan:';

interface SettingRow {
  id: string;
  nilai: unknown;
}

function settingId(userId: string): string {
  return `${SETTING_PREFIX}${userId}`;
}

function quotaFromRows(rows: SettingRow[], userId: string): number {
  const row = rows.find((item) => item.id === settingId(userId));
  if (!row) return DEFAULT_MONTHLY_LEAVE_LIMIT;
  const quota = Number(row.nilai);
  if (!Number.isInteger(quota) || quota < 0 || quota > MAX_MONTHLY_LEAVE_LIMIT) {
    throw new Error(`Batas cuti bulanan untuk pengguna ${userId} tidak valid.`);
  }
  return quota;
}

export function getMonthlyLeaveLimit(store: DataStore, userId: string): number {
  return quotaFromRows(store.list<SettingRow>('Pengaturan'), userId);
}

export function getMonthlyLeaveLimits(store: DataStore, userIds: string[]): Map<string, number> {
  const rows = store.list<SettingRow>('Pengaturan');
  return new Map(userIds.map((userId) => [userId, quotaFromRows(rows, userId)]));
}

export function setMonthlyLeaveLimit(store: DataStore, userId: string, quota: number): void {
  const id = settingId(userId);
  const row = store.list<SettingRow>('Pengaturan').find((item) => item.id === id);
  if (quota === DEFAULT_MONTHLY_LEAVE_LIMIT) {
    if (row) store.remove('Pengaturan', id);
    return;
  }
  if (row) store.update('Pengaturan', id, { nilai: quota });
  else store.insert('Pengaturan', { id, nilai: quota });
}

export function deleteMonthlyLeaveLimit(store: DataStore, userId: string): void {
  const id = settingId(userId);
  if (store.list<SettingRow>('Pengaturan').some((item) => item.id === id)) {
    store.remove('Pengaturan', id);
  }
}
