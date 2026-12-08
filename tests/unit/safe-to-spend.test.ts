import { describe, expect, it } from 'vitest';
import { computeSafeToSpend } from '#lib/domain/safe-to-spend';
import type { OccurrenceOverride, RecurringRuleSpec } from '#lib/domain/recurrence';

const paydayRule: RecurringRuleSpec = {
  id: 'pay-1',
  name: 'Paycheck',
  kind: 'income',
  isMainPayday: true,
  amountCents: 145000,
  frequency: 'monthly',
  anchorDate: '2026-01-20',
  trackFromDate: '2026-01-01',
  endDate: null,
  status: 'active',
  trialEndsOn: null,
  cancelByDate: null,
  remindDaysBefore: null,
  autoPost: false,
  accountId: 'bank',
  categoryId: null
};

const billDueBefore: RecurringRuleSpec = {
  ...paydayRule,
  id: 'bill-1',
  name: 'Gym',
  kind: 'subscription',
  isMainPayday: false,
  amountCents: 2900,
  anchorDate: '2026-12-15'
};

const billDueOnPayday: RecurringRuleSpec = {
  ...paydayRule,
  id: 'bill-2',
  name: 'Internet',
  kind: 'bill',
  isMainPayday: false,
  amountCents: 4000,
  anchorDate: '2026-11-20'
};

const overdueBill: RecurringRuleSpec = {
  ...paydayRule,
  id: 'bill-3',
  name: 'Phone',
  kind: 'bill',
  isMainPayday: false,
  amountCents: 1800,
  anchorDate: '2026-12-05'
};

describe('safe to spend calculation', () => {
  it('deducts unpaid bills before payday + overdue, spendable goal reserves, and remaining planned goal contributions', () => {
    const res = computeSafeToSpend({
      today: '2026-12-08',
      accounts: [
        { id: 'bank', name: 'Bank', balanceCents: 100_000, isSpendable: true },
        { id: 'savings', name: 'Savings', balanceCents: 200_000, isSpendable: false }
      ],
      rules: [paydayRule, billDueBefore, billDueOnPayday, overdueBill],
      overrides: [],
      // Nov 20 Internet bill was already paid; Dec 20 Internet is on next payday so excluded
      paidMap: new Map([['bill-2:2026-11-20', 'tx-nov-internet']]),
      goals: [
        // Spendable-linked goal: €200 already reserved, €100/mo planned, €40 already added this cycle -> €60 remaining planned
        {
          id: 'g1',
          name: 'Trip',
          accountId: 'bank',
          accountIsSpendable: true,
          targetCents: 100_000,
          savedCents: 20_000,
          monthlyContributionCents: 10_000,
          contributedThisCycleCents: 4_000
        },
        // Non-spendable-linked goal: €500 saved in Savings -> NOT deducted again from spendable balance!
        // Planned €50/mo, €0 added this cycle -> €50 planned
        {
          id: 'g2',
          name: 'Rainy day',
          accountId: 'savings',
          accountIsSpendable: false,
          targetCents: 300_000,
          savedCents: 50_000,
          monthlyContributionCents: 5_000,
          contributedThisCycleCents: 0
        }
      ]
    });

    // Spendable = 1000.00
    // Reserved (spendable goals only) = 200.00
    // Unpaid bills (< Dec 20) = Gym (29.00) + overdue Phone (18.00) = 47.00 (Internet on Dec 20 excluded!)
    // Planned goals remaining = Trip (60.00) + Rainy day (50.00) = 110.00
    // Safe to spend = 1000 - 200 - 47 - 110 = 643.00 (64300 cents)
    expect(res.spendableBalanceCents).toBe(100_000);
    expect(res.reservedGoalSavingsCents).toBe(20_000);
    expect(res.unpaidBillsCents).toBe(4_700);
    expect(res.plannedGoalsCents).toBe(11_000);
    expect(res.safeToSpendCents).toBe(64_300);
    expect(res.payday.daysUntilPayday).toBe(12);
  });

  it('includes ALL unpaid overdue bills from earlier pay cycles while excluding paid and skipped ones', () => {
    const multiCycleBill: RecurringRuleSpec = {
      ...paydayRule,
      id: 'bill-electric',
      name: 'Electricity',
      kind: 'bill',
      isMainPayday: false,
      amountCents: 5_000,
      anchorDate: '2026-09-10' // Sep 10, Oct 10, Nov 10 (all prior cycles!), Dec 10 (current cycle)
    };

    const overrides: OccurrenceOverride[] = [
      // Oct 10 was explicitly skipped -> must NOT count
      {
        recurringRuleId: 'bill-electric',
        originalDueDate: '2026-10-10',
        action: 'skip',
        rescheduledDate: null
      }
    ];

    // Sep 10 was already paid -> must NOT count
    // Nov 10 (prior cycle, overdue!) and Dec 10 (current cycle, upcoming) remain unpaid -> BOTH must count!
    const paidMap = new Map<string, string>([['bill-electric:2026-09-10', 'tx-sep-elec']]);

    // Also include a second bill overdue from 3 cycles ago (Aug 01) with zero payments or skips
    const ancientOverdueBill: RecurringRuleSpec = {
      ...paydayRule,
      id: 'bill-water',
      name: 'Water',
      kind: 'bill',
      isMainPayday: false,
      amountCents: 2_500,
      frequency: 'quarterly',
      anchorDate: '2026-08-01' // Aug 1 and Nov 1 -> BOTH unpaid & overdue from earlier cycles!
    };

    const res = computeSafeToSpend({
      today: '2026-12-08',
      accounts: [{ id: 'bank', name: 'Bank', balanceCents: 100_000, isSpendable: true }],
      rules: [paydayRule, multiCycleBill, ancientOverdueBill],
      overrides,
      paidMap,
      goals: []
    });

    const unpaidKeys = res.unpaidBills.map((b) => `${b.ruleId}:${b.originalDueDate}`);
    expect(unpaidKeys).toEqual([
      'bill-water:2026-08-01',
      'bill-water:2026-11-01',
      'bill-electric:2026-11-10',
      'bill-electric:2026-12-10'
    ]);
    // 25.00 + 25.00 + 50.00 + 50.00 = 150.00
    expect(res.unpaidBillsCents).toBe(15_000);
    expect(res.safeToSpendCents).toBe(85_000);
    expect(res.unpaidBills.filter((b) => b.isOverdue)).toHaveLength(3);
  });

  it('never counts a paid bill twice and allows negative Safe to spend', () => {
    const res = computeSafeToSpend({
      today: '2026-12-08',
      accounts: [{ id: 'bank', name: 'Bank', balanceCents: 1000, isSpendable: true }],
      rules: [paydayRule, billDueBefore, overdueBill],
      overrides: [],
      // Overdue Phone bill was already paid!
      paidMap: new Map([['bill-3:2026-12-05', 'tx-paid']]),
      goals: []
    });

    // Only Gym (2900) remains unpaid -> 1000 - 2900 = -1900
    expect(res.unpaidBillsCents).toBe(2900);
    expect(res.safeToSpendCents).toBe(-1900);
  });
});
