import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseHandle } from '../db';
import { categories } from '../db/schema';

export type CategoryKind = 'expense' | 'income';

export interface CategoryRecord {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string | null;
  monthlyLimitCents: number | null;
  sortOrder: number;
  archivedAt: number | null;
}

export function listCategories(
  handle: DatabaseHandle,
  ownerId: string,
  includeArchived = false
): CategoryRecord[] {
  const whereClause = includeArchived
    ? eq(categories.ownerId, ownerId)
    : and(eq(categories.ownerId, ownerId), isNull(categories.archivedAt));

  return handle.db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
      icon: categories.icon,
      monthlyLimitCents: categories.monthlyLimitCents,
      sortOrder: categories.sortOrder,
      archivedAt: categories.archivedAt
    })
    .from(categories)
    .where(whereClause)
    .orderBy(asc(categories.kind), asc(categories.sortOrder), asc(categories.createdAt))
    .all();
}

export function createCategory(
  handle: DatabaseHandle,
  ownerId: string,
  input: { name: string; kind: CategoryKind }
): string {
  const id = randomUUID();
  const maxOrder = handle.db
    .select({ max: sql<number>`COALESCE(MAX(${categories.sortOrder}), -1)` })
    .from(categories)
    .where(and(eq(categories.ownerId, ownerId), eq(categories.kind, input.kind)))
    .get();

  handle.db
    .insert(categories)
    .values({
      id,
      ownerId,
      name: input.name.trim(),
      kind: input.kind,
      sortOrder: (maxOrder?.max ?? -1) + 1,
      createdAt: Date.now()
    })
    .run();

  return id;
}

export function updateCategory(
  handle: DatabaseHandle,
  ownerId: string,
  categoryId: string,
  input: { name: string }
): boolean {
  const res = handle.db
    .update(categories)
    .set({ name: input.name.trim() })
    .where(and(eq(categories.id, categoryId), eq(categories.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}

export function setCategoryArchived(
  handle: DatabaseHandle,
  ownerId: string,
  categoryId: string,
  archived: boolean
): boolean {
  const res = handle.db
    .update(categories)
    .set({ archivedAt: archived ? Date.now() : null })
    .where(and(eq(categories.id, categoryId), eq(categories.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}

export function setCategoryMonthlyLimit(
  handle: DatabaseHandle,
  ownerId: string,
  categoryId: string,
  monthlyLimitCents: number | null
): boolean {
  if (monthlyLimitCents !== null && (!Number.isInteger(monthlyLimitCents) || monthlyLimitCents <= 0)) {
    throw new RangeError('monthlyLimitCents must be a positive integer or null');
  }
  const res = handle.db
    .update(categories)
    .set({ monthlyLimitCents })
    .where(and(eq(categories.id, categoryId), eq(categories.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}

export function reorderCategories(
  handle: DatabaseHandle,
  ownerId: string,
  orderedIds: readonly string[]
): void {
  const updateStmt = handle.sqlite.prepare(
    `UPDATE categories SET sort_order = ? WHERE id = ? AND owner_id = ?`
  );
  const tx = handle.sqlite.transaction((ids: readonly string[]) => {
    ids.forEach((id, index) => {
      updateStmt.run(index, id, ownerId);
    });
  });
  tx(orderedIds);
}
