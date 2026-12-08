import { describe, expect, it } from 'vitest';
import { getIsoWeekKey, isWeeklyCheckinDue } from '#lib/domain/checkin';
import { breaksNoSpendStreak, computeNoSpendStreak } from '#lib/domain/streaks';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import {
  getMonthlyRecapForOwner,
  getNoSpendStreakForOwner,
  getWeeklyCheckinData,
  markWeeklyCheckinDone,
  updateCheckinAndFunSettings
} from '#lib/server/queries/checkins';
import { createTransaction } from '#lib/server/queries/transactions';
import { createInitialOwner } from '#lib/server/setup';

describe('Batch 5: No-spend streaks, weekly check-in, and monthly recap', () => {
  it('counts no-spend streaks while ensuring bills, transfers, income, and adjustments never break a streak', () => {
    expect(
      breaksNoSpendStreak({
        date: '2026-12-08',
        type: 'transfer',
        recurringRuleId: null,
        categoryName: null
      })
    ).toBe(false);
    expect(
      breaksNoSpendStreak({
        date: '2026-12-08',
        type: 'adjustment',
        recurringRuleId: null,
        categoryName: null
      })
    ).toBe(false);
    expect(
      breaksNoSpendStreak({
        date: '2026-12-08',
        type: 'expense',
        recurringRuleId: 'rule-rent',
        categoryName: 'Bills'
      })
    ).toBe(false);
    expect(
      breaksNoSpendStreak({
        date: '2026-12-08',
        type: 'expense',
        recurringRuleId: null,
        categoryName: 'Bills'
      })
    ).toBe(false);
    expect(
      breaksNoSpendStreak({
        date: '2026-12-08',
        type: 'expense',
        recurringRuleId: null,
        categoryName: 'Food'
      })
    ).toBe(true);

    // Activity started Dec 1. Discretionary spend on Dec 5 only.
    // Dec 6 has a recurring bill, Dec 7 has a transfer -> neither breaks the streak!
    // Current streak on Dec 8 = Dec 6, 7, 8 (3 days). Best = Dec 1, 2, 3, 4 (4 days).
    const res = computeNoSpendStreak({
      today: '2026-12-08',
      earliestActivityDate: '2026-12-01',
      transactions: [
        { date: '2026-12-05', type: 'expense', recurringRuleId: null, categoryName: 'Food' },
        { date: '2026-12-06', type: 'expense', recurringRuleId: 'r-power', categoryName: 'Bills' },
        { date: '2026-12-07', type: 'transfer', recurringRuleId: null, categoryName: null }
      ]
    });
    expect(res.currentStreakDays).toBe(3);
    expect(res.bestStreakDays).toBe(4);
    expect(res.noSpendDaysThisMonth).toBe(7); // 8 days elapsed minus Dec 5
    expect(res.daysElapsedThisMonth).toBe(8);
  });

  it('starts optional features OFF by default, marks weekly check-in done/skipped per ISO week, and round-trips in backup', async () => {
    expect(getIsoWeekKey('2026-12-08')).toMatch(/^\d{4}-W\d{2}$/);
    expect(
      isWeeklyCheckinDue({ enabled: false, today: '2026-12-08', lastCheckinWeekKey: null })
    ).toBe(false);
    expect(
      isWeeklyCheckinDue({ enabled: true, today: '2026-12-08', lastCheckinWeekKey: null })
    ).toBe(true);
    expect(
      isWeeklyCheckinDue({
        enabled: true,
        today: '2026-12-08',
        lastCheckinWeekKey: getIsoWeekKey('2026-12-08')
      })
    ).toBe(false);

    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'b5user',
      password: 'b5-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    // Optional features start OFF by default
    let checkin = getWeeklyCheckinData(handle, userId, '2026-12-08');
    expect(checkin.enabled).toBe(false);
    expect(checkin.due).toBe(false);

    // Enable weekly check-in & streaks
    updateCheckinAndFunSettings(handle, userId, {
      weeklyCheckinEnabled: true,
      showNoSpendStreaks: true
    });
    checkin = getWeeklyCheckinData(handle, userId, '2026-12-08');
    expect(checkin.enabled).toBe(true);
    expect(checkin.due).toBe(true);

    // Completing/skipping silences it for the rest of the ISO week
    markWeeklyCheckinDone(handle, userId, '2026-12-08');
    checkin = getWeeklyCheckinData(handle, userId, '2026-12-08');
    expect(checkin.due).toBe(false);

    // Next week it becomes due again
    const nextWeek = getWeeklyCheckinData(handle, userId, '2026-12-15');
    expect(nextWeek.due).toBe(true);

    // Monthly recap & streak integration
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 1250,
      date: '2026-12-04',
      description: 'Lunch',
      categoryId: food.id,
      accountId: bank.id
    });

    const streak = getNoSpendStreakForOwner(handle, userId, '2026-12-08');
    expect(streak.currentStreakDays).toBe(4); // Dec 5, 6, 7, 8
    const recap = getMonthlyRecapForOwner(handle, userId, '2026-12-08', 'en-IE');
    expect(recap.topCategoryName).toBe('Food');
    expect(recap.totalSpentCents).toBe(1250);
    expect(recap.noSpendDays).toBe(7);

    // Backup/restore preserves Batch 5 settings
    const exported = exportOwnerBackup(handle, userId);
    expect(exported.settings.weeklyCheckinEnabled).toBe(true);
    expect(exported.settings.showNoSpendStreaks).toBe(true);

    const fresh = createDatabase(':memory:');
    const { userId: u2 } = await createInitialOwner(fresh, {
      username: 'b5fresh',
      password: 'b5-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    restoreOwnerBackup(fresh, u2, exported);
    const restoredCheckin = getWeeklyCheckinData(fresh, u2, '2026-12-08');
    expect(restoredCheckin.enabled).toBe(true);
    expect(restoredCheckin.due).toBe(false);

    handle.sqlite.close();
    fresh.sqlite.close();
  });
});
