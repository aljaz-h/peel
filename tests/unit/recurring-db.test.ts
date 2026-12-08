import { describe, expect, it } from 'vitest';
import { createDatabase } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import {
  createRecurringRule,
  getOwnerPaydayWindow,
  listEnrichedRecurringRules,
  listOccurrencesInRange,
  listPriceHistory,
  markOccurrencePaid,
  runAutoPostForOwner,
  setOccurrenceOverride,
  updateRecurringRule
} from '#lib/server/queries/recurring';
import { listTransactionsPage } from '#lib/server/queries/transactions';
import { createInitialOwner } from '#lib/server/setup';

describe('recurring DB rules, price history, payday overrides, and auto-post', () => {
  it('tracks price history, prevents double-counting when marked paid, and enforces one main payday', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const billsCat = listCategories(handle, userId).find((c) => c.name === 'Bills')!;
    const incomeCat = listCategories(handle, userId).find((c) => c.name === 'Income')!;

    // Create subscription & update its price -> logs price history
    const subId = createRecurringRule(handle, userId, {
      name: 'Cloud storage',
      kind: 'subscription',
      amountCents: 199,
      frequency: 'monthly',
      anchorDate: '2026-12-22',
      accountId: bank.id,
      categoryId: billsCat.id
    });

    updateRecurringRule(
      handle,
      userId,
      subId,
      {
        name: 'Cloud storage',
        kind: 'subscription',
        amountCents: 299,
        frequency: 'monthly',
        anchorDate: '2026-12-22',
        accountId: bank.id,
        categoryId: billsCat.id
      },
      '2026-12-08'
    );

    const history = listPriceHistory(handle, userId, subId);
    expect(history).toHaveLength(1);
    expect(history[0]?.oldAmountCents).toBe(199);
    expect(history[0]?.newAmountCents).toBe(299);

    const enriched = listEnrichedRecurringRules(handle, userId, '2026-12-08');
    expect(enriched[0]?.latestPriceIncrease?.newAmountCents).toBe(299);

    // Mark Dec 22 occurrence paid -> creates linked transaction; calling twice is idempotent
    const paid1 = markOccurrencePaid(handle, userId, {
      ruleId: subId,
      originalDueDate: '2026-12-22',
      paidDate: '2026-12-22'
    });
    const paid2 = markOccurrencePaid(handle, userId, {
      ruleId: subId,
      originalDueDate: '2026-12-22',
      paidDate: '2026-12-22'
    });
    expect(paid1.alreadyPaid).toBe(false);
    expect(paid2.alreadyPaid).toBe(true);
    expect(paid2.transactionId).toBe(paid1.transactionId);

    // Occurrence in range is marked isPaid = true (never counted twice!)
    const occs = listOccurrencesInRange(handle, userId, '2026-12-01', '2026-12-31', '2026-12-08');
    const decOcc = occs.find((o) => o.ruleId === subId && o.originalDueDate === '2026-12-22');
    expect(decOcc?.isPaid).toBe(true);

    // Main payday rule + moving a single payday early
    const payId = createRecurringRule(handle, userId, {
      name: 'Salary',
      kind: 'income',
      isMainPayday: true,
      amountCents: 145000,
      frequency: 'monthly',
      anchorDate: '2026-01-20',
      accountId: bank.id,
      categoryId: incomeCat.id
    });

    expect(getOwnerPaydayWindow(handle, userId, '2026-12-08').nextPaydayDate).toBe('2026-12-20');

    setOccurrenceOverride(handle, userId, {
      recurringRuleId: payId,
      originalDueDate: '2026-12-20',
      action: 'reschedule',
      rescheduledDate: '2026-12-18'
    });
    expect(getOwnerPaydayWindow(handle, userId, '2026-12-08').nextPaydayDate).toBe('2026-12-18');

    // Auto-post is off by default; only posts when explicitly enabled
    expect(runAutoPostForOwner(handle, userId, '2026-12-10')).toBe(0);

    createRecurringRule(handle, userId, {
      name: 'Music',
      kind: 'subscription',
      amountCents: 1099,
      frequency: 'monthly',
      anchorDate: '2026-12-09',
      accountId: bank.id,
      categoryId: billsCat.id,
      autoPost: true
    });
    expect(runAutoPostForOwner(handle, userId, '2026-12-10')).toBe(1);
    expect(runAutoPostForOwner(handle, userId, '2026-12-10')).toBe(0); // idempotent!
    expect(listTransactionsPage(handle, userId).items).toHaveLength(2); // Cloud storage + Music

    handle.sqlite.close();
  });
});
