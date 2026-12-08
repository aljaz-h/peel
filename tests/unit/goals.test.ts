import { describe, expect, it } from 'vitest';
import { createDatabase } from '#lib/server/db';
import {
  createAccount,
  getSpendableBalanceCents,
  listAccountsWithBalances,
  updateAccount
} from '#lib/server/queries/accounts';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  createGoal,
  listGoalsWithDetails,
  recordGoalContribution,
  reorderGoals
} from '#lib/server/queries/goals';
import { createInitialOwner } from '#lib/server/setup';

describe('goals (virtual envelopes, account-linked math, atomic sync, withdrawals)', () => {
  it('keeps saved_cents in atomic sync with goal_contributions, handles spendable vs non-spendable accounts, and avoids double deduction', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    updateAccount(handle, userId, bank.id, {
      name: 'Bank',
      type: 'checking',
      startingBalanceCents: 200_000, // €2,000 spendable
      isSpendable: true
    });

    const savingsId = createAccount(handle, userId, {
      name: 'Savings',
      type: 'savings',
      startingBalanceCents: 0,
      isSpendable: false
    });

    // Goal 1: linked to SPENDABLE Bank account (€100/mo planned)
    const tripId = createGoal(handle, userId, {
      name: 'Summer trip',
      accountId: bank.id,
      targetCents: 50_000,
      monthlyContributionCents: 10_000
    });

    // Goal 2: linked to NON-SPENDABLE Savings account (€50/mo planned)
    const rainyId = createGoal(handle, userId, {
      name: 'Rainy day',
      accountId: savingsId,
      targetCents: 100_000,
      monthlyContributionCents: 5_000
    });

    // Deposit €100 into spendable-linked Trip goal -> reserves €100 inside Bank (no transfer)
    const d1 = recordGoalContribution(handle, userId, {
      goalId: tripId,
      signedAmountCents: 10_000,
      date: '2026-12-08'
    });
    expect(d1.newSavedCents).toBe(10_000);
    expect(d1.linkedTransactionId).toBeNull();
    expect(getSpendableBalanceCents(handle, userId)).toBe(200_000);

    // Deposit €50 into non-spendable Rainy day goal -> records real transfer Bank -> Savings!
    const d2 = recordGoalContribution(handle, userId, {
      goalId: rainyId,
      signedAmountCents: 5_000,
      date: '2026-12-08',
      sourceAccountId: bank.id
    });
    expect(d2.newSavedCents).toBe(5_000);
    expect(d2.linkedTransactionId).not.toBeNull();
    // Bank spendable balance dropped by €50 -> €1,950
    expect(getSpendableBalanceCents(handle, userId)).toBe(195_000);

    // Verify Safe to spend:
    // Spendable = €1,950
    // Reserved (spendable goals only) = €100 (Rainy day €50 is NOT deducted a second time!)
    // Planned remaining this cycle = Trip €0 (already added €100!) + Rainy day €0 (already added €50!)
    // Safe to spend = €1,950 - €100 = €1,850 (185_000 cents)
    const overview = getOwnerFinancialOverview(handle, userId, '2026-12-08');
    expect(overview.safeToSpend.spendableBalanceCents).toBe(195_000);
    expect(overview.safeToSpend.reservedGoalSavingsCents).toBe(10_000);
    expect(overview.safeToSpend.plannedGoalsCents).toBe(0);
    expect(overview.safeToSpend.safeToSpendCents).toBe(185_000);

    // Withdrawal from Trip (€30) reduces saved_cents and frees €30 in Safe to spend
    const w1 = recordGoalContribution(handle, userId, {
      goalId: tripId,
      signedAmountCents: -3_000,
      date: '2026-12-08'
    });
    expect(w1.newSavedCents).toBe(7_000);

    // Over-withdrawal is rejected
    expect(() =>
      recordGoalContribution(handle, userId, {
        goalId: tripId,
        signedAmountCents: -10_000,
        date: '2026-12-08'
      })
    ).toThrow('INSUFFICIENT_GOAL_BALANCE');

    // Verify saved_cents strictly equals SUM(goal_contributions) in SQLite (zero drift!)
    const driftCheck = handle.sqlite
      .prepare(
        `SELECT g.id, g.saved_cents AS cached, COALESCE(SUM(gc.amount_cents), 0) AS ledger
         FROM goals g
         LEFT JOIN goal_contributions gc ON gc.goal_id = g.id
         WHERE g.owner_id = ?
         GROUP BY g.id`
      )
      .all(userId) as Array<{ id: string; cached: number; ledger: number }>;
    for (const row of driftCheck) {
      expect(row.cached).toBe(row.ledger);
    }

    // Complete Trip goal -> sets justCompleted = true
    const done = recordGoalContribution(handle, userId, {
      goalId: tripId,
      signedAmountCents: 43_000,
      date: '2026-12-08'
    });
    expect(done.justCompleted).toBe(true);

    // Reorder goals
    reorderGoals(handle, userId, [rainyId, tripId]);
    const reordered = listGoalsWithDetails(handle, userId, '2026-12-01');
    expect(reordered.map((g) => g.id)).toEqual([rainyId, tripId]);

    handle.sqlite.close();
  });
});
