import {
  SHEET_DEFS,
  type ColumnType,
  type SheetName,
} from '../models';
import type { DataStore } from '../ports';

function encodeText(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function decodeText(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /^'[=+\-@]/.test(text) ? text.slice(1) : text;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Google Sheets otomatis mengubah string "07:00" atau "2026-12-25" menjadi objek Date
 * saat ditulis lewat API. Fungsi ini mengembalikan nilai lama itu ke format teks yang
 * dipakai aplikasi. Data baru dicegah agar tidak dikonversi dengan format sel "@".
 */
export function normalizeLegacyDateCell(value: Date): string {
  if (Number.isNaN(value.getTime())) return '';
  const year = value.getFullYear();
  if (year < 1901) {
    return `${pad2(value.getHours())}:${pad2(value.getMinutes())}`;
  }
  return `${String(year).padStart(4, '0')}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

function fromCell(value: unknown, type: ColumnType): unknown {
  if (type === 'json') {
    if (value === '' || value === null || value === undefined) return null;
    try {
      return JSON.parse(String(value));
    } catch {
      return null;
    }
  }
  if (type === 'number') {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }
  if (type === 'boolean') {
    return value === true || String(value).toUpperCase() === 'TRUE' || value === 'true';
  }
  if (value instanceof Date) return normalizeLegacyDateCell(value);
  return decodeText(value);
}

function toCell(value: unknown, type: ColumnType): unknown {
  if (type === 'json') return value === undefined || value === null ? '' : JSON.stringify(value);
  if (type === 'number') {
    const num = Number(value);
    return Number.isFinite(num) ? num : 0;
  }
  if (type === 'boolean') return Boolean(value);
  return encodeText(value === undefined || value === null ? '' : String(value));
}

export class GoogleStore implements DataStore {
  private readonly spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet;

  constructor(spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet) {
    this.spreadsheet = spreadsheet;
  }

  private sheet(name: SheetName): GoogleAppsScript.Spreadsheet.Sheet {
    const sheet = this.spreadsheet.getSheetByName(name);
    if (!sheet) throw new Error(`Sheet "${name}" belum ada. Jalankan setup() terlebih dahulu.`);
    return sheet;
  }

  private headers(sheet: GoogleAppsScript.Spreadsheet.Sheet): string[] {
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    return sheet
      .getRange(1, 1, 1, lastColumn)
      .getValues()[0]
      .map((value) => String(value));
  }

  list<T = Record<string, unknown>>(name: SheetName): T[] {
    const sheet = this.sheet(name);
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) return [];
    const headers = values[0].map((value) => String(value));
    const columns = SHEET_DEFS[name].columns;
    const rows: T[] = [];
    for (let r = 1; r < values.length; r += 1) {
      const row = values[r];
      const object: Record<string, unknown> = {};
      for (let c = 0; c < headers.length; c += 1) {
        const header = headers[c];
        if (!(header in columns)) continue;
        object[header] = fromCell(row[c], columns[header]);
      }
      if (object.id) rows.push(object as T);
    }
    return rows;
  }

  insert(name: SheetName, row: Record<string, unknown>): void {
    this.insertMany(name, [row]);
  }

  insertMany(name: SheetName, rows: Record<string, unknown>[]): void {
    if (rows.length === 0) return;
    const sheet = this.sheet(name);
    const headers = this.headers(sheet);
    const columns = SHEET_DEFS[name].columns;
    const values = rows.map((row) =>
      headers.map((header) => (header in columns ? toCell(row[header], columns[header]) : '')),
    );
    const targetRow = Math.max(2, sheet.getLastRow() + 1);
    const lastRow = targetRow + values.length - 1;
    if (lastRow > sheet.getMaxRows()) {
      sheet.insertRowsAfter(sheet.getMaxRows(), lastRow - sheet.getMaxRows());
    }
    const target = sheet.getRange(targetRow, 1, values.length, headers.length);
    // Format "@" = teks biasa. Ini mencegah "07:00" dan "2026-12-25" diubah Sheets
    // menjadi Date; nilai angka dan boolean tetap tersimpan dengan tipe aslinya.
    target.setNumberFormat('@');
    target.setValues(values);
  }

  update(name: SheetName, id: string, patch: Record<string, unknown>): Record<string, unknown> | null {
    const sheet = this.sheet(name);
    const headers = this.headers(sheet);
    const columns = SHEET_DEFS[name].columns;
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return null;
    const idColumn = headers.indexOf('id');
    if (idColumn === -1) throw new Error(`Kolom id tidak ditemukan pada sheet ${name}.`);
    const idValues = sheet.getRange(2, idColumn + 1, lastRow - 1, 1).getValues();
    let offset = -1;
    for (let i = 0; i < idValues.length; i += 1) {
      if (String(idValues[i][0]) === id) {
        offset = i;
        break;
      }
    }
    if (offset < 0) return null;
    const rowIndex = offset + 2;
    const currentValues = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
    const current: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const header = headers[c];
      if (header in columns) current[header] = fromCell(currentValues[c], columns[header]);
    }
    const merged: Record<string, unknown> = { ...current, ...patch, id };
    const nextValues = headers.map((header) =>
      header in columns ? toCell(merged[header], columns[header]) : '',
    );
    const target = sheet.getRange(rowIndex, 1, 1, headers.length);
    target.setNumberFormat('@');
    target.setValues([nextValues]);
    return merged;
  }

  remove(name: SheetName, id: string): void {
    const sheet = this.sheet(name);
    const headers = this.headers(sheet);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    const idColumn = headers.indexOf('id');
    if (idColumn === -1) return;
    const idValues = sheet.getRange(2, idColumn + 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < idValues.length; i += 1) {
      if (String(idValues[i][0]) === id) {
        sheet.deleteRow(i + 2);
        return;
      }
    }
  }
}

export function ensureSheetHeaders(
  spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet,
  name: SheetName,
): GoogleAppsScript.Spreadsheet.Sheet {
  const columns = Object.keys(SHEET_DEFS[name].columns);
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(name);
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
  } else {
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    const existing = sheet
      .getRange(1, 1, 1, lastColumn)
      .getValues()[0]
      .map((value) => String(value));
    const missing = columns.filter((column) => !existing.includes(column));
    if (missing.length > 0) {
      const start = existing.every((value) => value === '') ? 1 : existing.length + 1;
      sheet.getRange(1, start, 1, missing.length).setValues([missing]);
    }
  }
  const totalColumns = Math.max(sheet.getLastColumn(), columns.length);
  sheet
    .getRange(1, 1, 1, totalColumns)
    .setFontWeight('bold')
    .setBackground('#f9dce7')
    .setFontColor('#37262d');
  sheet.setFrozenRows(1);
  return sheet;
}
