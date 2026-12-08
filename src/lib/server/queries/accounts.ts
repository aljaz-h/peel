import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { assertIntegerCents } from '#lib/domain/money';
import type { DatabaseHandle } from '../db';
import { accounts } from '../db/schema';

export type AccountType = 'checking' | 'card' | 'cash' | 'savings';

export interface AccountWithBalance {
  id: string;
  name: string;
  type: AccountType;
  startingBalanceCents: number;
  balanceCents: number;
  isSpendable: boolean;
  sortOrder: number;
  archivedAt: number | null;
}

export function listAccountsWithBalances(
  handle: DatabaseHandle,
  ownerId: string,
  includeArchived = false
): AccountWithBalance[] {
  const rows = handle.sqlite
    .prepare(
      `SELECT
         a.id,
         a.name,
         a.type,
         a.starting_balance_cents AS startingBalanceCents,
         a.starting_balance_cents + COALESCE(agg.delta_cents, 0) AS balanceCents,
         a.is_spendable AS isSpendable,
         a.sort_order AS sortOrder,
         a.archived_at AS archivedAt
       FROM accounts a
       LEFT JOIN (
         SELECT account_id, SUM(signed_amount_cents) AS delta_cents
         FROM transactions
         WHERE owner_id = ? AND deleted_at IS NULL
         GROUP BY account_id
       ) agg ON agg.account_id = a.id
       WHERE a.owner_id = ?
         AND (? = 1 OR a.archived_at IS NULL)
       ORDER BY a.sort_order ASC, a.created_at ASC`
    )
    .all(ownerId, ownerId, includeArchived ? 1 : 0) as Array<{
    id: string;
    name: string;
    type: AccountType;
    startingBalanceCents: number;
    balanceCents: number;
    isSpendable: number;
    sortOrder: number;
    archivedAt: number | null;
  }>;

  return rows.map((r) => ({
    ...r,
    isSpendable: Boolean(r.isSpendable)
  }));
}

export function getSpendableBalanceCents(handle: DatabaseHandle, ownerId: string): number {
  const row = handle.sqlite
    .prepare(
      `SELECT COALESCE(SUM(a.starting_balance_cents + COALESCE(agg.delta_cents, 0)), 0) AS total
       FROM accounts a
       LEFT JOIN (
         SELECT account_id, SUM(signed_amount_cents) AS delta_cents
         FROM transactions
         WHERE owner_id = ? AND deleted_at IS NULL
         GROUP BY account_id
       ) agg ON agg.account_id = a.id
       WHERE a.owner_id = ?
         AND a.archived_at IS NULL
         AND a.is_spendable = 1`
    )
    .get(ownerId, ownerId) as { total: number } | undefined;

  return row?.total ?? 0;
}

export interface CreateAccountInput {
  name: string;
  type: AccountType;
  startingBalanceCents: number;
  isSpendable: boolean;
}

export function createAccount(
  handle: DatabaseHandle,
  ownerId: string,
  input: CreateAccountInput
): string {
  assertIntegerCents(input.startingBalanceCents, 'startingBalanceCents');
  const id = randomUUID();
  const now = Date.now();
  const maxOrder = handle.db
    .select({ max: sql<number>`COALESCE(MAX(${accounts.sortOrder}), -1)` })
    .from(accounts)
    .where(eq(accounts.ownerId, ownerId))
    .get();

  handle.db
    .insert(accounts)
    .values({
      id,
      ownerId,
      name: input.name.trim(),
      type: input.type,
      startingBalanceCents: input.startingBalanceCents,
      isSpendable: input.isSpendable,
      sortOrder: (maxOrder?.max ?? -1) + 1,
      createdAt: now,
      updatedAt: now
    })
    .run();

  return id;
}

export interface UpdateAccountInput {
  name: string;
  type: AccountType;
  startingBalanceCents: number;
  isSpendable: boolean;
}

export function updateAccount(
  handle: DatabaseHandle,
  ownerId: string,
  accountId: string,
  input: UpdateAccountInput
): boolean {
  assertIntegerCents(input.startingBalanceCents, 'startingBalanceCents');
  const res = handle.db
    .update(accounts)
    .set({
      name: input.name.trim(),
      type: input.type,
      startingBalanceCents: input.startingBalanceCents,
      isSpendable: input.isSpendable,
      updatedAt: Date.now()
    })
    .where(and(eq(accounts.id, accountId), eq(accounts.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}

export function setAccountArchived(
  handle: DatabaseHandle,
  ownerId: string,
  accountId: string,
  archived: boolean
): boolean {
  const now = Date.now();
  const res = handle.db
    .update(accounts)
    .set({
      archivedAt: archived ? now : null,
      updatedAt: now
    })
    .where(and(eq(accounts.id, accountId), eq(accounts.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}
