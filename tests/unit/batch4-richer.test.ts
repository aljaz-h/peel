import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { computeDebtImpactBeforePayday } from '#lib/domain/debts';
import { validateSplitParts } from '#lib/domain/splits';
import { decryptBackupRawBytes, encryptBackupRawBytes } from '#lib/server/backup/encrypted';
import {
  buildBackupArchive,
  extractBackupZip,
  isZipBuffer,
  restoreBackupFromBytes,
  validateZipEntryPath
} from '#lib/server/backup/zip';
import { createDatabase } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories, setCategoryMonthlyLimit } from '#lib/server/queries/categories';
import { createDebt, listDebtsWithPayments, recordDebtPayment } from '#lib/server/queries/debts';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import { getCategoryLimitsForMonth } from '#lib/server/queries/planning';
import { createRecurringRule } from '#lib/server/queries/recurring';
import { getStatsSummary } from '#lib/server/queries/stats';
import {
  attachTransactionReceipt,
  createTransaction,
  listTransactionsPage
} from '#lib/server/queries/transactions';
import {
  readReceiptFile,
  resolveReceiptFilePath,
  sanitizeReceiptImage,
  writeReceiptFile
} from '#lib/server/receipts';
import { createInitialOwner } from '#lib/server/setup';

describe('Batch 4: Splits, receipts, zip backups, and owed/owing', () => {
  it('validates split parts in exact integer cents and attributes stats & limits without double-charging', async () => {
    expect(validateSplitParts(5000, [{ categoryId: 'a', amountCents: 5000 }]).ok).toBe(false);
    expect(
      validateSplitParts(5000, [
        { categoryId: 'a', amountCents: 3000 },
        { categoryId: 'b', amountCents: 1999 }
      ]).ok
    ).toBe(false);
    expect(
      validateSplitParts(5000, [
        { categoryId: 'a', amountCents: 3500 },
        { categoryId: 'b', amountCents: 1500 }
      ]).ok
    ).toBe(true);

    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'splituser',
      password: 'split-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    const accts = listAccountsWithBalances(handle, userId);
    const bank = accts.find((a) => a.name === 'Bank')!;
    const cats = listCategories(handle, userId);
    const food = cats.find((c) => c.name === 'Food')!;
    const shopping = cats.find((c) => c.name === 'Shopping')!;

    setCategoryMonthlyLimit(handle, userId, food.id, 4000);
    setCategoryMonthlyLimit(handle, userId, shopping.id, 2000);

    // One €50 charge split into €35 Food + €15 Shopping
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 5000,
      date: '2026-12-05',
      description: 'Supermarket',
      accountId: bank.id,
      splits: [
        { categoryId: food.id, amountCents: 3500 },
        { categoryId: shopping.id, amountCents: 1500 }
      ]
    });

    // Account charged ONCE (-5000 cents)
    const afterBank = listAccountsWithBalances(handle, userId).find((a) => a.id === bank.id)!;
    expect(afterBank.balanceCents).toBe(-5000);

    // Stats attribute €35 Food and €15 Shopping (total €50, never €100)
    const stats = getStatsSummary(handle, userId, '2026-12-08', 'month');
    expect(stats.totalSpentCents).toBe(5000);
    expect(stats.categories.find((c) => c.name === 'Food')?.spentCents).toBe(3500);
    expect(stats.categories.find((c) => c.name === 'Shopping')?.spentCents).toBe(1500);

    // Category limits use the split parts (€35/€40 = 88% warning for Food; €15/€20 = 75% ok for Shopping)
    const limits = getCategoryLimitsForMonth(handle, userId, '2026-12');
    const foodLim = limits.find((l) => l.categoryName === 'Food')!;
    const shopLim = limits.find((l) => l.categoryName === 'Shopping')!;
    expect(foodLim.spentCents).toBe(3500);
    expect(foodLim.status).toBe('approaching');
    expect(shopLim.spentCents).toBe(1500);
    expect(shopLim.status).toBe('quiet');

    // Listing returns the splits attached to the transaction
    const page = listTransactionsPage(handle, userId, { limit: 10 });
    expect(page.items[0]?.splits).toHaveLength(2);

    handle.sqlite.close();
  });

  it('strips EXIF/GPS metadata while preserving EXIF Orientation=6 rotation and enforces safety limits', async () => {
    // Create a 40x20 JPEG with EXIF Orientation=6 (90° CW) and camera/GPS metadata
    const withExif = await sharp({
      create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 120, b: 40 } }
    })
      .jpeg()
      .withMetadata({
        orientation: 6,
        exif: {
          IFD0: { Make: 'TestPhone', Model: 'CamX' },
          IFD3: { GPSLatitudeRef: 'N', GPSLongitudeRef: 'E' }
        }
      })
      .toBuffer();

    const beforeMeta = await sharp(withExif).metadata();
    expect(beforeMeta.width).toBe(40);
    expect(beforeMeta.height).toBe(20);
    expect(beforeMeta.orientation).toBe(6);
    expect(beforeMeta.exif).toBeDefined();

    const sanitized = await sanitizeReceiptImage(withExif, 'image/jpeg');
    // Rotation applied: 40x20 rotated 90° CW -> 20x40!
    expect(sanitized.width).toBe(20);
    expect(sanitized.height).toBe(40);
    expect(sanitized.mimeType).toBe('image/jpeg');

    const afterMeta = await sharp(sanitized.buffer).metadata();
    expect(afterMeta.width).toBe(20);
    expect(afterMeta.height).toBe(40);
    expect(afterMeta.exif).toBeUndefined();
    expect(afterMeta.orientation).toBeUndefined();

    // Oversized upload rejected
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 10);
    await expect(sanitizeReceiptImage(oversized, 'image/jpeg')).rejects.toThrow(/too large/i);

    // Path traversal rejected
    expect(() => resolveReceiptFilePath('owner1', '../secret.jpg')).toThrow(/Unsafe/i);
    expect(() => resolveReceiptFilePath('owner1', '/etc/passwd')).toThrow(/Unsafe/i);

    // Raw HEIC header gives a clear actionable message if server lacks HEVC decoder
    const fakeHeic = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00, 0x00, 0x00
    ]);
    await expect(sanitizeReceiptImage(fakeHeic, 'image/heic')).rejects.toThrow(/HEIC/i);
  });

  it('switches backups to .zip when receipts exist, encrypts whole archive, rejects unsafe paths, and restores legacy JSON', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-b4-zip-'));
    const dbPath = path.join(tmpDir, 'peel.db');
    const handle = createDatabase(dbPath);
    const { userId } = await createInitialOwner(handle, {
      username: 'zipuser',
      password: 'zip-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;
    const shopping = listCategories(handle, userId).find((c) => c.name === 'Shopping')!;

    // Without receipts -> JSON export
    const noReceiptExport = buildBackupArchive(handle, userId, dbPath);
    expect(noReceiptExport.kind).toBe('json');
    expect(isZipBuffer(noReceiptExport.bytes)).toBe(false);

    // Add a split transaction + receipt photo + debt with partial payment
    const { id: txId } = createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 2500,
      date: '2026-12-06',
      description: 'Groceries + Soap',
      accountId: bank.id,
      splits: [
        { categoryId: food.id, amountCents: 2000 },
        { categoryId: shopping.id, amountCents: 500 }
      ]
    });

    const imgBuf = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 10, g: 20, b: 30 } }
    })
      .jpeg()
      .toBuffer();
    const sanitized = await sanitizeReceiptImage(imgBuf, 'image/jpeg');
    writeReceiptFile(userId, sanitized.fileName, sanitized.buffer, dbPath);
    attachTransactionReceipt(handle, userId, txId, sanitized);

    const debtId = createDebt(handle, userId, {
      direction: 'i_owe',
      personName: 'Sam',
      amountCents: 5000,
      dueDate: '2026-12-15',
      note: 'Concert ticket'
    });
    recordDebtPayment(handle, userId, debtId, {
      amountCents: 2000,
      date: '2026-12-07',
      note: 'First part'
    });

    // With receipts -> ZIP export
    const zipExport = buildBackupArchive(handle, userId, dbPath);
    expect(zipExport.kind).toBe('zip');
    expect(isZipBuffer(zipExport.bytes)).toBe(true);
    expect(zipExport.receiptCount).toBe(1);

    // Encrypt whole archive (.peelenc) & decrypt
    const enc = encryptBackupRawBytes(zipExport.bytes, 'my-strong-passphrase');
    const dec = decryptBackupRawBytes(enc, 'my-strong-passphrase');
    expect(isZipBuffer(dec)).toBe(true);

    // Restore into a brand-new DB & directory
    const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-b4-restore-'));
    const dbPath2 = path.join(tmpDir2, 'peel.db');
    const handle2 = createDatabase(dbPath2);
    const { userId: userId2 } = await createInitialOwner(handle2, {
      username: 'zipuser2',
      password: 'zip-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const res = restoreBackupFromBytes(handle2, userId2, dec, dbPath2);
    expect(res.restoredReceipts).toBe(1);

    const page2 = listTransactionsPage(handle2, userId2, { limit: 10 });
    expect(page2.items[0]?.splits).toHaveLength(2);
    expect(page2.items[0]?.receipts).toHaveLength(1);
    const restoredImg = readReceiptFile(userId2, sanitized.fileName, dbPath2);
    expect(restoredImg?.equals(sanitized.buffer)).toBe(true);

    const restoredDebts = listDebtsWithPayments(handle2, userId2);
    expect(restoredDebts).toHaveLength(1);
    expect(restoredDebts[0]?.paidCents).toBe(2000);
    expect(restoredDebts[0]?.payments).toHaveLength(1);

    // Reject unsafe paths in zip archives
    expect(() => validateZipEntryPath('../evil.json')).toThrow(/Unsafe/i);
    expect(() => validateZipEntryPath('/etc/passwd')).toThrow(/Unsafe/i);
    expect(() => validateZipEntryPath('receipts/nested/a.jpg')).toThrow(/Unexpected|Unsafe/i);

    const maliciousZip = Buffer.from(
      zipSync({
        'backup.json': new TextEncoder().encode('{}'),
        '../escape.txt': new TextEncoder().encode('nope')
      })
    );
    expect(() => extractBackupZip(maliciousZip)).toThrow(/Unsafe/i);

    // Reject oversized archive
    expect(() => extractBackupZip(zipExport.bytes, { maxArchiveBytes: 50 })).toThrow(/too large/i);

    // Older plain JSON backup (without receipts/splits/debts) still restores cleanly
    const legacyRes = restoreBackupFromBytes(handle2, userId2, noReceiptExport.bytes, dbPath2);
    expect(legacyRes.restoredReceipts).toBe(0);

    handle.sqlite.close();
    handle2.sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  });

  it('tracks owed_to_me and i_owe with partial payments, Safe to spend impact, and never double-counts a bill', async () => {
    // Pure domain checks
    const impact = computeDebtImpactBeforePayday({
      nextPaydayDate: '2026-12-20',
      countedRuleIds: new Set(['rule-rent']),
      debts: [
        // Owed to me -> NEVER raises Safe to spend
        {
          id: 'd1',
          direction: 'owed_to_me',
          personName: 'Alex',
          amountCents: 15000,
          paidCents: 0,
          dueDate: '2026-12-12',
          linkedRecurringRuleId: null,
          settledAt: null
        },
        // I owe due before payday with partial payment -> remaining 5000 lowers Safe to spend
        {
          id: 'd2',
          direction: 'i_owe',
          personName: 'Sam',
          amountCents: 8000,
          paidCents: 3000,
          dueDate: '2026-12-15',
          linkedRecurringRuleId: null,
          settledAt: null
        },
        // I owe due ON/AFTER payday -> not deducted this cycle
        {
          id: 'd3',
          direction: 'i_owe',
          personName: 'Pat',
          amountCents: 4000,
          paidCents: 0,
          dueDate: '2026-12-20',
          linkedRecurringRuleId: null,
          settledAt: null
        },
        // Linked to an already-counted unpaid bill -> NEVER counted twice
        {
          id: 'd4',
          direction: 'i_owe',
          personName: 'Landlord',
          amountCents: 100000,
          paidCents: 0,
          dueDate: '2026-12-18',
          linkedRecurringRuleId: 'rule-rent',
          settledAt: null
        }
      ]
    });
    expect(impact.owingBeforePaydayCents).toBe(5000);
    expect(impact.items.map((i) => i.personName)).toEqual(['Sam']);

    // Full DB integration with Safe to spend
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'debtuser',
      password: 'debt-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    createTransaction(handle, userId, {
      type: 'income',
      amountCents: 50000,
      date: '2026-12-01',
      description: 'Starting cash',
      accountId: bank.id
    });
    createRecurringRule(handle, userId, {
      name: 'Salary',
      kind: 'income',
      isMainPayday: true,
      amountCents: 200000,
      frequency: 'monthly',
      anchorDate: '2026-12-20',
      trackFromDate: '2026-12-08',
      accountId: bank.id
    });

    // Owed to me €100 -> Safe to spend stays €500
    createDebt(handle, userId, {
      direction: 'owed_to_me',
      personName: 'Alex',
      amountCents: 10000,
      dueDate: '2026-12-10'
    });
    let ov = getOwnerFinancialOverview(handle, userId, '2026-12-08');
    expect(ov.safeToSpend.safeToSpendCents).toBe(50000);

    // I owe Sam €80 due Dec 15 -> Safe to spend drops to €420
    const samDebtId = createDebt(handle, userId, {
      direction: 'i_owe',
      personName: 'Sam',
      amountCents: 8000,
      dueDate: '2026-12-15'
    });
    ov = getOwnerFinancialOverview(handle, userId, '2026-12-08');
    expect(ov.safeToSpend.upcomingDebtsCents).toBe(8000);
    expect(ov.safeToSpend.safeToSpendCents).toBe(42000);

    // Partial payment of €30 recorded with a linked expense transaction ->
    // Balance drops €500 -> €470, remaining owed drops €80 -> €50, Safe to spend stays €420 (never double-counted!)
    recordDebtPayment(handle, userId, samDebtId, {
      amountCents: 3000,
      date: '2026-12-08',
      accountId: bank.id,
      createTransaction: true
    });
    ov = getOwnerFinancialOverview(handle, userId, '2026-12-08');
    expect(ov.safeToSpend.spendableBalanceCents).toBe(47000);
    expect(ov.safeToSpend.upcomingDebtsCents).toBe(5000);
    expect(ov.safeToSpend.safeToSpendCents).toBe(42000);

    handle.sqlite.close();
  });
});
