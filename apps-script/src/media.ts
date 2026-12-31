import { fail } from './errors';

export const MAX_SELFIE_BYTES = 1_200_000;
export const MAX_LETTER_BYTES = 2_000_000;

export interface ValidatedBase64 {
  base64: string;
  size: number;
}

export function normalizeBase64(input: unknown): string {
  if (typeof input !== 'string') fail('FILE_TIDAK_VALID', 'File tidak ditemukan atau tidak valid.');
  let value = input.trim();
  const comma = value.indexOf(',');
  if (value.startsWith('data:') && comma !== -1) value = value.slice(comma + 1);
  value = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!value) fail('FILE_TIDAK_VALID', 'File kosong atau tidak valid.');
  while (value.length % 4 !== 0) value += '=';
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) fail('FILE_TIDAK_VALID', 'File tidak valid.');
  return value;
}

export function base64Size(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.floor((base64.length * 3) / 4) - padding;
}

export function validateSelfie(input: unknown): ValidatedBase64 {
  const base64 = normalizeBase64(input);
  const size = base64Size(base64);
  if (!base64.startsWith('/9j/')) {
    fail('FOTO_TIDAK_VALID', 'Foto selfie harus berupa gambar JPEG dari kamera. Silakan ambil ulang foto.');
  }
  if (size < 1_000) {
    fail('FOTO_TIDAK_VALID', 'Foto selfie terlalu kecil atau rusak. Silakan ambil ulang foto.');
  }
  if (size > MAX_SELFIE_BYTES) {
    fail('FOTO_TERLALU_BESAR', 'Foto selfie terlalu besar setelah dikompres. Silakan ambil ulang foto.');
  }
  return { base64, size };
}

export interface ValidatedLetter extends ValidatedBase64 {
  mime: string;
  extension: string;
}

export function validateProfilePhoto(input: unknown): ValidatedBase64 {
  const base64 = normalizeBase64(input);
  const size = base64Size(base64);
  if (!base64.startsWith('/9j/')) {
    fail('FOTO_PROFIL_TIDAK_VALID', 'Foto profil harus berupa gambar JPEG. Pilih foto lain.');
  }
  if (size < 1_000) {
    fail('FOTO_PROFIL_TIDAK_VALID', 'Foto profil terlalu kecil atau rusak. Pilih foto lain.');
  }
  if (size > MAX_SELFIE_BYTES) {
    fail('FOTO_PROFIL_TERLALU_BESAR', 'Foto profil terlalu besar. Pilih foto lain atau perkecil ukurannya.');
  }
  return { base64, size };
}

export function validateLetter(input: unknown, mimeInput: unknown): ValidatedLetter {
  let mime = typeof mimeInput === 'string' ? mimeInput.trim().toLowerCase() : '';
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mime)) {
    fail('LAMPIRAN_TIDAK_VALID', 'Surat harus berupa PDF, JPG, atau PNG.');
  }
  const base64 = normalizeBase64(input);
  const size = base64Size(base64);
  if (size < 200) fail('LAMPIRAN_TIDAK_VALID', 'File surat kosong atau tidak valid.');
  if (size > MAX_LETTER_BYTES) {
    fail('LAMPIRAN_TERLALU_BESAR', 'Ukuran surat maksimal 2 MB.');
  }
  const isPdf = base64.startsWith('JVBERi');
  const isJpeg = base64.startsWith('/9j/');
  const isPng = base64.startsWith('iVBORw0KGgo');
  const matches =
    (mime === 'application/pdf' && isPdf) ||
    (mime === 'image/jpeg' && isJpeg) ||
    (mime === 'image/png' && isPng);
  if (!matches) {
    fail('LAMPIRAN_TIDAK_VALID', 'Isi file tidak sesuai dengan jenis surat. Unggah PDF, JPG, atau PNG yang benar.');
  }
  const extension = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
  return { base64, size, mime, extension };
}
