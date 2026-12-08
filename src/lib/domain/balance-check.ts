import { assertIntegerCents } from './money';

export interface BalanceCheckResult {
  peelBalanceCents: number;
  realBalanceCents: number;
  diffCents: number; // real - peel (negative => Peel is higher than bank => missing expense)
  status: 'matched' | 'short' | 'over';
  suggestedEntryType: 'expense' | 'income' | null;
  suggestedAmountCents: number;
}

/**
 * Compares Peel's computed balance against the user's real bank balance.
 * - diffCents < 0: real balance is lower than Peel thinks -> likely missing expense (or negative adjustment)
 * - diffCents > 0: real balance is higher than Peel thinks -> likely missing income (or positive adjustment)
 * - diffCents === 0: balances match
 */
export function computeBalanceCheck(
  peelBalanceCents: number,
  realBalanceCents: number
): BalanceCheckResult {
  assertIntegerCents(peelBalanceCents, 'peelBalanceCents');
  assertIntegerCents(realBalanceCents, 'realBalanceCents');

  const diffCents = realBalanceCents - peelBalanceCents;
  if (diffCents === 0) {
    return {
      peelBalanceCents,
      realBalanceCents,
      diffCents: 0,
      status: 'matched',
      suggestedEntryType: null,
      suggestedAmountCents: 0
    };
  }

  return {
    peelBalanceCents,
    realBalanceCents,
    diffCents,
    status: diffCents < 0 ? 'short' : 'over',
    suggestedEntryType: diffCents < 0 ? 'expense' : 'income',
    suggestedAmountCents: Math.abs(diffCents)
  };
}
