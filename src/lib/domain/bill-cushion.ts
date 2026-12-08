import { addDays, addMonthsAnchored, addYearsAnchored } from './dates';
import {
  generateRuleOccurrences,
  type OccurrenceOverride,
  type PaydayWindow,
  type RecurringRuleSpec
} from './recurrence';

export interface BillCushionItem {
  ruleId: string;
  ruleName: string;
  frequency: 'quarterly' | 'yearly';
  billAmountCents: number;
  nextDueDate: string;
  totalCycles: number;
  elapsedCycles: number;
  sharePerCycleCents: number;
  reservedNowCents: number;
  isDueThisCycle: boolean;
}

/**
 * Splits `amountCents` across `totalCycles` integer-cent shares whose sum is
 * guaranteed to equal `amountCents` exactly (remainder cents distributed +1 to
 * the earliest cycles).
 */
export function allocateCushionShares(amountCents: number, totalCycles: number): number[] {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new RangeError('amountCents must be a non-negative integer');
  }
  const n = Math.max(1, Math.floor(totalCycles));
  const base = Math.floor(amountCents / n);
  const remainder = amountCents % n;
  const shares: number[] = [];
  for (let i = 0; i < n; i++) {
    shares.push(base + (i < remainder ? 1 : 0));
  }
  return shares;
}

function advancePayday(date: string, freq: 'weekly' | 'biweekly' | 'monthly'): string {
  if (freq === 'weekly') return addDays(date, 7);
  if (freq === 'biweekly') return addDays(date, 14);
  return addMonthsAnchored(date, 1);
}

function retreatPayday(date: string, freq: 'weekly' | 'biweekly' | 'monthly'): string {
  if (freq === 'weekly') return addDays(date, -7);
  if (freq === 'biweekly') return addDays(date, -14);
  return addMonthsAnchored(date, -1);
}

function resolvePaydayFreq(rules: readonly RecurringRuleSpec[]): 'weekly' | 'biweekly' | 'monthly' {
  const main = rules.find(
    (r) => r.kind === 'income' && r.isMainPayday && (r.status === 'active' || r.status === 'trial')
  );
  if (main && (main.frequency === 'weekly' || main.frequency === 'biweekly')) {
    return main.frequency;
  }
  return 'monthly';
}

function previousOccurrenceBefore(rule: RecurringRuleSpec, nextDueDate: string): string {
  return rule.frequency === 'quarterly'
    ? addMonthsAnchored(nextDueDate, -3)
    : addYearsAnchored(nextDueDate, -1);
}

/**
 * Counts how many pay cycles fall in `[startDate, dueDate)` and which cycle index
 * `today` is in (`1..totalCycles`).
 */
function countCyclesForBill(
  savingStart: string,
  dueDate: string,
  payday: PaydayWindow,
  paydayFreq: 'weekly' | 'biweekly' | 'monthly'
): { totalCycles: number; elapsedCycles: number } {
  // Count future cycles from payday.nextPaydayDate up to dueDate (each cycle starting <= dueDate)
  let remainingFutureCycles = 0;
  let cursor = payday.nextPaydayDate;
  let guard = 0;
  while (cursor <= dueDate && guard < 120) {
    remainingFutureCycles += 1;
    cursor = advancePayday(cursor, paydayFreq);
    guard += 1;
  }
  // If dueDate >= payday.nextPaydayDate, at least 1 future cycle contains the due date
  remainingFutureCycles = Math.max(1, remainingFutureCycles);

  // Count cycles elapsed BEFORE the current cycle (starting at savingStart)
  let priorCycles = 0;
  let backCursor = payday.lastPaydayDate;
  guard = 0;
  while (backCursor > savingStart && guard < 120) {
    priorCycles += 1;
    backCursor = retreatPayday(backCursor, paydayFreq);
    guard += 1;
  }

  // Current cycle counts as 1 elapsed cycle of saving; remainingFutureCycles includes the due cycle
  const elapsedCycles = priorCycles + 1;
  const totalCycles = elapsedCycles + remainingFutureCycles;
  return { totalCycles, elapsedCycles };
}

/**
 * Computes the virtual reserve for a single quarterly or yearly recurring bill.
 *
 * CRITICAL: When the bill is already due in the current pay cycle (or overdue),
 * `computeSafeToSpend` deducts the full bill under `unpaidBills`, so the cushion
 * reserve returns `reservedNowCents = 0` and `isDueThisCycle = true` — never double-deducted.
 */
export function computeRuleBillCushion(input: {
  rule: RecurringRuleSpec;
  today: string;
  payday: PaydayWindow;
  allRules: readonly RecurringRuleSpec[];
  overrides: readonly OccurrenceOverride[];
  paidMap: ReadonlyMap<string, string>;
  /** Override cushionStartedOn when previewing enabling the cushion before saving */
  previewStartedOn?: string | null;
}): BillCushionItem | null {
  const { rule, today, payday } = input;
  if (rule.kind === 'income') return null;
  if (rule.status !== 'active' && rule.status !== 'trial') return null;
  if (rule.frequency !== 'quarterly' && rule.frequency !== 'yearly') return null;

  const horizonEnd = addYearsAnchored(today, 2);
  const fromDate = rule.trackFromDate < today ? rule.trackFromDate : today;
  const occs = generateRuleOccurrences(
    rule,
    fromDate,
    horizonEnd,
    today,
    input.overrides,
    input.paidMap
  );
  const nextUnpaid = occs.find((o) => !o.isPaid);
  if (!nextUnpaid) return null;

  const isDueThisCycle = nextUnpaid.effectiveDueDate < payday.nextPaydayDate;
  if (isDueThisCycle) {
    return {
      ruleId: rule.id,
      ruleName: rule.name,
      frequency: rule.frequency,
      billAmountCents: nextUnpaid.amountCents,
      nextDueDate: nextUnpaid.effectiveDueDate,
      totalCycles: 1,
      elapsedCycles: 1,
      sharePerCycleCents: 0,
      reservedNowCents: 0,
      isDueThisCycle: true
    };
  }

  const prevDue = previousOccurrenceBefore(rule, nextUnpaid.originalDueDate);
  const startedOn = input.previewStartedOn !== undefined ? input.previewStartedOn : rule.cushionStartedOn;
  let savingStart = prevDue;
  if (startedOn && startedOn > savingStart) {
    savingStart = startedOn;
  }
  if (savingStart > today) {
    savingStart = today;
  }

  const paydayFreq = resolvePaydayFreq(input.allRules);
  const { totalCycles, elapsedCycles } = countCyclesForBill(
    savingStart,
    nextUnpaid.effectiveDueDate,
    payday,
    paydayFreq
  );

  const shares = allocateCushionShares(nextUnpaid.amountCents, totalCycles);
  const clampedElapsed = Math.min(elapsedCycles, Math.max(0, totalCycles - 1));
  let reservedNowCents = 0;
  for (let i = 0; i < clampedElapsed; i++) {
    reservedNowCents += shares[i]!;
  }
  const sharePerCycleCents = shares[Math.max(0, clampedElapsed - 1)] ?? 0;

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    frequency: rule.frequency,
    billAmountCents: nextUnpaid.amountCents,
    nextDueDate: nextUnpaid.effectiveDueDate,
    totalCycles,
    elapsedCycles: clampedElapsed,
    sharePerCycleCents,
    reservedNowCents,
    isDueThisCycle: false
  };
}

export function computeActiveBillCushions(input: {
  today: string;
  payday: PaydayWindow;
  rules: readonly RecurringRuleSpec[];
  overrides: readonly OccurrenceOverride[];
  paidMap: ReadonlyMap<string, string>;
}): BillCushionItem[] {
  const result: BillCushionItem[] = [];
  for (const rule of input.rules) {
    if (!rule.cushionEnabled) continue;
    const item = computeRuleBillCushion({
      rule,
      today: input.today,
      payday: input.payday,
      allRules: input.rules,
      overrides: input.overrides,
      paidMap: input.paidMap
    });
    if (item && item.reservedNowCents > 0) {
      result.push(item);
    }
  }
  return result.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
}
