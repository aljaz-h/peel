import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getEnv } from './env';

export const MAX_RECEIPT_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_RECEIPT_DIMENSION = 2000;

const SAFE_RECEIPT_NAME_RE = /^[a-f0-9-]{8,64}\.(jpg|png|webp)$/;

export function getReceiptsRootDir(databasePathOverride?: string): string {
  const dbPath = databasePathOverride ?? getEnv().databasePath;
  if (dbPath === ':memory:') {
    return path.join(process.cwd(), 'data', 'receipts-memory-test');
  }
  return path.join(path.dirname(dbPath), 'receipts');
}

export function getOwnerReceiptsDir(ownerId: string, databasePathOverride?: string): string {
  if (!ownerId || ownerId.includes('/') || ownerId.includes('\\') || ownerId.includes('..')) {
    throw new Error('Invalid owner identifier.');
  }
  return path.join(getReceiptsRootDir(databasePathOverride), ownerId);
}

export function isSafeReceiptFileName(fileName: string): boolean {
  return SAFE_RECEIPT_NAME_RE.test(fileName);
}

export function resolveReceiptFilePath(
  ownerId: string,
  fileName: string,
  databasePathOverride?: string
): string {
  if (!isSafeReceiptFileName(fileName)) {
    throw new Error('Unsafe receipt filename.');
  }
  const ownerDir = path.resolve(getOwnerReceiptsDir(ownerId, databasePathOverride));
  const fullPath = path.resolve(ownerDir, fileName);
  if (!fullPath.startsWith(ownerDir + path.sep)) {
    throw new Error('Path traversal rejected.');
  }
  return fullPath;
}

export interface SanitizedReceiptResult {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  width: number;
  height: number;
  buffer: Buffer;
}

/**
 * Sanitizes an uploaded receipt image:
 * - Enforces MAX_RECEIPT_UPLOAD_BYTES (10 MB)
 * - Auto-rotates pixels based on EXIF Orientation (`sharp(buf).rotate()`)
 * - Strips ALL metadata (EXIF, GPS coordinates, camera model, ICC/IPTC/XMP)
 * - Caps dimensions at MAX_RECEIPT_DIMENSION (2000px) without enlarging
 * - Normalizes output to JPEG (or PNG/WebP)
 *
 * iPhone HEIC handling:
 * - On iOS Safari, `<input type="file" accept="image/jpeg,image/png,image/webp">` automatically
 *   converts HEIC photos to JPEG on the device before upload.
 * - If a raw `.heic`/`.heif` file is uploaded directly (e.g. from desktop), prebuilt libvips
 *   builds without HEVC codecs may reject it; we detect that and return a clear message.
 */
export async function sanitizeReceiptImage(
  rawBuffer: Buffer,
  originalMimeType?: string
): Promise<SanitizedReceiptResult> {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new Error('Receipt file is empty.');
  }
  if (rawBuffer.length > MAX_RECEIPT_UPLOAD_BYTES) {
    throw new Error('Receipt photo is too large (maximum 10 MB).');
  }

  const lowerMime = (originalMimeType ?? '').toLowerCase();
  const looksLikeHeic =
    lowerMime.includes('heic') ||
    lowerMime.includes('heif') ||
    (rawBuffer.length > 12 &&
      rawBuffer.subarray(4, 8).toString('ascii') === 'ftyp' &&
      ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(
        rawBuffer.subarray(8, 12).toString('ascii')
      ));

  try {
    // `.rotate()` with no arguments applies EXIF Orientation to the pixel buffer and clears
    // the orientation tag. Not calling `.withMetadata()` strips ALL EXIF/GPS/IPTC/XMP metadata.
    const base = sharp(rawBuffer, { failOn: 'error', limitInputPixels: 40_000_000 })
      .rotate()
      .resize({
        width: MAX_RECEIPT_DIMENSION,
        height: MAX_RECEIPT_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true
      });

    let outFormat: 'jpg' | 'png' | 'webp' = 'jpg';
    let mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';

    if (lowerMime === 'image/png') {
      outFormat = 'png';
      mimeType = 'image/png';
    } else if (lowerMime === 'image/webp') {
      outFormat = 'webp';
      mimeType = 'image/webp';
    }

    const pipeline =
      outFormat === 'png'
        ? base.png({ compressionLevel: 8 })
        : outFormat === 'webp'
          ? base.webp({ quality: 82 })
          : base.jpeg({ quality: 82, mozjpeg: true });

    const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

    return {
      fileName: `${randomUUID()}.${outFormat}`,
      mimeType,
      sizeBytes: data.length,
      width: info.width,
      height: info.height,
      buffer: data
    };
  } catch (err) {
    if (looksLikeHeic) {
      throw new Error(
        'Raw HEIC/HEIF photos are not supported by this server build. On iPhone, upload via Safari (auto-converts to JPEG) or export as JPEG ("Most Compatible").'
      );
    }
    const msg = err instanceof Error ? err.message : 'Unsupported image';
    throw new Error(`Could not process receipt image: ${msg}`);
  }
}

export function writeReceiptFile(
  ownerId: string,
  fileName: string,
  buffer: Buffer,
  databasePathOverride?: string
): string {
  const fullPath = resolveReceiptFilePath(ownerId, fileName, databasePathOverride);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);
  return fullPath;
}

export function readReceiptFile(
  ownerId: string,
  fileName: string,
  databasePathOverride?: string
): Buffer | null {
  const fullPath = resolveReceiptFilePath(ownerId, fileName, databasePathOverride);
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath);
}

export function deleteReceiptFile(
  ownerId: string,
  fileName: string,
  databasePathOverride?: string
): void {
  try {
    const fullPath = resolveReceiptFilePath(ownerId, fileName, databasePathOverride);
    if (fs.existsSync(fullPath)) {
      fs.rmSync(fullPath, { force: true });
    }
  } catch {
    // ignore invalid/missing paths during cleanup
  }
}

export function clearOwnerReceiptFiles(ownerId: string, databasePathOverride?: string): void {
  try {
    const dir = getOwnerReceiptsDir(ownerId, databasePathOverride);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
}
