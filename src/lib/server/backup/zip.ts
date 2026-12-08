import { unzipSync, zipSync, type Zippable } from 'fflate';
import type { DatabaseHandle } from '../db';
import {
  clearOwnerReceiptFiles,
  isSafeReceiptFileName,
  readReceiptFile,
  writeReceiptFile
} from '../receipts';
import { exportOwnerBackup, restoreOwnerBackup } from './index';

export const MAX_ZIP_ARCHIVE_BYTES = 100 * 1024 * 1024; // 100 MB compressed
export const MAX_ZIP_UNCOMPRESSED_BYTES = 150 * 1024 * 1024; // 150 MB uncompressed
export const MAX_ZIP_ENTRIES = 2000;

export function isZipBuffer(buf: Buffer | Uint8Array): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
    (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08)
  );
}

/**
 * Validates that a zip entry path is strictly either `backup.json` or `receipts/<safe-filename>`.
 * Rejects path traversal (`..`), absolute paths, backslashes, drive letters, and unexpected files.
 */
export function validateZipEntryPath(entryName: string): 'backup' | { receiptFileName: string } {
  if (!entryName || entryName.includes('\0') || entryName.includes('\\')) {
    throw new Error(`Unsafe archive entry path: ${entryName}`);
  }
  if (
    entryName.startsWith('/') ||
    entryName.includes('..') ||
    /^[a-zA-Z]:/.test(entryName)
  ) {
    throw new Error(`Unsafe archive entry path: ${entryName}`);
  }
  if (entryName === 'backup.json') {
    return 'backup';
  }
  if (entryName.startsWith('receipts/')) {
    const rest = entryName.slice('receipts/'.length);
    if (!rest.includes('/') && isSafeReceiptFileName(rest)) {
      return { receiptFileName: rest };
    }
  }
  throw new Error(`Unexpected or unsafe archive entry path: ${entryName}`);
}

export interface BackupArchiveExport {
  kind: 'json' | 'zip';
  bytes: Buffer;
  contentType: string;
  extension: 'json' | 'zip';
  receiptCount: number;
}

/**
 * Exports an owner backup as `.json` when no receipts exist, or as a `.zip` archive
 * containing `backup.json` + `receipts/<fileName>` when receipt photos exist.
 */
export function buildBackupArchive(
  handle: DatabaseHandle,
  ownerId: string,
  databasePathOverride?: string
): BackupArchiveExport {
  const payload = exportOwnerBackup(handle, ownerId);
  const receipts = payload.transactionReceipts ?? [];
  const jsonBytes = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');

  if (receipts.length === 0) {
    return {
      kind: 'json',
      bytes: jsonBytes,
      contentType: 'application/json; charset=utf-8',
      extension: 'json',
      receiptCount: 0
    };
  }

  const files: Zippable = {
    'backup.json': new Uint8Array(jsonBytes)
  };

  let attachedCount = 0;
  for (const rc of receipts) {
    const fileBuf = readReceiptFile(ownerId, rc.fileName, databasePathOverride);
    if (fileBuf) {
      // Store already-compressed JPEG/PNG/WebP with level 0 to stay fast and compact
      files[`receipts/${rc.fileName}`] = [new Uint8Array(fileBuf), { level: 0 }];
      attachedCount += 1;
    }
  }

  const zipped = zipSync(files, { level: 6 });
  return {
    kind: 'zip',
    bytes: Buffer.from(zipped),
    contentType: 'application/zip',
    extension: 'zip',
    receiptCount: attachedCount
  };
}

export interface ExtractedBackupZip {
  payload: unknown;
  receiptFiles: Map<string, Buffer>;
}

/**
 * Extracts and validates a Peel `.zip` backup archive, rejecting oversized archives,
 * zip bombs, and any unsafe/unexpected entry paths.
 */
export function extractBackupZip(
  buf: Buffer | Uint8Array,
  limits?: {
    maxArchiveBytes?: number;
    maxUncompressedBytes?: number;
    maxEntries?: number;
  }
): ExtractedBackupZip {
  const maxArchiveBytes = limits?.maxArchiveBytes ?? MAX_ZIP_ARCHIVE_BYTES;
  const maxUncompressedBytes = limits?.maxUncompressedBytes ?? MAX_ZIP_UNCOMPRESSED_BYTES;
  const maxEntries = limits?.maxEntries ?? MAX_ZIP_ENTRIES;

  if (buf.byteLength > maxArchiveBytes) {
    throw new Error('Backup archive is too large.');
  }

  let entryCount = 0;
  let totalUncompressed = 0;

  const entries = unzipSync(buf instanceof Uint8Array ? buf : new Uint8Array(buf), {
    filter(file) {
      // Skip explicit directory entries like `receipts/`
      if (file.name === 'receipts/') return false;
      validateZipEntryPath(file.name);
      entryCount += 1;
      if (entryCount > maxEntries) {
        throw new Error('Backup archive has too many files.');
      }
      totalUncompressed += file.originalSize;
      if (totalUncompressed > maxUncompressedBytes) {
        throw new Error('Backup archive exceeds maximum uncompressed size.');
      }
      return true;
    }
  });

  // Double-check actual decompressed sizes in case headers lied
  let actualUncompressed = 0;
  for (const [name, data] of Object.entries(entries)) {
    validateZipEntryPath(name);
    actualUncompressed += data.byteLength;
    if (actualUncompressed > maxUncompressedBytes) {
      throw new Error('Backup archive exceeds maximum uncompressed size.');
    }
  }

  const backupJsonBytes = entries['backup.json'];
  if (!backupJsonBytes) {
    throw new Error('Backup archive is missing backup.json.');
  }

  const payload = JSON.parse(Buffer.from(backupJsonBytes).toString('utf8')) as unknown;
  const receiptFiles = new Map<string, Buffer>();

  for (const [name, data] of Object.entries(entries)) {
    if (name === 'backup.json') continue;
    const parsedPath = validateZipEntryPath(name);
    if (parsedPath !== 'backup') {
      receiptFiles.set(parsedPath.receiptFileName, Buffer.from(data));
    }
  }

  return { payload, receiptFiles };
}

/**
 * Restores an owner backup from raw bytes — supports both plain `.json` backups
 * (including older pre-Batch-4 backups) and `.zip` archives with receipt photos.
 */
export function restoreBackupFromBytes(
  handle: DatabaseHandle,
  ownerId: string,
  rawBytes: Buffer,
  databasePathOverride?: string
): {
  restored: ReturnType<typeof restoreOwnerBackup>;
  restoredTheme: string | undefined;
  restoredReceipts: number;
} {
  let payload: unknown;
  let receiptFiles = new Map<string, Buffer>();

  if (isZipBuffer(rawBytes)) {
    const extracted = extractBackupZip(rawBytes);
    payload = extracted.payload;
    receiptFiles = extracted.receiptFiles;
  } else {
    payload = JSON.parse(rawBytes.toString('utf8')) as unknown;
  }

  const restored = restoreOwnerBackup(handle, ownerId, payload);

  // Sync owner's receipt files on disk
  clearOwnerReceiptFiles(ownerId, databasePathOverride);
  let restoredReceipts = 0;
  for (const [fileName, fileBuf] of receiptFiles) {
    writeReceiptFile(ownerId, fileName, fileBuf, databasePathOverride);
    restoredReceipts += 1;
  }

  const restoredTheme = (payload as { settings?: { theme?: string } })?.settings?.theme;
  return { restored, restoredTheme, restoredReceipts };
}
