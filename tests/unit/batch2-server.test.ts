import { describe, expect, it } from 'vitest';
import { createInitialOwner } from '#lib/server/setup';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories, setCategoryMonthlyLimit } from '#lib/server/queries/categories';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  dismissLowPointWarning,
  dismissSpottedSubscription,
  getCategoryLimitsForMonth,
  getSpottedSubscriptionsForOwner,
  setRuleCushionEnabled
} from '#lib/server/queries/planning';
import { createRecurringRule } from '#lib/server/queries/recurring';
import { createTransaction } from '#lib/server/queries/transactions';

describe('Batch 2 — Server queries, persistence & backup compatibility', () => {
  it('persists cushions, low-point dismissal, spotted dismissals, category limits, and round-trips backups', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'planner',
      password: 'planner-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const accounts = listAccountsWithBalances(handle, userId);
    const bank = accounts[0]!;
    const cats = listCategories(handle, userId);
    const food = cats.find((c) => c.name === 'Food')!;
    const fun = cats.find((c) => c.name === 'Fun')!;

    // Seed balance + 3 monthly "Video" charges (for subscription spotting) + Food/Fun spending
    createTransaction(handle, userId, {
      type: 'income',
      amountCents: 100_000,
      date: '2026-12-01',
      description: 'Paycheck',
      accountId: bank.id
    });
    for (const d of ['2026-10-03', '2026-11-03', '2026-12-03']) {
      createTransaction(handle, userId, {
        type: 'expense',
        amountCents: 1_299,
        date: d,
        description: 'Video',
        accountId: bank.id,
        categoryId: fun.id
      });
    }
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 24_000,
      date: '2026-12-05',
      description: 'Groceries',
      accountId: bank.id,
      categoryId: food.id
    });
    // Adjustment must NOT count toward category limits
    createTransaction(handle, userId, {
      type: 'adjustment',
      signedAmountCents: -50_000,
      date: '2026-12-06',
      description: 'Balance adjustment',
      accountId: bank.id
    });

    // 1. Category limits: Food €300 (80% -> approaching), Fun €10 (over!)
    setCategoryMonthlyLimit(handle, userId, food.id, 30_000);
    setCategoryMonthlyLimit(handle, userId, fun.id, 1_000);
    const limits = getCategoryLimitsForMonth(handle, userId, '2026-12');
    expect(limits.find((l) => l.categoryName === 'Food')?.status).toBe('approaching');
    expect(limits.find((l) => l.categoryName === 'Fun')?.status).toBe('over');

    // 2. Subscription spotting detects Video, then dismissal hides it
    const spotted1 = getSpottedSubscriptionsForOwner(handle, userId, '2026-12-08');
    expect(spotted1.some((s) => s.normalizedName === 'video')).toBe(true);
    dismissSpottedSubscription(handle, userId, 'Video');
    const spotted2 = getSpottedSubscriptionsForOwner(handle, userId, '2026-12-08');
    expect(spotted2.some((s) => s.normalizedName === 'video')).toBe(false);

    // 3. Yearly bill cushion + low-point dismissal
    const insId = createRecurringRule(handle, userId, {
      name: 'Insurance',
      kind: 'bill',
      amountCents: 24_000,
      frequency: 'yearly',
      anchorDate: '2026-06-15',
      trackFromDate: '2026-12-08',
      accountId: bank.id
    });
    expect(setRuleCushionEnabled(handle, userId, insId, true, '2026-12-08')).toBe(true);

    const ov1 = getOwnerFinancialOverview(handle, userId, '2026-12-08', { horizonMonths: 3 });
    expect(ov1.safeToSpend.billCushions).toHaveLength(1);
    expect(ov1.safeToSpend.billCushionsCents).toBeGreaterThan(0);

    dismissLowPointWarning(handle, userId, ov1.lowPoint.dismissKey);
    const ov2 = getOwnerFinancialOverview(handle, userId, '2026-12-08', { horizonMonths: 3 });
    expect(ov2.lowPoint.isDismissed).toBe(true);

    // 4. Backup & restore round-trip preserves all Batch 2 state
    const exported = exportOwnerBackup(handle, userId);
    expect(exported.settings.comfortCents).toBe(5000);
    expect(exported.settings.lowPointDismissedKey).toBe(ov1.lowPoint.dismissKey);
    expect(exported.dismissedSubscriptionSuggestions).toHaveLength(1);
    expect(exported.recurringRules?.[0]?.cushionEnabled).toBe(true);
    expect(exported.categories.find((c) => c.name === 'Food')?.monthlyLimitCents).toBe(30_000);

    const fresh = createDatabase(':memory:');
    const { userId: freshUser } = await createInitialOwner(fresh, {
      username: 'restored',
      password: 'restored-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    restoreOwnerBackup(fresh, freshUser, exported);
    const restoredOv = getOwnerFinancialOverview(fresh, freshUser, '2026-12-08', { horizonMonths: 3 });
    expect(restoredOv.safeToSpend.billCushionsCents).toBe(ov1.safeToSpend.billCushionsCents);
    expect(restoredOv.lowPoint.isDismissed).toBe(true);
    expect(getSpottedSubscriptionsForOwner(fresh, freshUser, '2026-12-08')).toHaveLength(0);
    expect(getCategoryLimitsForMonth(fresh, freshUser, '2026-12')).toHaveLength(2);

    // 5. Legacy backup (without Batch 2 fields) still restores cleanly!
    const legacy = JSON.parse(JSON.stringify(exported)) as Record<string, unknown>;
    delete legacy.dismissedSubscriptionSuggestions;
    delete (legacy.settings as Record<string, unknown>).comfortCents;
    delete (legacy.settings as Record<string, unknown>).lowPointDismissedKey;
    for (const c of legacy.categories as Array<Record<string, unknown>>) delete c.monthlyLimitCents;
    for (const r of legacy.recurringRules as Array<Record<string, unknown>>) {
      delete r.cushionEnabled;
      delete r.cushionStartedOn;
    }
    expect(() => restoreOwnerBackup(fresh, freshUser, legacy)).not.toThrow();

    handle.sqlite.close();
    fresh.sqlite.close();
  });
});
