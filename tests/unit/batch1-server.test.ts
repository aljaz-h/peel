import { describe, expect, it } from 'vitest';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import {
  createFavorite,
  deleteFavorite,
  listFavorites,
  updateFavorite
} from '#lib/server/queries/favorites';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  createRecurringRule,
  listOccurrencesInRange,
  markOccurrencePaid
} from '#lib/server/queries/recurring';
import { getStatsSummary } from '#lib/server/queries/stats';
import {
  createTransaction,
  getMonthSummary,
  lookupLastCategoryForDescription,
  softDeleteTransaction
} from '#lib/server/queries/transactions';
import { createInitialOwner } from '#lib/server/setup';

describe('Batch 1 server logic: adjustments, auto-categories, favorites, bill undo, and backups', () => {
  it('records +/- balance adjustments that change balances, stay out of spending stats, and can be undone', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;

    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 2_000,
      date: '2026-12-08',
      description: 'Groceries',
      categoryId: food.id,
      accountId: bank.id
    });

    // Negative adjustment (-€12.50) and positive adjustment (+€5.00)
    const adjNeg = createTransaction(handle, userId, {
      type: 'adjustment',
      signedAmountCents: -1_250,
      date: '2026-12-08',
      description: 'Balance adjustment',
      accountId: bank.id
    });
    const adjPos = createTransaction(handle, userId, {
      type: 'adjustment',
      signedAmountCents: 500,
      date: '2026-12-08',
      description: 'Balance adjustment',
      accountId: bank.id
    });

    // Balance reflects expense + both adjustments: -2000 - 1250 + 500 = -2750
    expect(listAccountsWithBalances(handle, userId).find((a) => a.id === bank.id)?.balanceCents).toBe(
      -2_750
    );

    // Month summary & Stats MUST exclude adjustments completely
    const summary = getMonthSummary(handle, userId, '2026-12');
    expect(summary.spentCents).toBe(2_000);
    expect(summary.inThisMonthCents).toBe(0);

    const stats = getStatsSummary(handle, userId, '2026-12-08', 'month');
    expect(stats.totalSpentCents).toBe(2_000);

    // Undoing (soft-deleting) both adjustments restores balance to -2000
    softDeleteTransaction(handle, userId, adjNeg.id);
    softDeleteTransaction(handle, userId, adjPos.id);
    expect(listAccountsWithBalances(handle, userId).find((a) => a.id === bank.id)?.balanceCents).toBe(
      -2_000
    );

    handle.sqlite.close();
  });

  it('auto-categorizes from last used category using expression index idx_tx_owner_desc_cat', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const card = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Card')!;
    const cats = listCategories(handle, userId);
    const food = cats.find((c) => c.name === 'Food')!;
    const shopping = cats.find((c) => c.name === 'Shopping')!;

    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 1_500,
      date: '2026-12-01',
      description: 'Lidl',
      categoryId: shopping.id,
      accountId: card.id
    });
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 2_400,
      date: '2026-12-07',
      description: 'Lidl',
      categoryId: food.id,
      accountId: card.id
    });

    // Should pick Food (most recent for "lidl", case-insensitive)
    const hit = lookupLastCategoryForDescription(handle, userId, '  lidl ', 'expense');
    expect(hit).toEqual({ categoryId: food.id, categoryName: 'Food' });

    // Verify SQLite uses idx_tx_owner_desc_cat
    const plan = handle.sqlite
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT t.category_id
         FROM transactions t
         WHERE t.owner_id = ? AND t.deleted_at IS NULL AND lower(t.description) = lower(?) AND t.type = 'expense'
         ORDER BY t.date DESC
         LIMIT 1`
      )
      .all(userId, 'lidl') as Array<{ detail: string }>;
    expect(plan.some((p) => p.detail.includes('idx_tx_owner_desc_cat'))).toBe(true);

    handle.sqlite.close();
  });

  it('supports favorites CRUD, backup/restore (with legacy compatibility), and undoing a bill payment makes it unpaid again', async () => {
    const today = '2026-12-08';
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const card = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Card')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;

    // Favorites CRUD
    const favId = createFavorite(handle, userId, {
      name: 'Coffee',
      type: 'expense',
      amountCents: 250,
      categoryId: food.id,
      accountId: card.id
    });
    expect(listFavorites(handle, userId)).toHaveLength(1);

    updateFavorite(handle, userId, favId, {
      name: 'Oat latte',
      type: 'expense',
      amountCents: 320,
      categoryId: food.id,
      accountId: card.id
    });
    expect(listFavorites(handle, userId)[0]?.name).toBe('Oat latte');
    expect(listFavorites(handle, userId)[0]?.amountCents).toBe(320);

    // Positive adjustment + favorite included in backup & restored into empty install
    createTransaction(handle, userId, {
      type: 'adjustment',
      signedAmountCents: 1_000,
      date: today,
      description: 'Balance adjustment',
      accountId: card.id
    });
    const backup = exportOwnerBackup(handle, userId);
    expect(backup.favorites).toHaveLength(1);

    const fresh = createDatabase(':memory:');
    const { userId: freshUser } = await createInitialOwner(fresh, {
      username: 'fresh',
      password: 'fresh-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    restoreOwnerBackup(fresh, freshUser, backup);
    expect(listFavorites(fresh, freshUser)[0]?.name).toBe('Oat latte');
    expect(listAccountsWithBalances(fresh, freshUser).find((a) => a.name === 'Card')?.balanceCents).toBe(
      1_000
    );

    // Older backup without `favorites` key still restores cleanly
    const legacy = JSON.parse(JSON.stringify(backup)) as typeof backup;
    delete legacy.favorites;
    restoreOwnerBackup(fresh, freshUser, legacy);
    expect(listFavorites(fresh, freshUser)).toHaveLength(0);

    // Delete favorite works
    expect(deleteFavorite(handle, userId, favId)).toBe(true);
    expect(listFavorites(handle, userId)).toHaveLength(0);

    // Undoing a bill payment makes the bill UNPAID again in Safe to spend & calendar!
    const gymId = createRecurringRule(handle, userId, {
      name: 'Gym',
      kind: 'subscription',
      amountCents: 2_900,
      frequency: 'monthly',
      anchorDate: '2026-12-15',
      trackFromDate: today,
      accountId: card.id,
      categoryId: food.id
    });
    const paid = markOccurrencePaid(handle, userId, {
      ruleId: gymId,
      originalDueDate: '2026-12-15',
      paidDate: today
    });
    expect(
      listOccurrencesInRange(handle, userId, '2026-12-01', '2026-12-31', today)[0]?.isPaid
    ).toBe(true);
    expect(getOwnerFinancialOverview(handle, userId, today).safeToSpend.unpaidBillsCents).toBe(0);

    // Undo (soft-delete the linked payment transaction) -> Gym becomes unpaid again!
    softDeleteTransaction(handle, userId, paid.transactionId);
    expect(
      listOccurrencesInRange(handle, userId, '2026-12-01', '2026-12-31', today)[0]?.isPaid
    ).toBe(false);
    expect(getOwnerFinancialOverview(handle, userId, today).safeToSpend.unpaidBillsCents).toBe(2_900);

    // Can be marked paid again after undo without unique-index collision!
    const repaid = markOccurrencePaid(handle, userId, {
      ruleId: gymId,
      originalDueDate: '2026-12-15',
      paidDate: today
    });
    expect(repaid.alreadyPaid).toBe(false);

    handle.sqlite.close();
    fresh.sqlite.close();
  });
});
