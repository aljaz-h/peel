import { splitCentsEvenly } from './money';

export interface WhatIfBuyInput {
  mode: 'buy';
  currentSafeToSpendCents: number;
  name: string;
  priceCents: number;
  spreadMonths: 1 | 3 | 6 | 12;
  goalWithdrawalCents?: number; // taken from a goal if toggled on
}

export interface WhatIfCancelSubInput {
  mode: 'cancel_sub';
  currentSafeToSpendCents: number;
  ruleName: string;
  monthlyCents: number;
  yearlyCents: number;
  unpaidBeforePaydayCents: number;
}

export interface WhatIfEarnMoreInput {
  mode: 'earn_more';
  currentSafeToSpendCents: number;
  name: string;
  amountCents: number;
  recurringMonthly: boolean;
}

export type WhatIfInput = WhatIfBuyInput | WhatIfCancelSubInput | WhatIfEarnMoreInput;

export interface WhatIfSuggestion {
  months: 3 | 6 | 12;
  monthlyPaymentCents: number;
  resultingSafeToSpendCents: number;
}

export interface WhatIfResult {
  beforeSafeToSpendCents: number;
  afterSafeToSpendCents: number;
  deltaCents: number;
  subtitle: string;
  statusNote: string;
  isShort: boolean;
  suggestion: WhatIfSuggestion | null;
  yearlyImpactCents: number | null;
}

export function simulateWhatIf(input: WhatIfInput): WhatIfResult {
  if (input.mode === 'buy') {
    const coveredByGoal = Math.min(input.priceCents, Math.max(0, input.goalWithdrawalCents ?? 0));
    const netOutOfPocket = Math.max(0, input.priceCents - coveredByGoal);
    const installmentThisMonth =
      input.spreadMonths === 1
        ? netOutOfPocket
        : (splitCentsEvenly(netOutOfPocket, input.spreadMonths)[0] ?? netOutOfPocket);

    const after = input.currentSafeToSpendCents - installmentThisMonth;
    const isShort = after < 0;

    // Suggest shortest installment plan (3, 6, or 12 months) that keeps Safe to spend >= 0
    let suggestion: WhatIfSuggestion | null = null;
    if (input.spreadMonths === 1 && isShort && netOutOfPocket > 0) {
      for (const m of [3, 6, 12] as const) {
        const monthly = splitCentsEvenly(netOutOfPocket, m)[0]!;
        const afterMonthly = input.currentSafeToSpendCents - monthly;
        if (afterMonthly >= 0) {
          suggestion = {
            months: m,
            monthlyPaymentCents: monthly,
            resultingSafeToSpendCents: afterMonthly
          };
          break;
        }
      }
      if (!suggestion) {
        const monthly12 = splitCentsEvenly(netOutOfPocket, 12)[0]!;
        suggestion = {
          months: 12,
          monthlyPaymentCents: monthly12,
          resultingSafeToSpendCents: input.currentSafeToSpendCents - monthly12
        };
      }
    }

    return {
      beforeSafeToSpendCents: input.currentSafeToSpendCents,
      afterSafeToSpendCents: after,
      deltaCents: -installmentThisMonth,
      subtitle:
        input.spreadMonths === 1
          ? coveredByGoal > 0
            ? 'paid all at once with goal'
            : 'paid all at once'
          : `spread over ${input.spreadMonths} months`,
      statusNote: isShort ? 'short before payday' : 'still safe before payday',
      isShort,
      suggestion,
      yearlyImpactCents: null
    };
  }

  if (input.mode === 'cancel_sub') {
    const after = input.currentSafeToSpendCents + input.unpaidBeforePaydayCents;
    return {
      beforeSafeToSpendCents: input.currentSafeToSpendCents,
      afterSafeToSpendCents: after,
      deltaCents: input.unpaidBeforePaydayCents,
      subtitle: `cancelling ${input.ruleName}`,
      statusNote:
        input.unpaidBeforePaydayCents > 0
          ? 'freed up before payday'
          : 'saves starting next cycle',
      isShort: after < 0,
      suggestion: null,
      yearlyImpactCents: input.yearlyCents
    };
  }

  const after = input.currentSafeToSpendCents + input.amountCents;
  return {
    beforeSafeToSpendCents: input.currentSafeToSpendCents,
    afterSafeToSpendCents: after,
    deltaCents: input.amountCents,
    subtitle: input.recurringMonthly ? 'extra every month' : 'one-off income',
    statusNote: after < 0 ? 'still short before payday' : 'safe before payday',
    isShort: after < 0,
    suggestion: null,
    yearlyImpactCents: input.recurringMonthly ? input.amountCents * 12 : input.amountCents
  };
}
