import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { addMonthsAnchored, diffDays, todayInTimezone } from '#lib/domain/dates';
import { checkSlidingRateLimit, resetRateLimitBuckets } from '#lib/server/auth/api-rate-limit';
import { beginTotpSetup, confirmTotpSetup } from '#lib/server/auth/totp';
import { createWebhook, deliverSingleWebhook } from '#lib/server/connections/webhooks';
import { createDatabase } from '#lib/server/db';
import { userSettings, webhooks } from '#lib/server/db/schema';
import { formatRedactedLogLine, writeLocalLog } from '#lib/server/logger';
import { sendTestEmail } from '#lib/server/notifications/center';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import { getStatsSummary } from '#lib/server/queries/stats';
import {
  attachTransactionReceipt,
  createTransaction,
  emptyTrash,
  listTransactionsPage,
  permanentlyDeleteTransaction,
  softDeleteTransaction,
  updateTransaction
} from '#lib/server/queries/transactions';
import { readReceiptFile, sanitizeReceiptImage, writeReceiptFile } from '#lib/server/receipts';
import { createInitialOwner } from '#lib/server/setup';
import { encryptSecret } from '#lib/server/crypto';

describe('Batch 8 Hardening: C1/H3/H4/H7 fixes, money edge cases, logger, and integrity CLI', () => {
  it('C1: preserves split-sum integrity when editing a split transaction or switching back to single category', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'c1user',
      password: 'c1-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const cats = listCategories(handle, userId);
    const food = cats.find((c) => c.name === 'Food')!;
    const shopping = cats.find((c) => c.name === 'Shopping')!;

    const { id } = createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 5000,
      date: '2026-12-05',
      description: 'Market',
      accountId: bank.id,
      splits: [
        { categoryId: food.id, amountCents: 3500 },
        { categoryId: shopping.id, amountCents: 1500 }
      ]
    });

    // Reject unbalanced split update
    expect(() =>
      updateTransaction(handle, userId, id, {
        type: 'expense',
        amountCents: 6000,
        date: '2026-12-05',
        description: 'Market',
        categoryId: null,
        accountId: bank.id,
        splits: [
          { categoryId: food.id, amountCents: 3500 },
          { categoryId: shopping.id, amountCents: 1500 }
        ]
      })
    ).toThrow(/exact total/i);

    // Valid updated split: €60 = €40 Food + €20 Shopping
    updateTransaction(handle, userId, id, {
      type: 'expense',
      amountCents: 6000,
      date: '2026-12-05',
      description: 'Market',
      categoryId: null,
      accountId: bank.id,
      splits: [
        { categoryId: food.id, amountCents: 4000 },
        { categoryId: shopping.id, amountCents: 2000 }
      ]
    });
    let stats = getStatsSummary(handle, userId, '2026-12-08', 'month');
    expect(stats.totalSpentCents).toBe(6000);
    expect(stats.categories.find((c) => c.name === 'Food')?.spentCents).toBe(4000);
    expect(stats.categories.find((c) => c.name === 'Shopping')?.spentCents).toBe(2000);

    // Switching back to single category clears stale splits cleanly
    updateTransaction(handle, userId, id, {
      type: 'expense',
      amountCents: 7000,
      date: '2026-12-05',
      description: 'Market',
      categoryId: food.id,
      accountId: bank.id,
      splits: null
    });
    stats = getStatsSummary(handle, userId, '2026-12-08', 'month');
    expect(stats.totalSpentCents).toBe(7000);
    expect(stats.categories.find((c) => c.name === 'Food')?.spentCents).toBe(7000);
    expect(stats.categories.find((c) => c.name === 'Shopping')).toBeUndefined();
    expect(listTransactionsPage(handle, userId, { limit: 10 }).items[0]?.splits).toBeUndefined();

    handle.sqlite.close();
  });

  it('H3: handles wrong/rotated SECRETS_KEY gracefully across TOTP, SMTP, and webhooks without unhandled 500s', async () => {
    const keyA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const keyB = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    process.env.SECRETS_KEY = keyA;

    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'keyuser',
      password: 'key-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    await beginTotpSetup(handle, userId, 'keyuser', keyA);
    const hookId = await createWebhook(handle, userId, {
      name: 'Signed Hook',
      preset: 'generic',
      url: 'http://127.0.0.1:9/hook',
      secret: 'whsec_original',
      allowPrivateNetwork: true,
      enabled: true
    });
    handle.db
      .update(userSettings)
      .set({
        smtpHost: '127.0.0.1',
        smtpPort: 2525,
        smtpUser: 'u',
        smtpPassEnc: encryptSecret('smtp-secret', keyA),
        smtpFrom: 'peel@localhost',
        smtpTo: 'user@localhost',
        smtpSecure: false
      })
      .where(eq(userSettings.ownerId, userId))
      .run();

    // Rotate to wrong SECRETS_KEY
    process.env.SECRETS_KEY = keyB;

    const totpRes = confirmTotpSetup(handle, userId, '123456', true, { secretsKeyHex: keyB });
    expect(totpRes.ok).toBe(false);
    if (!totpRes.ok) {
      expect(totpRes.error).toMatch(/SECRETS_KEY/i);
    }

    const hookRow = handle.db.select().from(webhooks).where(eq(webhooks.id, hookId)).get()!;
    const hookRes = await deliverSingleWebhook(hookRow, {
      eventType: 'test',
      title: 't',
      body: 'b',
      url: '/'
    });
    expect(hookRes.ok).toBe(false);
    expect(hookRes.error).toMatch(/SECRETS_KEY/i);

    const mailRes = await sendTestEmail(handle, userId);
    expect(mailRes.ok).toBe(false);
    expect(mailRes.error).toMatch(/SECRETS_KEY/i);

    handle.sqlite.close();
  });

  it('H4 & M2: permanent delete and empty trash unlink receipt files on disk and pass scripts/check-integrity.mjs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-h4-integrity-'));
    try {
      const dbPath = path.join(tmpDir, 'peel.db');
      const handle = createDatabase(dbPath);
      const { userId } = await createInitialOwner(handle, {
        username: 'rcuser',
        password: 'rc-password-1234',
        currencyCode: 'EUR',
        timezone: 'UTC'
      });
      const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;

      const makeReceiptTx = async (desc: string) => {
        const { id } = createTransaction(handle, userId, {
          type: 'expense',
          amountCents: 1000,
          date: '2026-12-08',
          description: desc,
          accountId: bank.id
        });
        const buf = await sharp({
          create: { width: 10, height: 10, channels: 3, background: { r: 50, g: 50, b: 50 } }
        })
          .jpeg()
          .toBuffer();
        const sanitized = await sanitizeReceiptImage(buf, 'image/jpeg');
        writeReceiptFile(userId, sanitized.fileName, sanitized.buffer, dbPath);
        attachTransactionReceipt(handle, userId, id, sanitized);
        return { id, fileName: sanitized.fileName };
      };

      const tx1 = await makeReceiptTx('Delete One');
      const tx2 = await makeReceiptTx('Empty Trash');

      expect(readReceiptFile(userId, tx1.fileName, dbPath)).not.toBeNull();
      permanentlyDeleteTransaction(handle, userId, tx1.id, dbPath);
      expect(readReceiptFile(userId, tx1.fileName, dbPath)).toBeNull();

      softDeleteTransaction(handle, userId, tx2.id);
      emptyTrash(handle, userId, dbPath);
      expect(readReceiptFile(userId, tx2.fileName, dbPath)).toBeNull();

      handle.sqlite.close();

      // Run real scripts/check-integrity.mjs against the DB
      const out = execFileSync(process.execPath, ['scripts/check-integrity.mjs'], {
        env: { ...process.env, DATABASE_PATH: dbPath },
        encoding: 'utf8'
      });
      expect(JSON.parse(out).ok).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('H7, M3 & Money edge cases: sliding rate limiter, redacted rotating logger, month-ends, leap years, DST, and timezones', () => {
    // H7 rate limiter
    resetRateLimitBuckets();
    const t0 = 1_700_000_000_000;
    expect(checkSlidingRateLimit('ip1', { maxRequests: 2, windowMs: 60_000, now: t0 }).allowed).toBe(true);
    expect(checkSlidingRateLimit('ip1', { maxRequests: 2, windowMs: 60_000, now: t0 + 100 }).allowed).toBe(true);
    const blocked = checkSlidingRateLimit('ip1', { maxRequests: 2, windowMs: 60_000, now: t0 + 200 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(59);
    // Window expires cleanly
    expect(checkSlidingRateLimit('ip1', { maxRequests: 2, windowMs: 60_000, now: t0 + 61_000 }).allowed).toBe(true);

    // M3 redacted rotating logger
    const line = formatRedactedLogLine('warn', 'Auth failed for Bearer secret123 peel_live_abc', {
      password: 'my-password',
      amountCents: 99999,
      safeField: 'ok'
    });
    expect(line).not.toContain('secret123');
    expect(line).not.toContain('peel_live_abc');
    expect(line).not.toContain('my-password');
    expect(line).not.toContain('99999');
    expect(line).toContain('[REDACTED]');

    const tmpLog = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-log-rot-'));
    try {
      const fakeDb = path.join(tmpLog, 'peel.db');
      writeLocalLog('info', 'line1', { a: 1 }, { databasePathOverride: fakeDb, maxBytes: 50 });
      writeLocalLog('info', 'line2', { a: 2 }, { databasePathOverride: fakeDb, maxBytes: 50 });
      const logFiles = fs.readdirSync(path.join(tmpLog, 'logs'));
      expect(logFiles).toContain('peel.log');
      expect(logFiles).toContain('peel.log.1');
    } finally {
      fs.rmSync(tmpLog, { recursive: true, force: true });
    }

    // Money / calendar edge cases: month ends, leap year, DST transitions, timezones
    expect(addMonthsAnchored('2027-01-31', 1)).toBe('2027-02-28'); // non-leap year
    expect(addMonthsAnchored('2028-01-31', 1)).toBe('2028-02-29'); // leap year
    expect(addMonthsAnchored('2028-02-29', 12)).toBe('2029-02-28'); // leap -> non-leap
    // DST spring-forward day in Europe/Berlin (2026-03-29) and America/New_York (2026-03-08)
    expect(diffDays('2026-03-30', '2026-03-28')).toBe(2);
    expect(diffDays('2026-10-26', '2026-10-24')).toBe(2); // DST fall-back
    // Timezone date formatting stays valid YYYY-MM-DD across extreme zones
    expect(todayInTimezone('Pacific/Kiritimati')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayInTimezone('Pacific/Pago_Pago')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
