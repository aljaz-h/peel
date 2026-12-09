import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, lt } from 'drizzle-orm';
import QRCode from 'qrcode';
import { decryptSecret, encryptSecret } from '../crypto';
import type { DatabaseHandle } from '../db';
import { authChallenges, recoveryCodes, userTwoFactor } from '../db/schema';
import { checkLoginRateLimit, recordLoginAttempt } from './rate-limit';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const PENDING_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20)); // 160-bit RFC 4226/6238 secret
}

export function totpStepForTime(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

export function generateTotpCodeForStep(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

export function generateTotpCode(secretBase32: string, nowMs = Date.now()): string {
  return generateTotpCodeForStep(secretBase32, totpStepForTime(nowMs));
}

function safeCodeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code within ±1 step (±30s skew).
 * Rejects any code whose time-step <= `lastUsedStep` to prevent replay attacks.
 */
export function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  options?: { nowMs?: number; lastUsedStep?: number | null }
): { valid: true; step: number } | { valid: false; reason: 'invalid' | 'reused' } {
  const clean = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) {
    return { valid: false, reason: 'invalid' };
  }
  const currentStep = totpStepForTime(options?.nowMs ?? Date.now());
  const lastUsed = options?.lastUsedStep ?? null;

  for (const delta of [0, -1, 1]) {
    const candidateStep = currentStep + delta;
    if (candidateStep < 0) continue;
    const expected = generateTotpCodeForStep(secretBase32, candidateStep);
    if (safeCodeEqual(clean, expected)) {
      if (lastUsed !== null && candidateStep <= lastUsed) {
        return { valid: false, reason: 'reused' };
      }
      return { valid: true, step: candidateStep };
    }
  }
  return { valid: false, reason: 'invalid' };
}

export function buildOtpAuthUri(username: string, secretBase32: string, issuer = 'Peel'): string {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateLocalQrSvg(otpAuthUri: string): Promise<string> {
  return QRCode.toString(otpAuthUri, {
    type: 'svg',
    margin: 2,
    width: 220,
    color: { dark: '#14170C', light: '#FFFFFF' }
  });
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(raw: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(raw), 'utf8').digest('hex');
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(8);
    let chars = '';
    for (let j = 0; j < 8; j++) {
      chars += RECOVERY_ALPHABET[bytes[j]! % RECOVERY_ALPHABET.length];
    }
    codes.push(`${chars.slice(0, 4)}-${chars.slice(4, 8)}`);
  }
  return codes;
}

export function getTwoFactorStatus(
  handle: DatabaseHandle,
  ownerId: string
): { enabled: boolean; remainingRecoveryCodes: number } {
  const row = handle.db
    .select({ enabled: userTwoFactor.enabled })
    .from(userTwoFactor)
    .where(eq(userTwoFactor.ownerId, ownerId))
    .get();

  if (!row?.enabled) {
    return { enabled: false, remainingRecoveryCodes: 0 };
  }

  const unused = handle.db
    .select({ id: recoveryCodes.id })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.ownerId, ownerId), isNull(recoveryCodes.usedAt)))
    .all();

  return { enabled: true, remainingRecoveryCodes: unused.length };
}

/**
 * Starts TOTP setup: stores encrypted secret (`enabled = false`) and hashed recovery codes,
 * returning the local QR SVG, manual base32 secret, and plaintext recovery codes to display once.
 */
export async function beginTotpSetup(
  handle: DatabaseHandle,
  ownerId: string,
  username: string,
  secretsKeyHex?: string
): Promise<{ secret: string; otpAuthUri: string; qrSvg: string; recoveryCodes: string[] }> {
  const existing = handle.db
    .select({ enabled: userTwoFactor.enabled })
    .from(userTwoFactor)
    .where(eq(userTwoFactor.ownerId, ownerId))
    .get();

  if (existing?.enabled) {
    throw new Error('TWO_FACTOR_ALREADY_ENABLED');
  }

  const secret = generateTotpSecret();
  const totpSecretEnc = encryptSecret(secret, secretsKeyHex);
  const plainCodes = generateRecoveryCodes(8);
  const now = Date.now();

  const tx = handle.sqlite.transaction(() => {
    handle.db.delete(userTwoFactor).where(eq(userTwoFactor.ownerId, ownerId)).run();
    handle.db.delete(recoveryCodes).where(eq(recoveryCodes.ownerId, ownerId)).run();

    handle.db
      .insert(userTwoFactor)
      .values({
        ownerId,
        totpSecretEnc,
        enabled: false,
        lastUsedStep: null,
        createdAt: now,
        updatedAt: now
      })
      .run();

    for (const c of plainCodes) {
      handle.db
        .insert(recoveryCodes)
        .values({
          id: randomUUID(),
          ownerId,
          codeHash: hashRecoveryCode(c),
          usedAt: null,
          createdAt: now
        })
        .run();
    }
  });
  tx();

  const otpAuthUri = buildOtpAuthUri(username, secret);
  const qrSvg = await generateLocalQrSvg(otpAuthUri);
  return { secret, otpAuthUri, qrSvg, recoveryCodes: plainCodes };
}

/**
 * Enables TOTP ONLY after the user confirms they have seen recovery codes AND
 * supplies a valid 6-digit code from their authenticator app.
 */
export function confirmTotpSetup(
  handle: DatabaseHandle,
  ownerId: string,
  code: string,
  recoveryCodesSeen: boolean,
  options?: { nowMs?: number; secretsKeyHex?: string }
): { ok: true } | { ok: false; error: string } {
  if (!recoveryCodesSeen) {
    return { ok: false, error: 'Confirm you have saved your recovery codes first.' };
  }
  const row = handle.db
    .select()
    .from(userTwoFactor)
    .where(eq(userTwoFactor.ownerId, ownerId))
    .get();
  if (!row) {
    return { ok: false, error: 'Start two-factor setup first.' };
  }
  if (row.enabled) {
    return { ok: false, error: 'Two-factor authentication is already enabled.' };
  }

  let secret: string;
  try {
    secret = decryptSecret(row.totpSecretEnc, options?.secretsKeyHex);
  } catch {
    return {
      ok: false,
      error:
        'Could not decrypt two-factor secret. Check that SECRETS_KEY matches the key used when setup started.'
    };
  }
  const check = verifyTotpCode(secret, code, {
    nowMs: options?.nowMs,
    lastUsedStep: row.lastUsedStep
  });
  if (!check.valid) {
    return {
      ok: false,
      error:
        check.reason === 'reused'
          ? 'That code was already used. Wait for the next 6-digit code.'
          : 'Invalid 6-digit code. Check your authenticator app and try again.'
    };
  }

  handle.db
    .update(userTwoFactor)
    .set({
      enabled: true,
      lastUsedStep: check.step,
      updatedAt: options?.nowMs ?? Date.now()
    })
    .where(eq(userTwoFactor.ownerId, ownerId))
    .run();

  return { ok: true };
}

export function disableTotp(handle: DatabaseHandle, ownerId: string): void {
  const tx = handle.sqlite.transaction(() => {
    handle.db.delete(userTwoFactor).where(eq(userTwoFactor.ownerId, ownerId)).run();
    handle.db.delete(recoveryCodes).where(eq(recoveryCodes.ownerId, ownerId)).run();
    handle.db
      .delete(authChallenges)
      .where(and(eq(authChallenges.ownerId, ownerId), eq(authChallenges.kind, '2fa_login')))
      .run();
  });
  tx();
}

export function createPendingTwoFactorChallenge(
  handle: DatabaseHandle,
  ownerId: string,
  persistent: boolean,
  now = Date.now()
): { id: string; expiresAt: number } {
  // Prune expired challenges
  handle.db.delete(authChallenges).where(lt(authChallenges.expiresAt, now)).run();
  const id = randomUUID();
  const expiresAt = now + PENDING_CHALLENGE_TTL_MS;
  handle.db
    .insert(authChallenges)
    .values({
      id,
      ownerId,
      kind: '2fa_login',
      challenge: randomBytes(16).toString('base64url'),
      persistent,
      expiresAt,
      createdAt: now
    })
    .run();
  return { id, expiresAt };
}

export function getPendingTwoFactorChallenge(
  handle: DatabaseHandle,
  challengeId: string,
  now = Date.now()
): { id: string; ownerId: string; persistent: boolean } | null {
  const row = handle.db
    .select()
    .from(authChallenges)
    .where(and(eq(authChallenges.id, challengeId), eq(authChallenges.kind, '2fa_login')))
    .get();
  if (!row || !row.ownerId || now >= row.expiresAt) {
    if (row) handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();
    return null;
  }
  return { id: row.id, ownerId: row.ownerId, persistent: row.persistent };
}

export function deleteAuthChallenge(handle: DatabaseHandle, challengeId: string): void {
  handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();
}

/**
 * Verifies either a 6-digit TOTP code (with replay protection) OR a one-time recovery code.
 * Enforces rate limiting via `login_attempts` (5 failed attempts / 15 min -> 429).
 */
export function verifyTwoFactorLoginCode(
  handle: DatabaseHandle,
  ownerId: string,
  rawCode: string,
  clientIp: string,
  options?: { useRecoveryCode?: boolean; nowMs?: number; secretsKeyHex?: string }
):
  | { ok: true; usedRecoveryCode: boolean }
  | { ok: false; status: 400 | 401 | 429 | 500; error: string } {
  const now = options?.nowMs ?? Date.now();
  const rateKey = `2fa:${ownerId}`;
  const limit = checkLoginRateLimit(handle.db, clientIp, rateKey, now);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return {
      ok: false,
      status: 429,
      error: `Too many failed codes. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
    };
  }

  const row = handle.db
    .select()
    .from(userTwoFactor)
    .where(eq(userTwoFactor.ownerId, ownerId))
    .get();
  if (!row?.enabled) {
    return { ok: false, status: 400, error: 'Two-factor authentication is not enabled.' };
  }

  if (options?.useRecoveryCode) {
    const hash = hashRecoveryCode(rawCode);
    const match = handle.db
      .select({ id: recoveryCodes.id })
      .from(recoveryCodes)
      .where(
        and(
          eq(recoveryCodes.ownerId, ownerId),
          eq(recoveryCodes.codeHash, hash),
          isNull(recoveryCodes.usedAt)
        )
      )
      .get();

    if (!match) {
      recordLoginAttempt(handle.db, clientIp, rateKey, false, now);
      return { ok: false, status: 401, error: 'Invalid or already-used recovery code.' };
    }

    handle.db
      .update(recoveryCodes)
      .set({ usedAt: now })
      .where(eq(recoveryCodes.id, match.id))
      .run();
    recordLoginAttempt(handle.db, clientIp, rateKey, true, now);
    return { ok: true, usedRecoveryCode: true };
  }

  let secret: string;
  try {
    secret = decryptSecret(row.totpSecretEnc, options?.secretsKeyHex);
  } catch {
    return {
      ok: false,
      status: 500,
      error:
        'Two-factor secret could not be decrypted. Check SECRETS_KEY or recover access with scripts/reset-2fa.mjs.'
    };
  }
  const check = verifyTotpCode(secret, rawCode, {
    nowMs: now,
    lastUsedStep: row.lastUsedStep
  });
  if (!check.valid) {
    recordLoginAttempt(handle.db, clientIp, rateKey, false, now);
    return {
      ok: false,
      status: 401,
      error:
        check.reason === 'reused'
          ? 'That code was already used. Wait for the next 6-digit code.'
          : 'Invalid or expired 6-digit code.'
    };
  }

  handle.db
    .update(userTwoFactor)
    .set({ lastUsedStep: check.step, updatedAt: now })
    .where(eq(userTwoFactor.ownerId, ownerId))
    .run();
  recordLoginAttempt(handle.db, clientIp, rateKey, true, now);
  return { ok: true, usedRecoveryCode: false };
}
