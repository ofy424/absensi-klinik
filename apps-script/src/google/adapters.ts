import { AppError } from '../errors';
import type {
  Clock,
  CryptoPort,
  DrivePort,
  FileContent,
  FileMeta,
  LockPort,
  MailPort,
} from '../ports';

function bytesToHex(bytes: number[]): string {
  return bytes.map((value) => (value & 0xff).toString(16).padStart(2, '0')).join('');
}

export const googleCrypto: CryptoPort = {
  sha256Hex(input: string): string {
    return bytesToHex(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8),
    );
  },
  hmacSha256Hex(input: string, secret: string): string {
    return bytesToHex(
      Utilities.computeHmacSha256Signature(
        Utilities.newBlob(input).getBytes(),
        Utilities.newBlob(secret).getBytes(),
      ),
    );
  },
  randomHex(bytes: number): string {
    let output = '';
    while (output.length < bytes * 2) {
      output += Utilities.getUuid().replace(/-/g, '');
    }
    return output.slice(0, bytes * 2);
  },
  base64UrlEncode(input: string): string {
    return Utilities.base64EncodeWebSafe(input, Utilities.Charset.UTF_8).replace(/=+$/g, '');
  },
  base64UrlDecode(input: string): string {
    let padded = input;
    while (padded.length % 4 !== 0) padded += '=';
    const bytes = Utilities.base64DecodeWebSafe(padded, Utilities.Charset.UTF_8);
    return Utilities.newBlob(bytes).getDataAsString();
  },
};

export const systemClock: Clock = {
  now(): number {
    return Date.now();
  },
};

export class GoogleLock implements LockPort {
  run<T>(fn: () => T): T {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(25_000)) {
      throw new AppError('SIBUK', 'Sistem sedang memproses permintaan lain. Coba lagi sebentar.');
    }
    try {
      return fn();
    } finally {
      lock.releaseLock();
    }
  }
}

export class GoogleMail implements MailPort {
  send(to: string, subject: string, html: string): void {
    MailApp.sendEmail({
      to,
      subject,
      htmlBody: html,
      name: 'absensi-klinik',
    });
  }
}

export class GoogleDrive implements DrivePort {
  constructor(private readonly properties: GoogleAppsScript.Properties.Properties) {}

  private folderId(kind: 'foto' | 'surat'): string {
    const key = kind === 'foto' ? 'PHOTO_FOLDER_ID' : 'LETTER_FOLDER_ID';
    const id = this.properties.getProperty(key);
    if (!id) throw new Error('Folder Drive belum disiapkan. Jalankan setup() terlebih dahulu.');
    return id;
  }

  saveFile(folder: 'foto' | 'surat', name: string, mime: string, base64: string, _createdAt?: number): string {
    const bytes = Utilities.base64Decode(base64);
    const blob = Utilities.newBlob(bytes, mime, name);
    const file = DriveApp.getFolderById(this.folderId(folder)).createFile(blob);
    return file.getId();
  }

  getMeta(fileId: string): FileMeta | null {
    try {
      const file = DriveApp.getFileById(fileId);
      if (file.isTrashed()) return null;
      return {
        id: file.getId(),
        name: file.getName(),
        mime: file.getMimeType(),
        size: file.getSize(),
        createdAt: file.getDateCreated().getTime(),
      };
    } catch {
      return null;
    }
  }

  getContent(fileId: string): FileContent | null {
    try {
      const file = DriveApp.getFileById(fileId);
      if (file.isTrashed()) return null;
      const blob = file.getBlob();
      return {
        id: file.getId(),
        name: file.getName(),
        mime: file.getMimeType(),
        size: file.getSize(),
        base64: Utilities.base64Encode(blob.getBytes()),
      };
    } catch {
      return null;
    }
  }

  deleteFile(fileId: string): boolean {
    try {
      const response = UrlFetchApp.fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
        {
          method: 'delete',
          headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}` },
          muteHttpExceptions: true,
        },
      );
      const code = response.getResponseCode();
      return code === 204 || code === 404;
    } catch {
      return false;
    }
  }
}
