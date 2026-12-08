import { describe, expect, it } from 'vitest';
import { simulateWhatIf } from '#lib/domain/what-if';

describe('what-if scenario simulator (non-destructive)', () => {
  it('detects negative safe-to-spend and suggests shortest affordable installment plan', () => {
    const res = simulateWhatIf({
      mode: 'buy',
      currentSafeToSpendCents: 41_250, // €412.50
      name: 'New phone',
      priceCents: 60_000, // €600
      spreadMonths: 1
    });

    expect(res.afterSafeToSpendCents).toBe(-18_750); // -€187.50
    expect(res.isShort).toBe(true);
    expect(res.suggestion).toEqual({
      months: 3,
      monthlyPaymentCents: 20_000, // €200/mo
      resultingSafeToSpendCents: 21_250 // €212.50 left
    });
  });

  it('reduces out-of-pocket cost when funded from a goal', () => {
    const res = simulateWhatIf({
      mode: 'buy',
      currentSafeToSpendCents: 41_250,
      name: 'New phone',
      priceCents: 60_000,
      spreadMonths: 1,
      goalWithdrawalCents: 30_000
    });

    expect(res.afterSafeToSpendCents).toBe(11_250);
    expect(res.isShort).toBe(false);
    expect(res.suggestion).toBeNull();
  });

  it('simulates cancelling a subscription and earning more', () => {
    const cancel = simulateWhatIf({
      mode: 'cancel_sub',
      currentSafeToSpendCents: 41_250,
      ruleName: 'Gym',
      monthlyCents: 2_900,
      yearlyCents: 34_800,
      unpaidBeforePaydayCents: 2_900
    });
    expect(cancel.afterSafeToSpendCents).toBe(44_150);
    expect(cancel.yearlyImpactCents).toBe(34_800);

    const earn = simulateWhatIf({
      mode: 'earn_more',
      currentSafeToSpendCents: 41_250,
      name: 'Freelance',
      amountCents: 25_000,
      recurringMonthly: true
    });
    expect(earn.afterSafeToSpendCents).toBe(66_250);
    expect(earn.yearlyImpactCents).toBe(300_000);
  });
});
