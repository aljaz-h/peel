import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getCurrencyOption, SUPPORTED_CURRENCIES } from '#lib/config';
import { isValidIsoDate } from '#lib/domain/dates';
import type { DatabaseHandle } from '../db';
import { accounts, categories, transactions, userSettings } from '../db/schema';

const allowedCurrencies = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));

const BackupSettingsSchema = z.object({
  currencyCode: z.string().refine((c) => allowedCurrencies.has(c)),
  locale: z.string().min(2).max(20),
  timezone: z.string().min(1).max(100),
  theme: z.enum(['dark', 'light', 'system']),
  blurAmounts: z.boolean()
});

const BackupAccountSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(100),
  type: z.enum(['checking', 'card', 'cash', 'savings']),
  startingBalanceCents: z.number().int(),
  isSpendable: z.boolean(),
  sortOrder: z.number().int(),
  archivedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupCategorySchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(100),
  kind: z.enum(['expense', 'income']),
  icon: z.string().nullable(),
  sortOrder: z.number().int(),
  archivedAt: z.number().int().nullable(),
  createdAt: z.number().int()
});

const BackupTransactionSchema = z
  .object({
    id: z.string().min(1).max(128),
    clientId: z.string().nullable(),
    type: z.enum(['expense', 'income', 'transfer']),
    signedAmountCents: z.number().int(),
    transferGroupId: z.string().nullable(),
    date: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD date'),
    description: z.string().min(1).max(500),
    categoryId: z.string().nullable(),
    accountId: z.string().min(1),
    importHash: z.string().nullable(),
    notes: z.string().nullable(),
    deletedAt: z.number().int().nullable(),
    createdAt: z.number().int(),
    updatedAt: z.number().int()
  })
  .refine(
    (t) =>
      (t.type === 'expense' && t.signedAmountCents < 0) ||
      (t.type === 'income' && t.signedAmountCents > 0) ||
      (t.type === 'transfer' && t.signedAmountCents !== 0),
    'Transaction sign does not match type'
  );

export const PeelBackupSchema = z.object({
  format: z.literal('peel-backup-v1'),
  exportedAt: z.string(),
  settings: BackupSettingsSchema,
  accounts: z.array(BackupAccountSchema).min(1),
  categories: z.array(BackupCategorySchema),
  transactions: z.array(BackupTransactionSchema)
});

export type PeelBackupPayload = z.infer<typeof PeelBackupSchema>;

export function exportOwnerBackup(handle: DatabaseHandle, ownerId: string): PeelBackupPayload {
  const settingsRow = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const currency = getCurrencyOption(settingsRow?.currencyCode ?? 'EUR');

  const ownerAccounts = handle.db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      startingBalanceCents: accounts.startingBalanceCents,
      isSpendable: accounts.isSpendable,
      sortOrder: accounts.sortOrder,
      archivedAt: accounts.archivedAt,
      createdAt: accounts.createdAt,
      updatedAt: accounts.updatedAt
    })
    .from(accounts)
    .where(eq(accounts.ownerId, ownerId))
    .all();

  const ownerCategories = handle.db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
      icon: categories.icon,
      sortOrder: categories.sortOrder,
      archivedAt: categories.archivedAt,
      createdAt: categories.createdAt
    })
    .from(categories)
    .where(eq(categories.ownerId, ownerId))
    .all();

  const ownerTransactions = handle.db
    .select({
      id: transactions.id,
      clientId: transactions.clientId,
      type: transactions.type,
      signedAmountCents: transactions.signedAmountCents,
      transferGroupId: transactions.transferGroupId,
      date: transactions.date,
      description: transactions.description,
      categoryId: transactions.categoryId,
      accountId: transactions.accountId,
      importHash: transactions.importHash,
      notes: transactions.notes,
      deletedAt: transactions.deletedAt,
      createdAt: transactions.createdAt,
      updatedAt: transactions.updatedAt
    })
    .from(transactions)
    .where(eq(transactions.ownerId, ownerId))
    .all();

  return {
    format: 'peel-backup-v1',
    exportedAt: new Date().toISOString(),
    settings: {
      currencyCode: currency.code,
      locale: settingsRow?.locale ?? currency.locale,
      timezone: settingsRow?.timezone ?? 'UTC',
      theme: settingsRow?.theme ?? 'dark',
      blurAmounts: settingsRow?.blurAmounts ?? false
    },
    accounts: ownerAccounts,
    categories: ownerCategories,
    transactions: ownerTransactions
  };
}

export function restoreOwnerBackup(
  handle: DatabaseHandle,
  ownerId: string,
  rawPayload: unknown
): { accounts: number; categories: number; transactions: number } {
  const parsed = PeelBackupSchema.parse(rawPayload);

  // Verify foreign key references inside the backup payload before mutating anything
  const accountIds = new Set(parsed.accounts.map((a) => a.id));
  const categoryIds = new Set(parsed.categories.map((c) => c.id));
  for (const tx of parsed.transactions) {
    if (!accountIds.has(tx.accountId)) {
      throw new Error(`Backup references missing account ID: ${tx.accountId}`);
    }
    if (tx.categoryId !== null && !categoryIds.has(tx.categoryId)) {
      throw new Error(`Backup references missing category ID: ${tx.categoryId}`);
    }
  }

  // Remap IDs to fresh UUIDs so restoring cannot collide with another owner's PKs
  const acctMap = new Map<string, string>();
  const catMap = new Map<string, string>();
  const txGroupMap = new Map<string, string>();

  for (const a of parsed.accounts) acctMap.set(a.id, randomUUID());
  for (const c of parsed.categories) catMap.set(c.id, randomUUID());

  const runRestore = handle.sqlite.transaction(() => {
    // Clear current owner's ledger data (triggers keep transactions_fts in sync)
    handle.db.delete(transactions).where(eq(transactions.ownerId, ownerId)).run();
    handle.db.delete(categories).where(eq(categories.ownerId, ownerId)).run();
    handle.db.delete(accounts).where(eq(accounts.ownerId, ownerId)).run();

    // Update settings
    handle.db
      .update(userSettings)
      .set({
        currencyCode: parsed.settings.currencyCode,
        locale: parsed.settings.locale,
        timezone: parsed.settings.timezone,
        theme: parsed.settings.theme,
        blurAmounts: parsed.settings.blurAmounts,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, ownerId))
      .run();

    // Insert accounts
    for (const a of parsed.accounts) {
      handle.db
        .insert(accounts)
        .values({
          id: acctMap.get(a.id)!,
          ownerId,
          name: a.name,
          type: a.type,
          startingBalanceCents: a.startingBalanceCents,
          isSpendable: a.isSpendable,
          sortOrder: a.sortOrder,
          archivedAt: a.archivedAt,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt
        })
        .run();
    }

    // Insert categories
    for (const c of parsed.categories) {
      handle.db
        .insert(categories)
        .values({
          id: catMap.get(c.id)!,
          ownerId,
          name: c.name,
          kind: c.kind,
          icon: c.icon,
          sortOrder: c.sortOrder,
          archivedAt: c.archivedAt,
          createdAt: c.createdAt
        })
        .run();
    }

    // Insert transactions in prepared statement for speed on large backups
    const insertTx = handle.sqlite.prepare(
      `INSERT INTO transactions (
         id, owner_id, client_id, type, signed_amount_cents, transfer_group_id,
         date, description, category_id, account_id, import_hash, notes,
         deleted_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const t of parsed.transactions) {
      let mappedGroup: string | null = null;
      if (t.transferGroupId) {
        mappedGroup = txGroupMap.get(t.transferGroupId) ?? randomUUID();
        txGroupMap.set(t.transferGroupId, mappedGroup);
      }
      insertTx.run(
        randomUUID(),
        ownerId,
        t.clientId,
        t.type,
        t.signedAmountCents,
        mappedGroup,
        t.date,
        t.description,
        t.categoryId ? catMap.get(t.categoryId)! : null,
        acctMap.get(t.accountId)!,
        t.importHash,
        t.notes,
        t.deletedAt,
        t.createdAt,
        t.updatedAt
      );
    }
  });

  runRestore();

  return {
    accounts: parsed.accounts.length,
    categories: parsed.categories.length,
    transactions: parsed.transactions.length
  };
}

export function deleteAllOwnerData(handle: DatabaseHandle, ownerId: string): void {
  const now = Date.now();
  const tx = handle.sqlite.transaction(() => {
    handle.db.delete(transactions).where(eq(transactions.ownerId, ownerId)).run();
    handle.db.delete(categories).where(eq(categories.ownerId, ownerId)).run();
    handle.db.delete(accounts).where(eq(accounts.ownerId, ownerId)).run();

    // Re-seed clean default accounts and categories so the app stays immediately usable
    handle.db
      .insert(accounts)
      .values([
        {
          id: randomUUID(),
          ownerId,
          name: 'Bank',
          type: 'checking',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId,
          name: 'Card',
          type: 'card',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId,
          name: 'Cash',
          type: 'cash',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 2,
          createdAt: now,
          updatedAt: now
        }
      ])
      .run();

    handle.db
      .insert(categories)
      .values([
        { id: randomUUID(), ownerId, name: 'Food', kind: 'expense', sortOrder: 0, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Transport', kind: 'expense', sortOrder: 1, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Fun', kind: 'expense', sortOrder: 2, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Shopping', kind: 'expense', sortOrder: 3, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Bills', kind: 'expense', sortOrder: 4, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Other', kind: 'expense', sortOrder: 5, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Income', kind: 'income', sortOrder: 0, createdAt: now }
      ])
      .run();
  });
  tx();
}
