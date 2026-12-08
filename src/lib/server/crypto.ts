import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { getEnv } from './env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getKeyBuffer(overrideHex?: string): Buffer {
  const hex = overrideHex ?? getEnv().secretsKeyHex;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(
      'SECRETS_KEY must be a 64-character hex string (32 bytes) in .env to encrypt/decrypt secrets.'
    );
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Encrypts a UTF-8 secret with AES-256-GCM.
 * Format: v1:<iv_base64>:<tag_base64>:<ciphertext_base64>
 */
export function encryptSecret(plaintext: string, keyHex?: string): string {
  const key = getKeyBuffer(keyHex);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string, keyHex?: string): string {
  const key = getKeyBuffer(keyHex);
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret format.');
  }
  const iv = Buffer.from(parts[1]!, 'base64');
  const tag = Buffer.from(parts[2]!, 'base64');
  const ciphertext = Buffer.from(parts[3]!, 'base64');
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}
