import { describe, expect, it } from 'vitest';
import { computeBalanceCheck } from '#lib/domain/balance-check';

describe('balance check money math', () => {
  it('computes negative difference when bank balance is lower than Peel (missing expense)', () => {
    const res = computeBalanceCheck(129_660, 128_410);
    expect(res.diffCents).toBe(-1_250);
    expect(res.status).toBe('short');
    expect(res.suggestedEntryType).toBe('expense');
    expect(res.suggestedAmountCents).toBe(1_250);
  });

  it('computes positive difference when bank balance is higher than Peel (missing income)', () => {
    const res = computeBalanceCheck(100_000, 105_500);
    expect(res.diffCents).toBe(5_500);
    expect(res.status).toBe('over');
    expect(res.suggestedEntryType).toBe('income');
    expect(res.suggestedAmountCents).toBe(5_500);
  });

  it('handles exact match and negative account balances (cards)', () => {
    const exact = computeBalanceCheck(-4_500, -4_500);
    expect(exact.diffCents).toBe(0);
    expect(exact.status).toBe('matched');
    expect(exact.suggestedEntryType).toBeNull();
    expect(exact.suggestedAmountCents).toBe(0);

    // Card balance is -50.00 in Peel, bank says -62.50 -> diff = -12.50 (missing expense)
    const cardDiff = computeBalanceCheck(-5_000, -6_250);
    expect(cardDiff.diffCents).toBe(-1_250);
    expect(cardDiff.suggestedEntryType).toBe('expense');
  });

  it('rejects non-integer cents', () => {
    expect(() => computeBalanceCheck(100.5, 100)).toThrow(RangeError);
  });
});
