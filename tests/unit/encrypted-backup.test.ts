import { describe, expect, it } from 'vitest';
import { decryptBackupBytes, encryptBackupBytes } from '#lib/server/backup/encrypted';

describe('encrypted backups (scrypt + AES-256-GCM)', () => {
  it('encrypts and decrypts backup payloads and rejects wrong passphrases or tampering', () => {
    const sample = JSON.stringify({ format: 'peel-backup-v2', transactions: [{ id: '1' }] });
    const encrypted = encryptBackupBytes(sample, 'my-offline-backup-passphrase');

    expect(encrypted.toString('utf8')).not.toContain('peel-backup-v2');
    expect(decryptBackupBytes(encrypted, 'my-offline-backup-passphrase')).toBe(sample);

    expect(() => decryptBackupBytes(encrypted, 'wrong-passphrase-here')).toThrow();

    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;
    expect(() => decryptBackupBytes(tampered, 'my-offline-backup-passphrase')).toThrow();
  });
});
