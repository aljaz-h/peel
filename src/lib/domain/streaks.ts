import { addDays, parseIsoDate } from './dates';

export interface StreakTransactionInput {
  date: string; // YYYY-MM-DD
  type: 'expense' | 'income' | 'transfer' | 'adjustment';
  recurringRuleId: string | null;
  categoryName: string | null;
}

export interface NoSpendStreakResult {
  currentStreakDays: number;
  bestStreakDays: number;
  noSpendDaysThisMonth: number;
  daysElapsedThisMonth: number;
}

/**
 * Returns true if a transaction breaks a no-spend streak.
 * Bills (recurring rules or the "Bills" category), transfers, income, and balance adjustments
 * NEVER break a no-spend streak.
 */
export function breaksNoSpendStreak(tx: StreakTransactionInput): boolean {
  if (tx.type !== 'expense') return false;
  if (tx.recurringRuleId !== null) return false;
  if (tx.categoryName && tx.categoryName.trim().toLowerCase() === 'bills') return false;
  return true;
}

/**
 * Computes current no-spend streak, best streak within the lookback window, and
 * no-spend days in the current calendar month.
 *
 * Uses a calm, non-guilt rule: only days with at least one discretionary expense
 * reset the streak. If the user has no transactions at all yet, starts from `today`
 * (or earliest recorded transaction date within the window) so brand-new accounts
 * don't claim a fake 365-day streak.
 */
export function computeNoSpendStreak(input: {
  today: string;
  earliestActivityDate: string | null;
  transactions: readonly StreakTransactionInput[];
  maxLookbackDays?: number;
}): NoSpendStreakResult {
  const maxLookback = input.maxLookbackDays ?? 365;
  const { year, month, day } = parseIsoDate(input.today);
  const currentMonthPrefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const daysElapsedThisMonth = day;

  const spendDates = new Set<string>();
  for (const tx of input.transactions) {
    if (tx.date <= input.today && breaksNoSpendStreak(tx)) {
      spendDates.add(tx.date);
    }
  }

  // Count no-spend days in current month up to `today`
  let noSpendDaysThisMonth = 0;
  for (let d = 1; d <= daysElapsedThisMonth; d++) {
    const iso = `${currentMonthPrefix}-${String(d).padStart(2, '0')}`;
    if (!spendDates.has(iso)) noSpendDaysThisMonth += 1;
  }

  if (!input.earliestActivityDate || input.earliestActivityDate > input.today) {
    return {
      currentStreakDays: 0,
      bestStreakDays: 0,
      noSpendDaysThisMonth,
      daysElapsedThisMonth
    };
  }

  const minWindowDate = addDays(input.today, -(maxLookback - 1));
  const startDate =
    input.earliestActivityDate > minWindowDate ? input.earliestActivityDate : minWindowDate;

  let best = 0;
  let running = 0;
  let cursor = startDate;
  while (cursor <= input.today) {
    if (spendDates.has(cursor)) {
      running = 0;
    } else {
      running += 1;
      if (running > best) best = running;
    }
    cursor = addDays(cursor, 1);
  }

  return {
    currentStreakDays: running,
    bestStreakDays: best,
    noSpendDaysThisMonth,
    daysElapsedThisMonth
  };
}
