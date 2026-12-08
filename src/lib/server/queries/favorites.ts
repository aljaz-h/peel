import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { assertIntegerCents } from '#lib/domain/money';
import type { DatabaseHandle } from '../db';
import { accounts, categories, favorites } from '../db/schema';

export interface FavoriteRecord {
  id: string;
  name: string;
  type: 'expense' | 'income';
  amountCents: number;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string;
  accountName: string;
  notes: string | null;
  sortOrder: number;
}

export function listFavorites(handle: DatabaseHandle, ownerId: string): FavoriteRecord[] {
  return handle.sqlite
    .prepare(
      `SELECT
         f.id,
         f.name,
         f.type,
         f.amount_cents AS amountCents,
         f.category_id AS categoryId,
         c.name AS categoryName,
         f.account_id AS accountId,
         a.name AS accountName,
         f.notes,
         f.sort_order AS sortOrder
       FROM favorites f
       JOIN accounts a ON a.id = f.account_id
       LEFT JOIN categories c ON c.id = f.category_id
       WHERE f.owner_id = ?
       ORDER BY f.sort_order ASC, f.created_at ASC`
    )
    .all(ownerId) as FavoriteRecord[];
}

export interface UpsertFavoriteInput {
  name: string;
  type?: 'expense' | 'income';
  amountCents: number;
  categoryId?: string | null;
  accountId: string;
  notes?: string | null;
}

export function createFavorite(
  handle: DatabaseHandle,
  ownerId: string,
  input: UpsertFavoriteInput
): string {
  assertIntegerCents(input.amountCents, 'amountCents');
  if (input.amountCents <= 0) {
    throw new RangeError('Favorite amountCents must be positive');
  }
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new RangeError('Favorite name is required');
  }

  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) throw new Error('ACCOUNT_NOT_FOUND');

  let validCatId: string | null = null;
  if (input.categoryId) {
    const cat = handle.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.ownerId, ownerId)))
      .get();
    if (!cat) throw new Error('CATEGORY_NOT_FOUND');
    validCatId = cat.id;
  }

  const maxOrderRow = handle.sqlite
    .prepare(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM favorites WHERE owner_id = ?`)
    .get(ownerId) as { m: number };

  const id = randomUUID();
  const now = Date.now();
  handle.db
    .insert(favorites)
    .values({
      id,
      ownerId,
      name: cleanName,
      type: input.type ?? 'expense',
      amountCents: input.amountCents,
      categoryId: validCatId,
      accountId: input.accountId,
      notes: input.notes?.trim() || null,
      sortOrder: maxOrderRow.m + 1,
      createdAt: now,
      updatedAt: now
    })
    .run();

  return id;
}

export function updateFavorite(
  handle: DatabaseHandle,
  ownerId: string,
  id: string,
  input: UpsertFavoriteInput
): boolean {
  assertIntegerCents(input.amountCents, 'amountCents');
  if (input.amountCents <= 0) {
    throw new RangeError('Favorite amountCents must be positive');
  }
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new RangeError('Favorite name is required');
  }

  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) throw new Error('ACCOUNT_NOT_FOUND');

  let validCatId: string | null = null;
  if (input.categoryId) {
    const cat = handle.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.ownerId, ownerId)))
      .get();
    if (!cat) throw new Error('CATEGORY_NOT_FOUND');
    validCatId = cat.id;
  }

  const res = handle.db
    .update(favorites)
    .set({
      name: cleanName,
      type: input.type ?? 'expense',
      amountCents: input.amountCents,
      categoryId: validCatId,
      accountId: input.accountId,
      notes: input.notes?.trim() || null,
      updatedAt: Date.now()
    })
    .where(and(eq(favorites.id, id), eq(favorites.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}

export function deleteFavorite(handle: DatabaseHandle, ownerId: string, id: string): boolean {
  const res = handle.db
    .delete(favorites)
    .where(and(eq(favorites.id, id), eq(favorites.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}
