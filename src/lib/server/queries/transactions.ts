import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { isValidIsoDate } from '#lib/domain/dates';
import { assertIntegerCents } from '#lib/domain/money';
import type { HistorySuggestion } from '#lib/domain/quick-entry';
import { validateSplitParts, type SplitPartInput } from '#lib/domain/splits';
import type { DatabaseHandle } from '../db';
import {
  accounts,
  categories,
  transactionReceipts,
  transactions,
  transactionSplits
} from '../db/schema';
import { getSpendableBalanceCents } from './accounts';
import { deleteReceiptFile } from '../receipts';

export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjustment';

export interface TransactionCursor {
  date: string;
  id: string;
}

export interface TransactionFilter {
  type?: 'all' | 'income' | 'expense' | 'transfer' | 'adjustment';
  categoryId?: string | null;
  accountId?: string | null;
  month?: string | null; // YYYY-MM or 'all'
  q?: string | null;
  cursor?: TransactionCursor | null;
  limit?: number;
}

export interface TransactionSplitView {
  id: string;
  categoryId: string | null;
  categoryName: string;
  amountCents: number;
  note: string | null;
}

export interface TransactionReceiptView {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: number;
}

export interface TransactionRow {
  id: string;
  type: TransactionType;
  signedAmountCents: number;
  transferGroupId: string | null;
  date: string;
  description: string;
  categoryId: string | null;
  categoryName: string | null;
  categoryKind: 'expense' | 'income' | null;
  accountId: string;
  accountName: string;
  notes: string | null;
  createdAt: number;
  splits?: TransactionSplitView[];
  receipts?: TransactionReceiptView[];
}

export interface TransactionsPage {
  items: TransactionRow[];
  nextCursor: TransactionCursor | null;
  hasMore: boolean;
}

/**
 * Safely builds an FTS5 prefix-match query from arbitrary user text.
 * Strips FTS5 syntax characters so malformed queries never throw.
 */
export function buildSafeFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((t) => t.length > 0)
    .slice(0, 8);

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

export function listTransactionsPage(
  handle: DatabaseHandle,
  ownerId: string,
  filter: TransactionFilter = {}
): TransactionsPage {
  const limit = Math.max(1, Math.min(200, filter.limit ?? 50));
  const ftsQuery = filter.q ? buildSafeFtsQuery(filter.q) : null;

  const where: string[] = ['t.owner_id = ?', 't.deleted_at IS NULL'];
  const params: Array<string | number> = [ownerId];

  let fromSql = `FROM transactions t
    JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id`;

  if (ftsQuery) {
    fromSql = `FROM transactions_fts f
      JOIN transactions t ON t.id = f.tx_id
      JOIN accounts a ON a.id = t.account_id
      LEFT JOIN categories c ON c.id = t.category_id`;
    where.unshift('transactions_fts MATCH ?');
    params.unshift(ftsQuery);
  }

  if (filter.type && filter.type !== 'all') {
    where.push('t.type = ?');
    params.push(filter.type);
  }

  if (filter.categoryId) {
    where.push('t.category_id = ?');
    params.push(filter.categoryId);
  }

  if (filter.accountId) {
    where.push('t.account_id = ?');
    params.push(filter.accountId);
  }

  if (filter.month && /^\d{4}-\d{2}$/.test(filter.month)) {
    where.push('t.date >= ? AND t.date <= ?');
    params.push(`${filter.month}-01`, `${filter.month}-31`);
  }

  if (filter.cursor && isValidIsoDate(filter.cursor.date)) {
    where.push('(t.date < ? OR (t.date = ? AND t.id < ?))');
    params.push(filter.cursor.date, filter.cursor.date, filter.cursor.id);
  }

  const sqlText = `
    SELECT
      t.id,
      t.type,
      t.signed_amount_cents AS signedAmountCents,
      t.transfer_group_id AS transferGroupId,
      t.date,
      t.description,
      t.category_id AS categoryId,
      c.name AS categoryName,
      c.kind AS categoryKind,
      t.account_id AS accountId,
      a.name AS accountName,
      t.notes,
      t.created_at AS createdAt
    ${fromSql}
    WHERE ${where.join(' AND ')}
    ORDER BY t.date DESC, t.id DESC
    LIMIT ?
  `;

  params.push(limit + 1);

  const rows = handle.sqlite.prepare(sqlText).all(...params) as TransactionRow[];
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? { date: last.date, id: last.id } : null;

  if (items.length > 0) {
    const ids = items.map((i) => i.id);
    const placeholders = ids.map(() => '?').join(',');

    const splitRows = handle.sqlite
      .prepare(
        `SELECT s.id, s.transaction_id AS txId, s.category_id AS categoryId,
                COALESCE(c.name, 'Other') AS categoryName, s.amount_cents AS amountCents, s.note
         FROM transaction_splits s
         LEFT JOIN categories c ON c.id = s.category_id
         WHERE s.owner_id = ? AND s.transaction_id IN (${placeholders})
         ORDER BY s.sort_order ASC, s.created_at ASC`
      )
      .all(ownerId, ...ids) as Array<TransactionSplitView & { txId: string }>;

    const receiptRows = handle.sqlite
      .prepare(
        `SELECT id, transaction_id AS txId, file_name AS fileName, mime_type AS mimeType,
                size_bytes AS sizeBytes, width, height, created_at AS createdAt
         FROM transaction_receipts
         WHERE owner_id = ? AND transaction_id IN (${placeholders})
         ORDER BY created_at ASC`
      )
      .all(ownerId, ...ids) as Array<TransactionReceiptView & { txId: string }>;

    if (splitRows.length > 0 || receiptRows.length > 0) {
      const splitsByTx = new Map<string, TransactionSplitView[]>();
      for (const s of splitRows) {
        const arr = splitsByTx.get(s.txId) ?? [];
        arr.push({
          id: s.id,
          categoryId: s.categoryId,
          categoryName: s.categoryName,
          amountCents: s.amountCents,
          note: s.note
        });
        splitsByTx.set(s.txId, arr);
      }

      const receiptsByTx = new Map<string, TransactionReceiptView[]>();
      for (const r of receiptRows) {
        const arr = receiptsByTx.get(r.txId) ?? [];
        arr.push({
          id: r.id,
          fileName: r.fileName,
          mimeType: r.mimeType,
          sizeBytes: r.sizeBytes,
          width: r.width,
          height: r.height,
          createdAt: r.createdAt
        });
        receiptsByTx.set(r.txId, arr);
      }

      for (const item of items) {
        const sp = splitsByTx.get(item.id);
        if (sp && sp.length > 0) item.splits = sp;
        const rc = receiptsByTx.get(item.id);
        if (rc && rc.length > 0) item.receipts = rc;
      }
    }
  }

  return { items, nextCursor, hasMore };
}

export interface MonthSummary {
  inThisMonthCents: number;
  incomeCount: number;
  spentCents: number;
  spentCategoryCount: number;
  spendableBalanceCents: number;
}

export function getMonthSummary(
  handle: DatabaseHandle,
  ownerId: string,
  monthYyyyMm: string | null,
  precomputedSpendableCents?: number
): MonthSummary {
  const hasMonth = Boolean(monthYyyyMm && /^\d{4}-\d{2}$/.test(monthYyyyMm));
  const dateFilter = hasMonth ? 'AND date >= ? AND date <= ?' : '';
  const params: Array<string> = hasMonth
    ? [ownerId, `${monthYyyyMm}-01`, `${monthYyyyMm}-31`]
    : [ownerId];

  const row = handle.sqlite
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN signed_amount_cents ELSE 0 END), 0) AS inThisMonthCents,
         COALESCE(SUM(CASE WHEN type = 'income' THEN 1 ELSE 0 END), 0) AS incomeCount,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN -signed_amount_cents ELSE 0 END), 0) AS spentCents,
         COUNT(DISTINCT CASE WHEN type = 'expense' THEN category_id ELSE NULL END) AS spentCategoryCount
       FROM transactions
       WHERE owner_id = ? AND deleted_at IS NULL ${dateFilter}`
    )
    .get(...params) as {
    inThisMonthCents: number;
    incomeCount: number;
    spentCents: number;
    spentCategoryCount: number;
  };

  return {
    inThisMonthCents: row?.inThisMonthCents ?? 0,
    incomeCount: row?.incomeCount ?? 0,
    spentCents: row?.spentCents ?? 0,
    spentCategoryCount: row?.spentCategoryCount ?? 0,
    spendableBalanceCents:
      precomputedSpendableCents ?? getSpendableBalanceCents(handle, ownerId)
  };
}

/**
 * O(log N) month list using two single-row B-tree edge seeks on idx_tx_owner_date_id.
 */
export function listAvailableMonths(
  handle: DatabaseHandle,
  ownerId: string,
  currentMonthYyyyMm: string
): string[] {
  const minRow = handle.sqlite
    .prepare(
      `SELECT date FROM transactions
       WHERE owner_id = ? AND deleted_at IS NULL
       ORDER BY date ASC, id ASC
       LIMIT 1`
    )
    .get(ownerId) as { date: string } | undefined;

  const maxRow = handle.sqlite
    .prepare(
      `SELECT date FROM transactions
       WHERE owner_id = ? AND deleted_at IS NULL
       ORDER BY date DESC, id DESC
       LIMIT 1`
    )
    .get(ownerId) as { date: string } | undefined;

  const minYm = minRow?.date ? minRow.date.slice(0, 7) : currentMonthYyyyMm;
  const maxYm =
    maxRow?.date && maxRow.date.slice(0, 7) > currentMonthYyyyMm
      ? maxRow.date.slice(0, 7)
      : currentMonthYyyyMm;

  const months: string[] = [];
  let [y, m] = maxYm.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
  const [minY, minM] = minYm.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];

  // Cap dropdown at 36 most recent months (All time covers older history)
  while (months.length < 36 && (y > minY || (y === minY && m >= minM))) {
    months.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }

  if (!months.includes(currentMonthYyyyMm)) {
    months.unshift(currentMonthYyyyMm);
  }
  return months;
}

/**
 * Bounded scan of the 500 most recent entries for fast quick-add history suggestions.
 */
export function getQuickEntrySuggestions(
  handle: DatabaseHandle,
  ownerId: string,
  limit = 40
): HistorySuggestion[] {
  const rows = handle.sqlite
    .prepare(
      `SELECT
         description,
         category_id AS categoryId,
         account_id AS accountId,
         ABS(signed_amount_cents) AS lastAmountCents,
         type
       FROM transactions
       WHERE owner_id = ?
         AND deleted_at IS NULL
         AND type IN ('expense', 'income')
       ORDER BY date DESC, id DESC
       LIMIT 500`
    )
    .all(ownerId) as Array<{
    description: string;
    categoryId: string | null;
    accountId: string;
    lastAmountCents: number;
    type: 'expense' | 'income';
  }>;

  const grouped = new Map<string, HistorySuggestion>();
  for (const r of rows) {
    const key = r.description.trim().toLowerCase();
    if (!key) continue;
    const existing = grouped.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(key, {
        description: r.description,
        categoryId: r.categoryId,
        accountId: r.accountId,
        lastAmountCents: r.lastAmountCents,
        type: r.type,
        count: 1
      });
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/**
 * Looks up the category most recently used for the exact same normalized description
 * and transaction type. Uses expression index `idx_tx_owner_desc_cat` for sub-ms
 * lookups even at 500,000+ rows.
 */
export function lookupLastCategoryForDescription(
  handle: DatabaseHandle,
  ownerId: string,
  description: string,
  type: 'expense' | 'income'
): { categoryId: string; categoryName: string } | null {
  const clean = description.trim();
  if (!clean) return null;

  const row = handle.sqlite
    .prepare(
      `SELECT t.category_id AS categoryId, c.name AS categoryName
       FROM transactions t
       JOIN categories c ON c.id = t.category_id AND c.archived_at IS NULL AND c.kind = ?
       WHERE t.owner_id = ?
         AND t.deleted_at IS NULL
         AND lower(t.description) = lower(?)
         AND t.type = ?
         AND t.category_id IS NOT NULL
       ORDER BY t.date DESC, t.created_at DESC
       LIMIT 1`
    )
    .get(type, ownerId, clean, type) as
    | { categoryId: string; categoryName: string }
    | undefined;

  return row ?? null;
}

export interface CreateTransactionInput {
  type: TransactionType;
  amountCents?: number; // positive integer cents (for expense, income, transfer)
  signedAmountCents?: number; // signed non-zero integer cents (for adjustment)
  date: string;
  description: string;
  categoryId?: string | null;
  accountId: string;
  toAccountId?: string | null;
  notes?: string | null;
  clientId?: string | null;
  recurringRuleId?: string | null;
  recurringDueDate?: string | null;
  splits?: SplitPartInput[] | null;
}

export function createTransaction(
  handle: DatabaseHandle,
  ownerId: string,
  input: CreateTransactionInput
): { id: string; deduplicated: boolean } {
  let resolvedSignedCents: number;
  if (input.type === 'adjustment') {
    const raw = input.signedAmountCents;
    if (raw === undefined) {
      throw new RangeError('signedAmountCents is required for adjustments');
    }
    assertIntegerCents(raw, 'signedAmountCents');
    if (raw === 0) {
      throw new RangeError('adjustment signedAmountCents must be non-zero');
    }
    resolvedSignedCents = raw;
  } else {
    const amt = input.amountCents;
    if (amt === undefined) {
      throw new RangeError('amountCents is required');
    }
    assertIntegerCents(amt, 'amountCents');
    if (amt <= 0) {
      throw new RangeError('amountCents must be positive');
    }
    resolvedSignedCents = input.type === 'expense' ? -amt : amt;
  }

  if (!isValidIsoDate(input.date)) {
    throw new RangeError('Invalid date');
  }

  // Idempotent retry via clientId
  if (input.clientId) {
    const existing = handle.db
      .select({ id: transactions.id })
      .from(transactions)
      .where(and(eq(transactions.ownerId, ownerId), eq(transactions.clientId, input.clientId)))
      .get();
    if (existing) {
      return { id: existing.id, deduplicated: true };
    }
  }

  // Verify account ownership
  const srcAccount = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!srcAccount) {
    throw new Error('ACCOUNT_NOT_FOUND');
  }

  if (input.type === 'transfer') {
    if (!input.toAccountId || input.toAccountId === input.accountId) {
      throw new Error('INVALID_TRANSFER_ACCOUNT');
    }
    const dstAccount = handle.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, input.toAccountId), eq(accounts.ownerId, ownerId)))
      .get();
    if (!dstAccount) {
      throw new Error('ACCOUNT_NOT_FOUND');
    }

    const now = Date.now();
    const outId = randomUUID();
    const inId = randomUUID();
    const groupId = randomUUID();
    const desc = input.description.trim() || 'Transfer';

    const insertTransfer = handle.sqlite.transaction(() => {
      handle.db
        .insert(transactions)
        .values([
          {
            id: outId,
            ownerId,
            clientId: input.clientId ?? null,
            type: 'transfer',
            signedAmountCents: -Math.abs(resolvedSignedCents),
            transferGroupId: groupId,
            date: input.date,
            description: desc,
            categoryId: null,
            accountId: input.accountId,
            notes: input.notes?.trim() || null,
            createdAt: now,
            updatedAt: now
          },
          {
            id: inId,
            ownerId,
            clientId: null,
            type: 'transfer',
            signedAmountCents: Math.abs(resolvedSignedCents),
            transferGroupId: groupId,
            date: input.date,
            description: desc,
            categoryId: null,
            accountId: input.toAccountId!,
            notes: input.notes?.trim() || null,
            createdAt: now,
            updatedAt: now
          }
        ])
        .run();
    });
    insertTransfer();
    return { id: outId, deduplicated: false };
  }

  let validCategoryId: string | null = null;
  if (input.type !== 'adjustment' && input.categoryId) {
    const cat = handle.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.ownerId, ownerId)))
      .get();
    if (!cat) {
      throw new Error('CATEGORY_NOT_FOUND');
    }
    validCategoryId = cat.id;
  }

  const hasSplits = input.type === 'expense' && Array.isArray(input.splits) && input.splits.length > 0;
  if (hasSplits) {
    const check = validateSplitParts(Math.abs(resolvedSignedCents), input.splits!);
    if (!check.ok) {
      throw new RangeError(check.error ?? 'Invalid split parts');
    }
    for (const part of input.splits!) {
      if (part.categoryId) {
        const cat = handle.db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, part.categoryId), eq(categories.ownerId, ownerId)))
          .get();
        if (!cat) {
          throw new Error('CATEGORY_NOT_FOUND');
        }
      }
    }
  }

  const now = Date.now();
  const id = randomUUID();
  const signedAmountCents = resolvedSignedCents;
  const description =
    input.description.trim() || (input.type === 'adjustment' ? 'Balance adjustment' : '');

  handle.sqlite.transaction(() => {
    handle.db
      .insert(transactions)
      .values({
        id,
        ownerId,
        clientId: input.clientId ?? null,
        type: input.type,
        signedAmountCents,
        transferGroupId: null,
        date: input.date,
        description,
        categoryId: hasSplits ? null : validCategoryId,
        accountId: input.accountId,
        recurringRuleId: input.recurringRuleId ?? null,
        recurringDueDate:
          input.recurringDueDate && isValidIsoDate(input.recurringDueDate)
            ? input.recurringDueDate
            : null,
        notes: input.notes?.trim() || null,
        createdAt: now,
        updatedAt: now
      })
      .run();

    if (hasSplits && input.splits) {
      for (let i = 0; i < input.splits.length; i++) {
        const part = input.splits[i]!;
        handle.db
          .insert(transactionSplits)
          .values({
            id: randomUUID(),
            ownerId,
            transactionId: id,
            categoryId: part.categoryId ?? null,
            amountCents: part.amountCents,
            note: part.note?.trim() || null,
            sortOrder: i,
            createdAt: now
          })
          .run();
      }
    }
  })();

  return { id, deduplicated: false };
}

export function updateTransaction(
  handle: DatabaseHandle,
  ownerId: string,
  txId: string,
  input: {
    type: 'expense' | 'income';
    amountCents: number;
    date: string;
    description: string;
    categoryId: string | null;
    accountId: string;
    notes?: string | null;
    splits?: SplitPartInput[] | null;
  }
): boolean {
  assertIntegerCents(input.amountCents, 'amountCents');
  if (input.amountCents <= 0 || !isValidIsoDate(input.date)) {
    throw new RangeError('Invalid transaction update payload');
  }

  const srcAccount = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!srcAccount) throw new Error('ACCOUNT_NOT_FOUND');

  const hasSplits =
    input.type === 'expense' && Array.isArray(input.splits) && input.splits.length > 0;
  if (hasSplits) {
    const check = validateSplitParts(input.amountCents, input.splits!);
    if (!check.ok) {
      throw new RangeError(check.error ?? 'Split parts must add up to the exact total.');
    }
    for (const part of input.splits!) {
      if (part.categoryId) {
        const cat = handle.db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, part.categoryId), eq(categories.ownerId, ownerId)))
          .get();
        if (!cat) throw new Error('CATEGORY_NOT_FOUND');
      }
    }
  } else if (input.categoryId) {
    const cat = handle.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.ownerId, ownerId)))
      .get();
    if (!cat) throw new Error('CATEGORY_NOT_FOUND');
  }

  const signedAmountCents = input.type === 'expense' ? -input.amountCents : input.amountCents;
  const now = Date.now();

  return handle.sqlite.transaction(() => {
    const res = handle.db
      .update(transactions)
      .set({
        type: input.type,
        signedAmountCents,
        date: input.date,
        description: input.description.trim(),
        categoryId: hasSplits ? null : input.categoryId,
        accountId: input.accountId,
        notes: input.notes?.trim() || null,
        updatedAt: now
      })
      .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
      .run();

    if (res.changes === 0) return false;

    // Always replace or clear stale splits so sum(splits) === abs(signedAmountCents) is never broken
    handle.db
      .delete(transactionSplits)
      .where(and(eq(transactionSplits.transactionId, txId), eq(transactionSplits.ownerId, ownerId)))
      .run();

    if (hasSplits && input.splits) {
      for (let i = 0; i < input.splits.length; i++) {
        const part = input.splits[i]!;
        handle.db
          .insert(transactionSplits)
          .values({
            id: randomUUID(),
            ownerId,
            transactionId: txId,
            categoryId: part.categoryId ?? null,
            amountCents: part.amountCents,
            note: part.note?.trim() || null,
            sortOrder: i,
            createdAt: now
          })
          .run();
      }
    }

    return true;
  })();
}

export function softDeleteTransaction(
  handle: DatabaseHandle,
  ownerId: string,
  txId: string
): boolean {
  const row = handle.db
    .select({ id: transactions.id, transferGroupId: transactions.transferGroupId })
    .from(transactions)
    .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
    .get();

  if (!row) return false;
  const now = Date.now();

  if (row.transferGroupId) {
    handle.db
      .update(transactions)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(transactions.ownerId, ownerId),
          eq(transactions.transferGroupId, row.transferGroupId)
        )
      )
      .run();
  } else {
    handle.db
      .update(transactions)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
      .run();
  }
  return true;
}

export function restoreTransaction(
  handle: DatabaseHandle,
  ownerId: string,
  txId: string
): boolean {
  const row = handle.db
    .select({ id: transactions.id, transferGroupId: transactions.transferGroupId })
    .from(transactions)
    .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
    .get();

  if (!row) return false;
  const now = Date.now();

  if (row.transferGroupId) {
    handle.db
      .update(transactions)
      .set({ deletedAt: null, updatedAt: now })
      .where(
        and(
          eq(transactions.ownerId, ownerId),
          eq(transactions.transferGroupId, row.transferGroupId)
        )
      )
      .run();
  } else {
    handle.db
      .update(transactions)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
      .run();
  }
  return true;
}

export interface TrashRow extends TransactionRow {
  deletedAt: number;
}

export function listTrash(handle: DatabaseHandle, ownerId: string, limit = 100): TrashRow[] {
  return handle.sqlite
    .prepare(
      `SELECT
         t.id,
         t.type,
         t.signed_amount_cents AS signedAmountCents,
         t.transfer_group_id AS transferGroupId,
         t.date,
         t.description,
         t.category_id AS categoryId,
         c.name AS categoryName,
         c.kind AS categoryKind,
         t.account_id AS accountId,
         a.name AS accountName,
         t.notes,
         t.created_at AS createdAt,
         t.deleted_at AS deletedAt
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.owner_id = ? AND t.deleted_at IS NOT NULL
       ORDER BY t.deleted_at DESC, t.id DESC
       LIMIT ?`
    )
    .all(ownerId, limit) as TrashRow[];
}

export function permanentlyDeleteTransaction(
  handle: DatabaseHandle,
  ownerId: string,
  txId: string,
  databasePathOverride?: string
): boolean {
  const row = handle.db
    .select({ id: transactions.id, transferGroupId: transactions.transferGroupId })
    .from(transactions)
    .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
    .get();

  if (!row) return false;

  const receiptFiles = row.transferGroupId
    ? (handle.sqlite
        .prepare(
          `SELECT r.file_name AS fileName FROM transaction_receipts r
           INNER JOIN transactions t ON t.id = r.transaction_id
           WHERE t.owner_id = ? AND t.transfer_group_id = ?`
        )
        .all(ownerId, row.transferGroupId) as Array<{ fileName: string }>)
    : (handle.sqlite
        .prepare(
          `SELECT file_name AS fileName FROM transaction_receipts
           WHERE owner_id = ? AND transaction_id = ?`
        )
        .all(ownerId, txId) as Array<{ fileName: string }>);

  if (row.transferGroupId) {
    handle.db
      .delete(transactions)
      .where(
        and(
          eq(transactions.ownerId, ownerId),
          eq(transactions.transferGroupId, row.transferGroupId)
        )
      )
      .run();
  } else {
    handle.db
      .delete(transactions)
      .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
      .run();
  }

  for (const rc of receiptFiles) {
    deleteReceiptFile(ownerId, rc.fileName, databasePathOverride);
  }
  return true;
}

export function emptyTrash(
  handle: DatabaseHandle,
  ownerId: string,
  databasePathOverride?: string
): number {
  const receiptFiles = handle.sqlite
    .prepare(
      `SELECT r.file_name AS fileName FROM transaction_receipts r
       INNER JOIN transactions t ON t.id = r.transaction_id
       WHERE t.owner_id = ? AND t.deleted_at IS NOT NULL`
    )
    .all(ownerId) as Array<{ fileName: string }>;

  const res = handle.sqlite
    .prepare(`DELETE FROM transactions WHERE owner_id = ? AND deleted_at IS NOT NULL`)
    .run(ownerId);

  for (const rc of receiptFiles) {
    deleteReceiptFile(ownerId, rc.fileName, databasePathOverride);
  }
  return res.changes;
}

export function attachTransactionReceipt(
  handle: DatabaseHandle,
  ownerId: string,
  txId: string,
  meta: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    width: number;
    height: number;
  }
): TransactionReceiptView {
  const tx = handle.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(and(eq(transactions.id, txId), eq(transactions.ownerId, ownerId)))
    .get();
  if (!tx) throw new Error('TRANSACTION_NOT_FOUND');

  const id = randomUUID();
  const createdAt = Date.now();
  handle.db
    .insert(transactionReceipts)
    .values({
      id,
      ownerId,
      transactionId: txId,
      fileName: meta.fileName,
      mimeType: meta.mimeType,
      sizeBytes: meta.sizeBytes,
      width: meta.width,
      height: meta.height,
      createdAt
    })
    .run();

  return {
    id,
    fileName: meta.fileName,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    width: meta.width,
    height: meta.height,
    createdAt
  };
}

export function getTransactionReceiptById(
  handle: DatabaseHandle,
  ownerId: string,
  receiptId: string
): (TransactionReceiptView & { transactionId: string }) | null {
  const row = handle.db
    .select({
      id: transactionReceipts.id,
      transactionId: transactionReceipts.transactionId,
      fileName: transactionReceipts.fileName,
      mimeType: transactionReceipts.mimeType,
      sizeBytes: transactionReceipts.sizeBytes,
      width: transactionReceipts.width,
      height: transactionReceipts.height,
      createdAt: transactionReceipts.createdAt
    })
    .from(transactionReceipts)
    .where(and(eq(transactionReceipts.id, receiptId), eq(transactionReceipts.ownerId, ownerId)))
    .get();
  return row ?? null;
}

export function deleteTransactionReceipt(
  handle: DatabaseHandle,
  ownerId: string,
  receiptId: string
): { fileName: string } | null {
  const existing = getTransactionReceiptById(handle, ownerId, receiptId);
  if (!existing) return null;
  handle.db
    .delete(transactionReceipts)
    .where(and(eq(transactionReceipts.id, receiptId), eq(transactionReceipts.ownerId, ownerId)))
    .run();
  return { fileName: existing.fileName };
}
