import { describe, expect, it } from 'vitest';
import {
  beginTotpSetup,
  confirmTotpSetup,
  disableTotp,
  generateTotpCode,
  getTwoFactorStatus,
  verifyTotpCode,
  verifyTwoFactorLoginCode
} from '#lib/server/auth/totp';
import { createDatabase } from '#lib/server/db';
import { userTwoFactor } from '#lib/server/db/schema';
import { createInitialOwner } from '#lib/server/setup';
import { eq } from 'drizzle-orm';

const TEST_SECRETS_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('Batch 3 — TOTP, recovery codes, replay protection & rate limiting', () => {
  it('encrypts TOTP secret with SECRETS_KEY, requires recovery confirmation + valid code, rejects reused/expired codes, and rate limits', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'secuser',
      password: 'sec-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const t0 = 1_796_760_000_000; // aligned timestamp
    const setup = await beginTotpSetup(handle, userId, 'secuser', TEST_SECRETS_KEY);
    expect(setup.qrSvg).toContain('<svg');
    expect(setup.recoveryCodes).toHaveLength(8);
    expect(getTwoFactorStatus(handle, userId).enabled).toBe(false);

    // Raw secret MUST NOT be stored in plaintext in SQLite
    const rawRow = handle.db
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.ownerId, userId))
      .get();
    expect(rawRow?.totpSecretEnc.startsWith('v1:')).toBe(true);
    expect(rawRow?.totpSecretEnc).not.toContain(setup.secret);

    // 1. Cannot enable without confirming recovery codes seen
    const validCode0 = generateTotpCode(setup.secret, t0);
    const noSeen = confirmTotpSetup(handle, userId, validCode0, false, {
      nowMs: t0,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(noSeen.ok).toBe(false);
    expect(getTwoFactorStatus(handle, userId).enabled).toBe(false);

    // 2. Valid code + recoveryCodesSeen=true enables 2FA
    const okConfirm = confirmTotpSetup(handle, userId, validCode0, true, {
      nowMs: t0,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(okConfirm.ok).toBe(true);
    expect(getTwoFactorStatus(handle, userId)).toEqual({
      enabled: true,
      remainingRecoveryCodes: 8
    });

    // 3. Reusing the exact same TOTP code in the same 30s window is REJECTED
    const reused = verifyTwoFactorLoginCode(handle, userId, validCode0, '10.0.0.1', {
      nowMs: t0 + 5_000,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(reused.ok).toBe(false);
    if (!reused.ok) expect(reused.error).toMatch(/already used/i);

    // 4. Expired code (2 steps = 60+ seconds old) is REJECTED
    const expiredCheck = verifyTotpCode(setup.secret, validCode0, { nowMs: t0 + 90_000 });
    expect(expiredCheck.valid).toBe(false);

    // 5. Fresh code in next 30s step succeeds
    const validCode1 = generateTotpCode(setup.secret, t0 + 30_000);
    const fresh = verifyTwoFactorLoginCode(handle, userId, validCode1, '10.0.0.1', {
      nowMs: t0 + 30_000,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(fresh.ok).toBe(true);

    // 6. One-time recovery code works ONCE and is rejected if reused
    const recCode = setup.recoveryCodes[0]!;
    const recOk = verifyTwoFactorLoginCode(handle, userId, recCode, '10.0.0.2', {
      useRecoveryCode: true,
      nowMs: t0 + 60_000,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(recOk.ok).toBe(true);
    expect(getTwoFactorStatus(handle, userId).remainingRecoveryCodes).toBe(7);

    const recReuse = verifyTwoFactorLoginCode(handle, userId, recCode, '10.0.0.2', {
      useRecoveryCode: true,
      nowMs: t0 + 61_000,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(recReuse.ok).toBe(false);

    // 7. Rate limiting: 5 failed attempts from same IP -> 6th returns 429
    for (let i = 0; i < 5; i++) {
      const failRes = verifyTwoFactorLoginCode(handle, userId, '000000', '10.0.0.9', {
        nowMs: t0 + 120_000 + i * 1000,
        secretsKeyHex: TEST_SECRETS_KEY
      });
      expect(failRes.ok).toBe(false);
    }
    const limited = verifyTwoFactorLoginCode(handle, userId, '000000', '10.0.0.9', {
      nowMs: t0 + 130_000,
      secretsKeyHex: TEST_SECRETS_KEY
    });
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.status).toBe(429);

    // 8. Disabling clears TOTP & recovery codes
    disableTotp(handle, userId);
    expect(getTwoFactorStatus(handle, userId)).toEqual({
      enabled: false,
      remainingRecoveryCodes: 0
    });

    handle.sqlite.close();
  });
});
