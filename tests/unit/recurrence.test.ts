import { describe, expect, it } from 'vitest';
import {
  findMatchingUnpaidBill,
  generateRuleOccurrences,
  normalizeToMonthlyAndYearlyCents,
  resolvePaydayWindow,
  type RecurringRuleSpec
} from '#lib/domain/recurrence';

const baseRule: RecurringRuleSpec = {
  id: 'r-rent',
  name: 'Rent',
  kind: 'bill',
  isMainPayday: false,
  amountCents: 65000,
  frequency: 'monthly',
  anchorDate: '2024-01-31',
  trackFromDate: '2024-01-01',
  endDate: null,
  status: 'active',
  trialEndsOn: null,
  cancelByDate: null,
  remindDaysBefore: 2,
  autoPost: false,
  accountId: 'acc-bank',
  categoryId: 'cat-bills'
};

describe('recurrence engine, payday rules, and double-counting prevention', () => {
  it('handles 31st-of-month clamping across leap and non-leap years', () => {
    const occs = generateRuleOccurrences(baseRule, '2024-01-01', '2024-05-31', '2024-01-01');
    expect(occs.map((o) => o.effectiveDueDate)).toEqual([
      '2024-01-31',
      '2024-02-29',
      '2024-03-31',
      '2024-04-30',
      '2024-05-31'
    ]);

    const nonLeap = generateRuleOccurrences(baseRule, '2025-01-01', '2025-03-31', '2025-01-01');
    expect(nonLeap.map((o) => o.effectiveDueDate)).toEqual([
      '2025-01-31',
      '2025-02-28',
      '2025-03-31'
    ]);
  });

  it('respects skips, single-occurrence reschedules, endDate, and paid linking', () => {
    const paidMap = new Map([['r-rent:2026-01-31', 'tx-1']]);
    const occs = generateRuleOccurrences(
      { ...baseRule, anchorDate: '2026-01-31', endDate: '2026-04-30' },
      '2026-01-01',
      '2026-05-31',
      '2026-03-10',
      [
        {
          recurringRuleId: 'r-rent',
          originalDueDate: '2026-02-28',
          action: 'skip',
          rescheduledDate: null
        },
        {
          recurringRuleId: 'r-rent',
          originalDueDate: '2026-03-31',
          action: 'reschedule',
          rescheduledDate: '2026-03-27'
        }
      ],
      paidMap
    );

    expect(occs.map((o) => [o.originalDueDate, o.effectiveDueDate, o.isPaid])).toEqual([
      ['2026-01-31', '2026-01-31', true],
      ['2026-03-31', '2026-03-27', false],
      ['2026-04-30', '2026-04-30', false]
    ]);
  });

  it('resolves payday window from monthly/biweekly/weekly main pay rule and honors early payday override', () => {
    const monthlyPay: RecurringRuleSpec = {
      ...baseRule,
      id: 'r-pay',
      name: 'Paycheck',
      kind: 'income',
      isMainPayday: true,
      amountCents: 145000,
      frequency: 'monthly',
      anchorDate: '2026-01-20'
    };

    const normal = resolvePaydayWindow([monthlyPay], '2026-12-08');
    expect(normal.hasMainPaydayRule).toBe(true);
    expect(normal.lastPaydayDate).toBe('2026-11-20');
    expect(normal.nextPaydayDate).toBe('2026-12-20');
    expect(normal.daysUntilPayday).toBe(12);

    // Move single December payday early from Dec 20 -> Dec 18
    const movedEarly = resolvePaydayWindow([monthlyPay], '2026-12-08', [
      {
        recurringRuleId: 'r-pay',
        originalDueDate: '2026-12-20',
        action: 'reschedule',
        rescheduledDate: '2026-12-18'
      }
    ]);
    expect(movedEarly.nextPaydayDate).toBe('2026-12-18');
    expect(movedEarly.daysUntilPayday).toBe(10);

    // Biweekly pay rule
    const biweeklyPay: RecurringRuleSpec = {
      ...monthlyPay,
      frequency: 'biweekly',
      anchorDate: '2026-12-04'
    };
    const bw = resolvePaydayWindow([biweeklyPay], '2026-12-08');
    expect(bw.lastPaydayDate).toBe('2026-12-04');
    expect(bw.nextPaydayDate).toBe('2026-12-18');
    expect(bw.daysUntilPayday).toBe(10);
  });

  it('normalizes recurring costs to monthly and yearly integer cents', () => {
    expect(normalizeToMonthlyAndYearlyCents(1099, 'monthly')).toEqual({
      monthlyCents: 1099,
      yearlyCents: 13188
    });
    expect(normalizeToMonthlyAndYearlyCents(12000, 'yearly')).toEqual({
      monthlyCents: 1000,
      yearlyCents: 12000
    });
  });

  it('detects manual expenses matching an unpaid bill so user can link instead of double-counting', () => {
    const unpaid = generateRuleOccurrences(
      {
        ...baseRule,
        id: 'r-gym',
        name: 'Gym',
        kind: 'subscription',
        amountCents: 2900,
        anchorDate: '2026-12-15'
      },
      '2026-12-01',
      '2026-12-31',
      '2026-12-08'
    );

    const match = findMatchingUnpaidBill(
      { description: 'Gym membership', amountCents: 2900, date: '2026-12-14' },
      unpaid
    );
    expect(match?.ruleId).toBe('r-gym');
    expect(match?.confidence).toBe('high');

    const noMatch = findMatchingUnpaidBill(
      { description: 'Lunch', amountCents: 1250, date: '2026-12-08' },
      unpaid
    );
    expect(noMatch).toBeNull();
  });
});
