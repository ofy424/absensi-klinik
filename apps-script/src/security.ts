import type { CryptoPort } from './ports';
import { fail } from './errors';

export function secureEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function randomPin(crypto: CryptoPort): string {
  const hex = crypto.randomHex(8);
  const value = parseInt(hex.slice(0, 12), 16) % 1_000_000;
  return String(value).padStart(6, '0');
}

export function makeSalt(crypto: CryptoPort): string {
  return crypto.randomHex(16);
}

export function hashPin(
  crypto: CryptoPort,
  pin: string,
  salt: string,
  pepper: string,
  rounds = 12_000,
): string {
  let value = crypto.sha256Hex(`${salt}|${pepper}|${pin}`);
  for (let i = 1; i < rounds; i += 1) value = crypto.sha256Hex(`${value}|${salt}`);
  return `v1$${rounds}$${value}`;
}

export function verifyPin(
  crypto: CryptoPort,
  pin: string,
  record: string,
  salt: string,
  pepper: string,
): boolean {
  const parts = record.split('$');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const rounds = Number(parts[1]);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 500_000) return false;
  const computed = hashPin(crypto, pin, salt, pepper, rounds);
  return secureEqual(computed, record);
}

export function isSixDigitPin(value: unknown): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value);
}

export function signedToken(crypto: CryptoPort, secret: string, payload: Record<string, unknown>): string {
  const encoded = crypto.base64UrlEncode(JSON.stringify(payload));
  const signature = crypto.hmacSha256Hex(`ams1.${encoded}`, secret);
  return `ams1.${encoded}.${signature}`;
}

export function openSignedToken<T extends Record<string, unknown>>(
  crypto: CryptoPort,
  secret: string,
  token: unknown,
  options: { now?: number; type?: string } = {},
): T {
  if (typeof token !== 'string') fail('TOKEN_TIDAK_VALID', 'Tautan atau token tidak valid.');
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ams1') fail('TOKEN_TIDAK_VALID', 'Tautan atau token tidak valid.');
  const expected = crypto.hmacSha256Hex(`ams1.${parts[1]}`, secret);
  if (!secureEqual(parts[2], expected)) fail('TOKEN_TIDAK_VALID', 'Tautan atau token tidak valid.');
  let payload: T;
  try {
    payload = JSON.parse(crypto.base64UrlDecode(parts[1])) as T;
  } catch {
    fail('TOKEN_TIDAK_VALID', 'Tautan atau token tidak valid.');
  }
  if (options.type && payload.type !== options.type) fail('TOKEN_TIDAK_VALID', 'Tautan atau token tidak valid.');
  if (typeof payload.exp === 'number' && options.now !== undefined && payload.exp <= options.now) {
    fail('TOKEN_KEDALUWARSA', 'Waktu verifikasi sudah habis. Silakan ulangi proses.');
  }
  return payload;
}
