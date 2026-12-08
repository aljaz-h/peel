import { and, count, eq, isNull } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { accounts, categories } from '#lib/server/db/schema';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  const ownerId = locals.user!.id;
  const db = getDb();

  const accountRow = db
    .select({ total: count() })
    .from(accounts)
    .where(and(eq(accounts.ownerId, ownerId), isNull(accounts.archivedAt)))
    .get();

  const categoryRow = db
    .select({ total: count() })
    .from(categories)
    .where(and(eq(categories.ownerId, ownerId), isNull(categories.archivedAt)))
    .get();

  return {
    accountCount: accountRow?.total ?? 0,
    categoryCount: categoryRow?.total ?? 0
  };
};
