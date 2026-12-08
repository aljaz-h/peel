import { describe, expect, it } from 'vitest';
import { buildForecastSeries } from '#lib/domain/forecast';
import type { RecurringRuleSpec } from '#lib/domain/recurrence';

const pay: RecurringRuleSpec = {
  id: 'pay',
  name: 'Paycheck',
  kind: 'income',
  isMainPayday: true,
  amountCents: 150_000,
  frequency: 'monthly',
  anchorDate: '2026-12-20',
  trackFromDate: '2026-12-08',
  endDate: null,
  status: 'active',
  trialEndsOn: null,
  cancelByDate: null,
  remindDaysBefore: null,
  autoPost: false,
  accountId: 'bank',
  categoryId: null
};

const rent: RecurringRuleSpec = {
  ...pay,
  id: 'rent',
  name: 'Rent',
  kind: 'bill',
  isMainPayday: false,
  amountCents: 70_000,
  anchorDate: '2026-12-25'
};

describe('1–12 month forecast timeline', () => {
  it('projects Now + future balance incorporating income, bills, and goal contributions', () => {
    const series = buildForecastSeries({
      today: '2026-12-08',
      startingAvailableCents: 50_000,
      horizonMonths: 3,
      rules: [pay, rent],
      overrides: [],
      paidMap: new Map(),
      goals: [{ targetCents: 100_000, savedCents: 80_000, monthlyContributionCents: 10_000 }]
    });

    expect(series[0]).toMatchObject({ label: 'Now', balanceCents: 50_000, isForecast: false });
    expect(series.length).toBeGreaterThanOrEqual(4);
    expect(series.slice(1).every((p) => p.isForecast)).toBe(true);

    // Over 3 months (Dec 8 -> Mar 8):
    // 3 paychecks (+4500), 3 rents (-2100), 2 goal contributions capped at remaining €200 (-200)
    // Net change = +2200 -> final balance = 500 + 2200 = 2700 (270_000 cents)
    expect(series[series.length - 1]?.balanceCents).toBe(270_000);
  });

  it('supports 12-month horizon with monthly labels', () => {
    const series = buildForecastSeries({
      today: '2026-12-08',
      startingAvailableCents: 100_000,
      horizonMonths: 12,
      rules: [pay, rent],
      overrides: [],
      paidMap: new Map(),
      goals: []
    });
    expect(series).toHaveLength(13); // Now + 12 months
  });
});
