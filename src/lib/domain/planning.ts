import { addDays, addMonthsAnchored, parseIsoDate } from './dates';
import type { ForecastGoalInput } from './forecast';
import {
  generateRuleOccurrences,
  type OccurrenceOverride,
  type PaydayWindow,
  type RecurringRuleSpec
} from './recurrence';

export interface LowPointResult {
  lowestBalanceCents: number;
  lowestDate: string;
  comfortCents: number;
  isBelowComfort: boolean;
  dismissKey: string;
  isDismissed: boolean;
  /** Bills landing on or in the days leading up to lowestDate */
  contributingBills: string[];
  /** Minimum projected balance strictly before nextPaydayDate (for "Can I afford it?") */
  minBeforePaydayCents: number;
  minBeforePaydayDate: string;
}

export interface AffordabilityResult {
  verdict: 'yes' | 'tight' | 'not_yet';
  priceCents: number;
  safeToSpendCents: number;
  remainingSafeCents: number;
  lowestBeforePaydayAfterCents: number;
  lowestBeforePaydayDate: string;
  comfortCents: number;
  nextPaydayDate: string;
  /** True when the forecast dips below zero before payday even if safeToSpendCents alone wouldn't */
  dipsInForecastBeforePayday: boolean;
}

/**
 * Walks exact event-by-event projected balance from `today` through `today + horizonDays`
 * (default 90 days) to find:
 *  1) the true lowest balance and its exact date (for Low point warning)
 *  2) the minimum balance strictly before nextPaydayDate (for "Can I afford it?")
 */
export function computeLowPointAnalysis(input: {
  today: string;
  startingAvailableCents: number;
  horizonDays?: number;
  payday: PaydayWindow;
  rules: readonly RecurringRuleSpec[];
  overrides: readonly OccurrenceOverride[];
  paidMap: ReadonlyMap<string, string>;
  goals: readonly ForecastGoalInput[];
  comfortCents: number;
  dismissedKey: string | null;
}): LowPointResult {
  const horizonDays = Math.max(1, input.horizonDays ?? 90);
  const endDate = addDays(input.today, horizonDays);

  // Group events by date (keep bill names so we can explain why the low point happens)
  const deltasByDate = new Map<string, number>();
  const billsByDate = new Map<string, string[]>();

  for (const rule of input.rules) {
    // Only overdue unpaid bills/subscriptions collapse onto today; past income before today is already in current balance.
    const ruleFrom =
      rule.kind !== 'income' && rule.trackFromDate < input.today
        ? rule.trackFromDate
        : input.today;
    if (rule.trackFromDate > endDate) continue;
    const occs = generateRuleOccurrences(
      rule,
      ruleFrom,
      endDate,
      input.today,
      input.overrides,
      input.paidMap
    );
    for (const occ of occs) {
      if (occ.isPaid) continue;
      const effectiveDate = occ.effectiveDueDate < input.today ? input.today : occ.effectiveDueDate;
      const delta = occ.kind === 'income' ? occ.amountCents : -occ.amountCents;
      deltasByDate.set(effectiveDate, (deltasByDate.get(effectiveDate) ?? 0) + delta);
      if (occ.kind !== 'income') {
        const list = billsByDate.get(effectiveDate) ?? [];
        if (!list.includes(occ.ruleName)) list.push(occ.ruleName);
        billsByDate.set(effectiveDate, list);
      }
    }
  }

  // Planned monthly goal contributions on the 1st of upcoming months
  const simGoals = input.goals.map((g) => ({
    remaining: Math.max(0, g.targetCents - g.savedCents),
    monthly: Math.max(0, g.monthlyContributionCents)
  }));
  const monthsToCheck = Math.ceil(horizonDays / 28) + 1;
  for (let m = 1; m <= monthsToCheck; m++) {
    const targetMonthDate = addMonthsAnchored(input.today, m);
    const { year, month } = parseIsoDate(targetMonthDate);
    const contribDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    if (contribDate <= input.today || contribDate > endDate) continue;
    let totalContrib = 0;
    for (const sg of simGoals) {
      if (sg.remaining <= 0 || sg.monthly <= 0) continue;
      const take = Math.min(sg.monthly, sg.remaining);
      sg.remaining -= take;
      totalContrib += take;
    }
    if (totalContrib > 0) {
      deltasByDate.set(contribDate, (deltasByDate.get(contribDate) ?? 0) - totalContrib);
    }
  }

  const sortedDates = Array.from(deltasByDate.keys()).sort((a, b) => a.localeCompare(b));

  let running = input.startingAvailableCents;
  // Apply any events due today (including overdue collapsed onto today)
  if (deltasByDate.has(input.today)) {
    running += deltasByDate.get(input.today)!;
  }

  let lowestBalanceCents = running;
  let lowestDate = input.today;
  let minBeforePaydayCents = running;
  let minBeforePaydayDate = input.today;

  for (const d of sortedDates) {
    if (d <= input.today) continue;
    running += deltasByDate.get(d)!;
    if (running < lowestBalanceCents) {
      lowestBalanceCents = running;
      lowestDate = d;
    }
    if (d < input.payday.nextPaydayDate && running < minBeforePaydayCents) {
      minBeforePaydayCents = running;
      minBeforePaydayDate = d;
    }
  }

  // Gather up to 3 bill names landing within 7 days up to lowestDate
  const windowStart = addDays(lowestDate, -7);
  const contributingBills: string[] = [];
  for (const [d, names] of billsByDate.entries()) {
    if (d >= windowStart && d <= lowestDate) {
      for (const n of names) {
        if (!contributingBills.includes(n)) contributingBills.push(n);
      }
    }
  }

  const comfortCents = Math.max(0, Math.round(input.comfortCents));
  const isBelowComfort = lowestBalanceCents < comfortCents;
  const dismissKey = `${lowestDate}:${lowestBalanceCents}`;
  const isDismissed = Boolean(input.dismissedKey && input.dismissedKey === dismissKey);

  return {
    lowestBalanceCents,
    lowestDate,
    comfortCents,
    isBelowComfort,
    dismissKey,
    isDismissed,
    contributingBills: contributingBills.slice(0, 3),
    minBeforePaydayCents,
    minBeforePaydayDate
  };
}

/**
 * Evaluates "Can I afford it?" — read-only, changes no data.
 * - Not yet: safe to spend OR the forecast before next payday would drop below zero (< 0).
 * - Tight: what's left is under the comfort cushion (< comfortCents).
 * - Yes: otherwise (>= comfortCents).
 */
export function evaluateAffordability(input: {
  priceCents: number;
  safeToSpendCents: number;
  minBeforePaydayCents: number;
  minBeforePaydayDate: string;
  comfortCents: number;
  nextPaydayDate: string;
}): AffordabilityResult {
  if (!Number.isInteger(input.priceCents) || input.priceCents <= 0) {
    throw new RangeError('priceCents must be a positive integer');
  }
  const comfortCents = Math.max(0, Math.round(input.comfortCents));
  const remainingSafeCents = input.safeToSpendCents - input.priceCents;
  const lowestBeforePaydayAfterCents = input.minBeforePaydayCents - input.priceCents;
  const effectiveLeftCents = Math.min(remainingSafeCents, lowestBeforePaydayAfterCents);
  const dipsInForecastBeforePayday =
    remainingSafeCents >= 0 && lowestBeforePaydayAfterCents < 0;

  let verdict: 'yes' | 'tight' | 'not_yet';
  if (remainingSafeCents < 0 || lowestBeforePaydayAfterCents < 0) {
    verdict = 'not_yet';
  } else if (effectiveLeftCents < comfortCents) {
    verdict = 'tight';
  } else {
    verdict = 'yes';
  }

  return {
    verdict,
    priceCents: input.priceCents,
    safeToSpendCents: input.safeToSpendCents,
    remainingSafeCents,
    lowestBeforePaydayAfterCents,
    lowestBeforePaydayDate: input.minBeforePaydayDate,
    comfortCents,
    nextPaydayDate: input.nextPaydayDate,
    dipsInForecastBeforePayday
  };
}
