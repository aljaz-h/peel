import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { decryptBackupRawBytes, encryptBackupRawBytes } from '#lib/server/backup/encrypted';
import { buildBackupArchive, isZipBuffer, restoreBackupFromBytes } from '#lib/server/backup/zip';
import { createDatabase, ensureFtsSetup } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories, setCategoryMonthlyLimit } from '#lib/server/queries/categories';
import {
  getNoSpendStreakForOwner,
  getWeeklyCheckinData,
  updateCheckinAndFunSettings
} from '#lib/server/queries/checkins';
import { createDebt, listDebtsWithPayments, recordDebtPayment } from '#lib/server/queries/debts';
import { createFavorite, listFavorites } from '#lib/server/queries/favorites';
import {
  dismissSpottedSubscription,
  getCategoryLimitsForMonth,
  setRuleCushionEnabled
} from '#lib/server/queries/planning';
import { createRecurringRule, listRecurringRuleSpecs } from '#lib/server/queries/recurring';
import {
  attachTransactionReceipt,
  createTransaction,
  listTransactionsPage
} from '#lib/server/queries/transactions';
import { readReceiptFile, sanitizeReceiptImage, writeReceiptFile } from '#lib/server/receipts';
import { createInitialOwner } from '#lib/server/setup';

describe('Final verification: direct Batch-2 -> Batch-5 upgrade and all-features backup restore', () => {
  it('upgrades a populated Batch-2 DB (0000..0004) directly to Batch-5 (0007) with pre-migration backup and unchanged balances/counts', () => {
    const tmpUpgrade = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-upgrade-b2-to-b5-'));
    try {
      const upDbPath = path.join(tmpUpgrade, 'peel.db');
      const rawDb = new Database(upDbPath);
      rawDb.pragma('foreign_keys = ON');

      const drizzleDir = path.resolve(process.cwd(), 'drizzle');
      const b2Migrations = [
        '0000_sour_invaders.sql',
        '0001_great_blue_marvel.sql',
        '0002_supreme_doorman.sql',
        '0003_bored_dragon_lord.sql',
        '0004_chunky_gauntlet.sql'
      ];
      const journal = JSON.parse(
        fs.readFileSync(path.join(drizzleDir, 'meta/_journal.json'), 'utf8')
      ) as { entries: Array<{ when: number }> };

      rawDb.exec(
        'CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)'
      );
      rawDb.pragma('foreign_keys = OFF');
      for (let i = 0; i < b2Migrations.length; i++) {
        const sqlText = fs.readFileSync(path.join(drizzleDir, b2Migrations[i]!), 'utf8');
        for (const stmt of sqlText.split('--> statement-breakpoint')) {
          if (stmt.trim()) rawDb.exec(stmt);
        }
        rawDb
          .prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)')
          .run(`b2-hash-${i}`, journal.entries[i]!.when);
      }
      rawDb.pragma('foreign_keys = ON');
      ensureFtsSetup(rawDb);

      const now = Date.now();
      rawDb
        .prepare(
          'INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run('u-b2', 'b2user', 'hash', now, now);
      rawDb
        .prepare('INSERT INTO user_settings (owner_id, updated_at) VALUES (?, ?)')
        .run('u-b2', now);
      rawDb
        .prepare(
          'INSERT INTO accounts (id, owner_id, name, type, starting_balance_cents, is_spendable, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run('a-bank', 'u-b2', 'Bank', 'checking', 100000, 1, 0, now, now);
      rawDb
        .prepare(
          'INSERT INTO categories (id, owner_id, name, kind, monthly_limit_cents, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run('c-food', 'u-b2', 'Food', 'expense', 30000, 0, now);
      rawDb
        .prepare(
          'INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, category_id, account_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run('t-1', 'u-b2', 'expense', -2450, '2026-12-05', 'Groceries', 'c-food', 'a-bank', now, now);
      rawDb
        .prepare(
          'INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, category_id, account_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run('t-2', 'u-b2', 'adjustment', 500, '2026-12-06', 'Balance check', null, 'a-bank', now, now);
      rawDb
        .prepare(
          'INSERT INTO favorites (id, owner_id, name, type, amount_cents, category_id, account_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run('f-1', 'u-b2', 'Coffee', 'expense', 350, 'c-food', 'a-bank', 0, now, now);

      const beforeBal = (
        rawDb
          .prepare(
            'SELECT starting_balance_cents + COALESCE((SELECT SUM(signed_amount_cents) FROM transactions WHERE account_id = accounts.id), 0) AS b FROM accounts WHERE id = ?'
          )
          .get('a-bank') as { b: number }
      ).b;
      const beforeTx = (
        rawDb.prepare('SELECT count(*) as c FROM transactions').get() as { c: number }
      ).c;
      rawDb.close();

      // Upgrade directly from Batch 2 -> Batch 5
      const upgraded = createDatabase(upDbPath);
      const afterMig = (
        upgraded.sqlite.prepare('SELECT count(*) as c FROM __drizzle_migrations').get() as {
          c: number;
        }
      ).c;
      const afterBal = listAccountsWithBalances(upgraded, 'u-b2')[0]!.balanceCents;
      const afterTx = (
        upgraded.sqlite.prepare('SELECT count(*) as c FROM transactions').get() as { c: number }
      ).c;
      const preBackups = fs
        .readdirSync(path.join(tmpUpgrade, 'backups'))
        .filter((f) => f.includes('pre-migration'));
      const ftsHit = listTransactionsPage(upgraded, 'u-b2', { q: 'Groceries' }).items.length;

      expect(afterMig).toBe(10);
      expect(afterBal).toBe(beforeBal);
      expect(afterTx).toBe(beforeTx);
      expect(preBackups.length).toBeGreaterThanOrEqual(1);
      expect(ftsHit).toBe(1);

      upgraded.sqlite.close();
    } finally {
      try {
        fs.rmSync(tmpUpgrade, { recursive: true, force: true });
      } catch {
        // ignore Windows temp lock on failure
      }
    }
  });

  it('exports and restores an encrypted .peelenc ZIP backup containing every Batch 1–5 feature', async () => {
    const tmpSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-all-src-'));
    const tmpDst = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-all-dst-'));
    try {
      const srcDbPath = path.join(tmpSrc, 'peel.db');
      const src = createDatabase(srcDbPath);
      const { userId: u1 } = await createInitialOwner(src, {
        username: 'fulluser',
        password: 'full-password-1234',
        currencyCode: 'EUR',
        timezone: 'UTC'
      });
      const bank = listAccountsWithBalances(src, u1).find((a) => a.name === 'Bank')!;
      const cats = listCategories(src, u1);
      const food = cats.find((c) => c.name === 'Food')!;
      const shopping = cats.find((c) => c.name === 'Shopping')!;

      // Batch 1
      createFavorite(src, u1, {
        name: 'Coffee',
        type: 'expense',
        amountCents: 350,
        categoryId: food.id,
        accountId: bank.id
      });
      createTransaction(src, u1, {
        type: 'adjustment',
        signedAmountCents: 1200,
        date: '2026-12-02',
        description: 'Balance adjustment',
        accountId: bank.id
      });

      // Batch 2
      const yrId = createRecurringRule(src, u1, {
        name: 'Car Insurance',
        kind: 'bill',
        amountCents: 60000,
        frequency: 'yearly',
        anchorDate: '2027-06-15',
        trackFromDate: '2026-12-08',
        accountId: bank.id
      });
      setRuleCushionEnabled(src, u1, yrId, true, '2026-12-08');
      setCategoryMonthlyLimit(src, u1, food.id, 25000);
      dismissSpottedSubscription(src, u1, 'gym club');

      // Batch 4
      const { id: splitTxId } = createTransaction(src, u1, {
        type: 'expense',
        amountCents: 6000,
        date: '2026-12-05',
        description: 'Supermarket',
        accountId: bank.id,
        splits: [
          { categoryId: food.id, amountCents: 4500 },
          { categoryId: shopping.id, amountCents: 1500 }
        ]
      });
      const rawImg = await sharp({
        create: { width: 20, height: 10, channels: 3, background: { r: 100, g: 200, b: 120 } }
      })
        .jpeg()
        .toBuffer();
      const sanitized = await sanitizeReceiptImage(rawImg, 'image/jpeg');
      writeReceiptFile(u1, sanitized.fileName, sanitized.buffer, srcDbPath);
      attachTransactionReceipt(src, u1, splitTxId, sanitized);

      const debtId = createDebt(src, u1, {
        direction: 'i_owe',
        personName: 'Sam',
        amountCents: 5000,
        dueDate: '2026-12-18',
        note: 'Tickets'
      });
      recordDebtPayment(src, u1, debtId, { amountCents: 2000, date: '2026-12-07' });

      // Batch 5
      updateCheckinAndFunSettings(src, u1, {
        weeklyCheckinEnabled: true,
        showNoSpendStreaks: true
      });

      // Export .zip & encrypt as .peelenc
      const archive = buildBackupArchive(src, u1, srcDbPath);
      expect(isZipBuffer(archive.bytes)).toBe(true);
      const encBytes = encryptBackupRawBytes(archive.bytes, 'super-secret-passphrase');
      const decBytes = decryptBackupRawBytes(encBytes, 'super-secret-passphrase');

      // Restore into brand-new DB
      const dstDbPath = path.join(tmpDst, 'peel.db');
      const dst = createDatabase(dstDbPath);
      const { userId: u2 } = await createInitialOwner(dst, {
        username: 'restoreduser',
        password: 'full-password-1234',
        currencyCode: 'EUR',
        timezone: 'UTC'
      });
      const res = restoreBackupFromBytes(dst, u2, decBytes, dstDbPath);
      expect(res.restoredReceipts).toBe(1);

      expect(listFavorites(dst, u2)).toHaveLength(1);
      expect(
        listRecurringRuleSpecs(dst, u2).some((r) => r.name === 'Car Insurance' && r.cushionEnabled)
      ).toBe(true);
      expect(
        getCategoryLimitsForMonth(dst, u2, '2026-12').find((l) => l.categoryName === 'Food')
          ?.monthlyLimitCents
      ).toBe(25000);
      const rSplitTx = listTransactionsPage(dst, u2, { limit: 20 }).items.find(
        (t) => t.description === 'Supermarket'
      );
      expect(rSplitTx?.splits).toHaveLength(2);
      expect(rSplitTx?.receipts).toHaveLength(1);
      expect(readReceiptFile(u2, sanitized.fileName, dstDbPath)?.equals(sanitized.buffer)).toBe(
        true
      );
      const rDebts = listDebtsWithPayments(dst, u2);
      expect(rDebts).toHaveLength(1);
      expect(rDebts[0]?.paidCents).toBe(2000);
      expect(rDebts[0]?.payments).toHaveLength(1);
      expect(getWeeklyCheckinData(dst, u2, '2026-12-08').enabled).toBe(true);
      expect(getNoSpendStreakForOwner(dst, u2, '2026-12-08').currentStreakDays).toBe(3);

      src.sqlite.close();
      dst.sqlite.close();
    } finally {
      fs.rmSync(tmpSrc, { recursive: true, force: true });
      fs.rmSync(tmpDst, { recursive: true, force: true });
    }
  });
});
