import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { todayInTimezone } from '#lib/domain/dates';
import type { DatabaseHandle } from '../db';
import { userSettings } from '../db/schema';
import { getEnv } from '../env';
import { buildBackupArchive } from './zip';

const MAGIC = Buffer.from('PEELENC1', 'ascii'); // 8 bytes
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

/**
 * Encrypts raw backup bytes (UTF-8 JSON or `.zip` archive) using scrypt + AES-256-GCM.
 * Binary format: [8B magic "PEELENC1"][16B salt][12B iv][16B authTag][ciphertext]
 */
export function encryptBackupRawBytes(plaintext: Buffer, passphrase: string): Buffer {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Backup passphrase must be at least 8 characters.');
  }
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN });
  cipher.setAAD(MAGIC);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, encrypted]);
}

export function decryptBackupRawBytes(data: Buffer, passphrase: string): Buffer {
  const headerLen = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
  if (data.length < headerLen || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Not a valid Peel encrypted backup file.');
  }
  let offset = MAGIC.length;
  const salt = data.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = data.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const tag = data.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = data.subarray(offset);

  const key = deriveKey(passphrase, salt);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN });
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function encryptBackupBytes(plaintextJson: string, passphrase: string): Buffer {
  return encryptBackupRawBytes(Buffer.from(plaintextJson, 'utf8'), passphrase);
}

export function decryptBackupBytes(data: Buffer, passphrase: string): string {
  return decryptBackupRawBytes(data, passphrase).toString('utf8');
}

export function getBackupDirectory(): string {
  const { databasePath } = getEnv();
  return path.join(path.dirname(databasePath), 'backups');
}

export function runEncryptedBackupToDisk(
  handle: DatabaseHandle,
  ownerId: string,
  passphraseOverride?: string
): { filePath: string; fileName: string; bytes: number; pruned: number } {
  const passphrase = (passphraseOverride ?? process.env.BACKUP_PASSPHRASE ?? '').trim();
  if (passphrase.length < 8) {
    throw new Error('Set BACKUP_PASSPHRASE (at least 8 characters) in .env to run encrypted backups.');
  }

  const settings = handle.db
    .select({
      timezone: userSettings.timezone,
      retention: userSettings.autoBackupRetention
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const today = todayInTimezone(settings?.timezone ?? 'UTC');
  const retention = Math.max(1, Math.min(365, settings?.retention ?? 14));

  const archive = buildBackupArchive(handle, ownerId);
  const encrypted = encryptBackupRawBytes(archive.bytes, passphrase);

  const backupDir = getBackupDirectory();
  fs.mkdirSync(backupDir, { recursive: true });
  const fileName = `peel-auto-${today}.peelenc`;
  const filePath = path.join(backupDir, fileName);
  fs.writeFileSync(filePath, encrypted);

  // Prune old backups beyond retention count
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('peel-auto-') && f.endsWith('.peelenc'))
    .sort()
    .reverse();

  let pruned = 0;
  for (const oldFile of files.slice(retention)) {
    fs.rmSync(path.join(backupDir, oldFile), { force: true });
    pruned += 1;
  }

  return { filePath, fileName, bytes: encrypted.length, pruned };
}

export function listEncryptedBackupsOnDisk(): Array<{
  fileName: string;
  sizeBytes: number;
  modifiedAt: number;
}> {
  const dir = getBackupDirectory();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.peelenc'))
    .map((fileName) => {
      const stat = fs.statSync(path.join(dir, fileName));
      return { fileName, sizeBytes: stat.size, modifiedAt: stat.mtimeMs };
    })
    .sort((a, b) => b.modifiedAt - a.modifiedAt);
}
