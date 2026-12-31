export const MAX_SELFIE_BYTES = 1_200_000;
export const MAX_LETTER_BYTES = 2_000_000;
export const LETTER_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

export function base64Bytes(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.floor((base64.length * 3) / 4) - padding;
}

export interface CompressedSelfie {
  base64: string;
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
}

/**
 * Mengompres frame kamera ke JPEG. Kualitas dan dimensi diturunkan bertahap
 * sampai ukuran file berada di bawah batas target (default 450 KB).
 */
export function compressCanvasToJpeg(
  source: HTMLCanvasElement,
  maxSide = 1080,
  maxBytes = 450_000,
): CompressedSelfie {
  const sourceWidth = source.width;
  const sourceHeight = source.height;
  if (!sourceWidth || !sourceHeight) {
    throw new Error('Gambar dari kamera belum siap. Coba ambil foto lagi.');
  }
  const baseScale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
  let best: CompressedSelfie | null = null;
  for (let sizeStep = 0; sizeStep < 3; sizeStep += 1) {
    const scale = baseScale * Math.pow(0.82, sizeStep);
    const width = Math.max(240, Math.round(sourceWidth * scale));
    const height = Math.max(240, Math.round(sourceHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Browser tidak mendukung pengolahan foto.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    for (let qualityStep = 0; qualityStep < 6; qualityStep += 1) {
      const quality = Math.max(0.42, 0.84 - qualityStep * 0.08);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const base64 = dataUrl.split(',')[1] || '';
      const bytes = base64Bytes(base64);
      const candidate: CompressedSelfie = { base64, dataUrl, bytes, width, height };
      if (!best || candidate.bytes < best.bytes) best = candidate;
      if (candidate.bytes <= maxBytes) return candidate;
    }
  }
  if (!best) throw new Error('Foto gagal diproses. Silakan ambil ulang.');
  if (best.bytes > MAX_SELFIE_BYTES) {
    throw new Error('Foto terlalu besar setelah dikompres. Dekatkan kamera lalu ambil ulang.');
  }
  return best;
}

export function captureCanvasFromVideo(video: HTMLVideoElement): HTMLCanvasElement {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new Error('Kamera belum menampilkan gambar. Tunggu sebentar lalu coba lagi.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Browser tidak mendukung pengolahan foto.');
  context.drawImage(video, 0, 0, width, height);
  return canvas;
}

export interface LetterFile {
  base64: string;
  mime: string;
  nama: string;
  ukuran: number;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File tidak dapat dibaca. Coba pilih file lain.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function readLetterFile(file: File): Promise<LetterFile> {
  const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  if (!LETTER_TYPES.includes(mime)) {
    throw new Error('Surat harus berupa PDF, JPG, atau PNG.');
  }
  if (file.size > MAX_LETTER_BYTES) {
    throw new Error('Ukuran surat maksimal 2 MB. Kompres atau pilih file yang lebih kecil.');
  }
  if (file.size === 0) throw new Error('File surat kosong. Pilih file lain.');
  return { base64: await fileToBase64(file), mime, nama: file.name, ukuran: file.size };
}

export interface ProfilePhoto {
  base64: string;
  dataUrl: string;
  bytes: number;
}

export async function compressProfileImage(file: File): Promise<ProfilePhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Foto profil harus berupa gambar JPG, PNG, atau WEBP.');
  }
  if (file.size > 8_000_000) {
    throw new Error('Ukuran foto maksimal 8 MB. Pilih foto yang lebih kecil.');
  }
  const sourceUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Foto tidak dapat dibaca. Pilih foto lain.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('Foto tidak dapat dibuka. Pilih gambar lain.'));
    element.src = sourceUrl;
  });
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  if (!side) throw new Error('Ukuran foto tidak valid. Pilih foto lain.');
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Browser tidak mendukung pengolahan foto.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  let best: ProfilePhoto | null = null;
  for (let qualityStep = 0; qualityStep < 7; qualityStep += 1) {
    const quality = Math.max(0.45, 0.86 - qualityStep * 0.07);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    const candidate: ProfilePhoto = { base64, dataUrl, bytes: base64Bytes(base64) };
    if (!best || candidate.bytes < best.bytes) best = candidate;
    if (candidate.bytes <= 350_000) return candidate;
  }
  if (!best || best.bytes > MAX_SELFIE_BYTES) {
    throw new Error('Foto profil terlalu besar setelah dikompres. Pilih foto lain.');
  }
  return best;
}
