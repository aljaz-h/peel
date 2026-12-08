import { describe, expect, it } from 'vitest';
import {
  allocateCushionShares,
  computeRuleBillCushion
} from '#lib/domain/bill-cushion';
import { evaluateCategoryLimits } from '#lib/domain/category-limits';
import { buildCommandSuggestions } from '#lib/domain/command-bar';
import { computeLowPointAnalysis, evaluateAffordability } from '#lib/domain/planning';
import { resolvePaydayWindow, type RecurringRuleSpec } from '#lib/domain/recurrence';
import { computeSafeToSpend } from '#lib/domain/safe-to-spend';
import { spotSubscriptions } from '#lib/domain/subscription-spotting';

const mainPaydayRule: RecurringRuleSpec = {
  id: 'payday-1',
  name: 'Salary',
  kind: 'income',
  isMainPayday: true,
  amountCents: 200_000,
  frequency: 'monthly',
  anchorDate: '2026-01-20',
  trackFromDate: '2026-01-20',
  endDate: null,
  status: 'active',
  trialEndsOn: null,
  cancelByDate: null,
  remindDaysBefore: null,
  autoPost: false,
  accountId: 'acc-bank',
  categoryId: null
};

describe('Batch 2 — Yearly/quarterly bill cushion', () => {
  it('allocates exact integer-cent shares whose sum equals the bill', () => {
    for (const [amount, cycles] of [
      [10_000, 3],
      [24_000, 6],
      [29_999, 12],
      [100, 12],
      [1, 4]
    ] as const) {
      const shares = allocateCushionShares(amount, cycles);
      expect(shares).toHaveLength(cycles);
      expect(shares.every((s) => Number.isInteger(s) && s >= 0)).toBe(true);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it('reserves virtual share in future cycles and NEVER double-deducts in the cycle where the bill is due', () => {
    const insurance: RecurringRuleSpec = {
      id: 'bill-ins',
      name: 'Insurance',
      kind: 'bill',
      isMainPayday: false,
      amountCents: 24_000, // €240.00 yearly
      frequency: 'yearly',
      anchorDate: '2026-06-15',
      trackFromDate: '2026-12-08',
      endDate: null,
      status: 'active',
      trialEndsOn: null,
      cancelByDate: null,
      remindDaysBefore: null,
      autoPost: false,
      cushionEnabled: true,
      cushionStartedOn: '2026-12-08',
      accountId: 'acc-bank',
      categoryId: null
    };

    const accounts = [{ id: 'acc-bank', name: 'Bank', balanceCents: 100_000, isSpendable: true }];
    const rules = [mainPaydayRule, insurance];

    // 1. In Dec 2026 (future bill due Jun 15, 2027): 7 cycles (Dec..Jun), cycle 1 reserves 1/7th
    const stsDec = computeSafeToSpend({
      today: '2026-12-08',
      accounts,
      rules,
      overrides: [],
      paidMap: new Map(),
      goals: []
    });
    expect(stsDec.unpaidBillsCents).toBe(0);
    expect(stsDec.billCushions).toHaveLength(1);
    expect(stsDec.billCushionsCents).toBeGreaterThan(0);
    expect(stsDec.billCushionsCents).toBeLessThan(24_000);
    expect(stsDec.safeToSpendCents).toBe(100_000 - stsDec.billCushionsCents);

    // 2. In May 25, 2027 (pay cycle May 20..Jun 19 — the cycle WHERE June 15 Insurance IS DUE!):
    //    unpaidBills deducts the FULL €240.00, and billCushions MUST be 0 (never both!).
    const stsDueCycle = computeSafeToSpend({
      today: '2027-05-25',
      accounts,
      rules,
      overrides: [],
      paidMap: new Map(),
      goals: []
    });
    expect(stsDueCycle.unpaidBillsCents).toBe(24_000);
    expect(stsDueCycle.billCushionsCents).toBe(0);
    expect(stsDueCycle.billCushions).toHaveLength(0);
    expect(stsDueCycle.safeToSpendCents).toBe(100_000 - 24_000);

    // 3. Preview enabling cushion close to due date (Apr 25, 2027 -> only 2 cycles left: Apr/May + due cycle):
    //    takes half (€120.00) immediately!
    const paydayApr = resolvePaydayWindow(rules, '2027-04-25', []);
    const previewClose = computeRuleBillCushion({
      rule: { ...insurance, cushionEnabled: false, cushionStartedOn: null },
      today: '2027-04-25',
      payday: paydayApr,
      allRules: rules,
      overrides: [],
      paidMap: new Map(),
      previewStartedOn: '2027-04-25'
    });
    expect(previewClose?.isDueThisCycle).toBe(false);
    expect(previewClose?.totalCycles).toBe(2);
    expect(previewClose?.reservedNowCents).toBe(12_000);
  });
});

describe('Batch 2 — Can I afford it? & Low point warning', () => {
  it('returns Yes, Tight, or Not yet (including forecast dip before payday) without mutating data', () => {
    const yes = evaluateAffordability({
      priceCents: 10_000,
      safeToSpendCents: 20_000,
      minBeforePaydayCents: 20_000,
      minBeforePaydayDate: '2026-12-15',
      comfortCents: 5_000,
      nextPaydayDate: '2026-12-20'
    });
    expect(yes.verdict).toBe('yes');
    expect(yes.remainingSafeCents).toBe(10_000);

    // Exactly at comfort cushion -> Yes; 1 cent below -> Tight
    const exactComfort = evaluateAffordability({
      priceCents: 15_000,
      safeToSpendCents: 20_000,
      minBeforePaydayCents: 20_000,
      minBeforePaydayDate: '2026-12-15',
      comfortCents: 5_000,
      nextPaydayDate: '2026-12-20'
    });
    expect(exactComfort.verdict).toBe('yes');

    const tight = evaluateAffordability({
      priceCents: 15_001,
      safeToSpendCents: 20_000,
      minBeforePaydayCents: 20_000,
      minBeforePaydayDate: '2026-12-15',
      comfortCents: 5_000,
      nextPaydayDate: '2026-12-20'
    });
    expect(tight.verdict).toBe('tight');

    // Safe to spend drops below zero -> Not yet
    const notYetSafe = evaluateAffordability({
      priceCents: 20_001,
      safeToSpendCents: 20_000,
      minBeforePaydayCents: 25_000,
      minBeforePaydayDate: '2026-12-15',
      comfortCents: 5_000,
      nextPaydayDate: '2026-12-20'
    });
    expect(notYetSafe.verdict).toBe('not_yet');

    // Forecast dips below zero before payday even if safeToSpend is positive -> Not yet
    const notYetForecast = evaluateAffordability({
      priceCents: 12_000,
      safeToSpendCents: 15_000,
      minBeforePaydayCents: 10_000,
      minBeforePaydayDate: '2026-12-14',
      comfortCents: 5_000,
      nextPaydayDate: '2026-12-20'
    });
    expect(notYetForecast.verdict).toBe('not_yet');
    expect(notYetForecast.dipsInForecastBeforePayday).toBe(true);
  });

  it('finds exact lowest forecast point, triggers under comfort cushion, and stays dismissed until it changes', () => {
    const rent: RecurringRuleSpec = {
      id: 'bill-rent',
      name: 'Rent',
      kind: 'bill',
      isMainPayday: false,
      amountCents: 96_500,
      frequency: 'monthly',
      anchorDate: '2026-12-18',
      trackFromDate: '2026-12-08',
      endDate: null,
      status: 'active',
      trialEndsOn: null,
      cancelByDate: null,
      remindDaysBefore: null,
      autoPost: false,
      accountId: 'acc-bank',
      categoryId: null
    };
    const rules = [mainPaydayRule, rent];
    const payday = resolvePaydayWindow(rules, '2026-12-08', []);

    const lp = computeLowPointAnalysis({
      today: '2026-12-08',
      startingAvailableCents: 100_000,
      horizonDays: 60,
      payday,
      rules,
      overrides: [],
      paidMap: new Map(),
      goals: [],
      comfortCents: 5_000,
      dismissedKey: null
    });

    expect(lp.lowestDate).toBe('2026-12-18');
    expect(lp.lowestBalanceCents).toBe(3_500);
    expect(lp.isBelowComfort).toBe(true);
    expect(lp.isDismissed).toBe(false);
    expect(lp.contributingBills).toContain('Rent');

    // Dismissed with matching key -> hidden
    const dismissed = computeLowPointAnalysis({
      today: '2026-12-08',
      startingAvailableCents: 100_000,
      horizonDays: 60,
      payday,
      rules,
      overrides: [],
      paidMap: new Map(),
      goals: [],
      comfortCents: 5_000,
      dismissedKey: lp.dismissKey
    });
    expect(dismissed.isDismissed).toBe(true);

    // Balance changes -> dismissal no longer applies
    const changed = computeLowPointAnalysis({
      today: '2026-12-08',
      startingAvailableCents: 99_000,
      horizonDays: 60,
      payday,
      rules,
      overrides: [],
      paidMap: new Map(),
      goals: [],
      comfortCents: 5_000,
      dismissedKey: lp.dismissKey
    });
    expect(changed.isDismissed).toBe(false);
  });
});

describe('Batch 2 — Subscription spotting, Category limits & Command bar affordability', () => {
  it('spots 3 about-monthly similar-amount expenses not already tracked or dismissed', () => {
    const txs = [
      // Untracked monthly subscription: Video €12.99 x 3
      { description: 'Video', signedAmountCents: -1299, date: '2026-10-03', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'video ', signedAmountCents: -1299, date: '2026-11-03', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Video', signedAmountCents: -1349, date: '2026-12-03', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      // Already tracked -> must NOT be suggested
      { description: 'Gym', signedAmountCents: -2900, date: '2026-10-15', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Gym', signedAmountCents: -2900, date: '2026-11-15', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Gym', signedAmountCents: -2900, date: '2026-12-15', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      // Dismissed -> must NOT be suggested
      { description: 'Bakery', signedAmountCents: -600, date: '2026-10-05', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Bakery', signedAmountCents: -600, date: '2026-11-05', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Bakery', signedAmountCents: -600, date: '2026-12-05', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      // Only 2 occurrences -> must NOT be suggested
      { description: 'Cloud', signedAmountCents: -299, date: '2026-11-10', accountId: 'a1', categoryId: 'c1', recurringRuleId: null },
      { description: 'Cloud', signedAmountCents: -299, date: '2026-12-10', accountId: 'a1', categoryId: 'c1', recurringRuleId: null }
    ];

    const spotted = spotSubscriptions({
      transactions: txs,
      existingRules: [{ name: 'Gym', status: 'active' }],
      dismissedNormalizedNames: new Set(['bakery'])
    });

    expect(spotted).toHaveLength(1);
    expect(spotted[0]).toMatchObject({
      normalizedName: 'video',
      displayName: 'Video',
      suggestedAmountCents: 1349,
      occurrencesCount: 3
    });
  });

  it('keeps category limits quiet until 80% and flags over-limit amounts in integer cents', () => {
    const res = evaluateCategoryLimits([
      { categoryId: 'c1', categoryName: 'Transport', spentCents: 7_999, monthlyLimitCents: 10_000 },
      { categoryId: 'c2', categoryName: 'Food', spentCents: 24_000, monthlyLimitCents: 30_000 },
      { categoryId: 'c3', categoryName: 'Fun', spentCents: 13_000, monthlyLimitCents: 12_000 }
    ]);

    const byName = new Map(res.map((r) => [r.categoryName, r]));
    expect(byName.get('Transport')?.status).toBe('quiet');
    expect(byName.get('Food')?.status).toBe('approaching');
    expect(byName.get('Food')?.percent).toBe(80);
    expect(byName.get('Fun')?.status).toBe('over');
    expect(byName.get('Fun')?.overByCents).toBe(1_000);
  });

  it('offers Can I afford it? in Command bar for explicit queries and quick-entry amounts', () => {
    const explicit = buildCommandSuggestions({
      rawQuery: 'can i afford 300',
      today: '2026-12-08',
      currencyCode: 'EUR',
      locale: 'en-IE',
      blurAmounts: false,
      defaultAccount: { id: 'a1', name: 'Bank' },
      categories: [{ id: 'c1', name: 'Food', kind: 'expense' }],
      autoCategoryId: null,
      unpaidBills: [],
      favorites: []
    });
    expect(explicit.items[explicit.defaultSelectedIndex]?.kind).toBe('afford');
    expect(explicit.items.some((i) => i.kind === 'add_tx')).toBe(false);

    const quick = buildCommandSuggestions({
      rawQuery: '12 lunch',
      today: '2026-12-08',
      currencyCode: 'EUR',
      locale: 'en-IE',
      blurAmounts: false,
      defaultAccount: { id: 'a1', name: 'Bank' },
      categories: [{ id: 'c1', name: 'Food', kind: 'expense' }],
      autoCategoryId: null,
      unpaidBills: [],
      favorites: []
    });
    expect(quick.items.some((i) => i.kind === 'afford' && i.priceCents === 1200)).toBe(true);
  });
});
