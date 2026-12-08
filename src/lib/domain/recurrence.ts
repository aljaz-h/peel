import {
  addDays,
  addMonthsAnchored,
  addYearsAnchored,
  diffDays,
  parseIsoDate
} from './dates';

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringKind = 'subscription' | 'bill' | 'income';
export type RecurringStatus = 'active' | 'trial' | 'paused' | 'cancelled';

export interface RecurringRuleSpec {
  id: string;
  name: string;
  kind: RecurringKind;
  isMainPayday: boolean;
  amountCents: number;
  frequency: RecurrenceFrequency;
  anchorDate: string; // YYYY-MM-DD (original start date / billing day anchor)
  trackFromDate: string; // YYYY-MM-DD (only unpaid occurrences >= trackFromDate count)
  endDate: string | null;
  status: RecurringStatus;
  trialEndsOn: string | null;
  cancelByDate: string | null;
  remindDaysBefore: number | null;
  autoPost: boolean;
  cushionEnabled?: boolean;
  cushionStartedOn?: string | null;
  accountId: string;
  categoryId: string | null;
}

export interface OccurrenceOverride {
  recurringRuleId: string;
  originalDueDate: string;
  action: 'skip' | 'reschedule';
  rescheduledDate: string | null;
}

export interface RecurringOccurrence {
  ruleId: string;
  ruleName: string;
  kind: RecurringKind;
  isMainPayday: boolean;
  amountCents: number;
  originalDueDate: string;
  effectiveDueDate: string;
  isRescheduled: boolean;
  isPaid: boolean;
  paidTransactionId: string | null;
  isOverdue: boolean;
  accountId: string;
  categoryId: string | null;
}

/**
 * Computes the nth occurrence date (n = 0 is anchorDate) preserving 31st-of-month
 * clamping and leap-year Feb 29 anchoring.
 */
export function occurrenceAtStep(
  anchorDate: string,
  frequency: RecurrenceFrequency,
  step: number
): string {
  switch (frequency) {
    case 'weekly':
      return addDays(anchorDate, step * 7);
    case 'biweekly':
      return addDays(anchorDate, step * 14);
    case 'monthly':
      return addMonthsAnchored(anchorDate, step);
    case 'quarterly':
      return addMonthsAnchored(anchorDate, step * 3);
    case 'yearly':
      return addYearsAnchored(anchorDate, step);
  }
}

/**
 * Estimates starting step index near `fromDate` so iterating long-running rules stays O(window).
 */
function estimateStartStep(
  anchorDate: string,
  frequency: RecurrenceFrequency,
  fromDate: string
): number {
  if (fromDate <= anchorDate) return 0;
  const days = diffDays(fromDate, anchorDate);
  switch (frequency) {
    case 'weekly':
      return Math.max(0, Math.floor(days / 7) - 2);
    case 'biweekly':
      return Math.max(0, Math.floor(days / 14) - 2);
    case 'monthly': {
      const a = parseIsoDate(anchorDate);
      const f = parseIsoDate(fromDate);
      return Math.max(0, (f.year - a.year) * 12 + (f.month - a.month) - 2);
    }
    case 'quarterly': {
      const a = parseIsoDate(anchorDate);
      const f = parseIsoDate(fromDate);
      return Math.max(0, Math.floor(((f.year - a.year) * 12 + (f.month - a.month)) / 3) - 2);
    }
    case 'yearly': {
      const a = parseIsoDate(anchorDate);
      const f = parseIsoDate(fromDate);
      return Math.max(0, f.year - a.year - 2);
    }
  }
}

/**
 * Generates active occurrences for a single rule whose EFFECTIVE due date falls in [fromDate, toDate].
 * Excludes skipped occurrences; applies rescheduled dates; tags paid occurrences using `paidMap`.
 * Unless `options.ignoreTrackFrom` is true, excludes unpaid occurrences earlier than `rule.trackFromDate`.
 */
export function generateRuleOccurrences(
  rule: RecurringRuleSpec,
  fromDate: string,
  toDate: string,
  today: string,
  overrides: readonly OccurrenceOverride[] = [],
  paidMap: ReadonlyMap<string, string> = new Map(),
  options?: { ignoreTrackFrom?: boolean }
): RecurringOccurrence[] {
  if (rule.status === 'paused' || rule.status === 'cancelled') return [];
  if (toDate < fromDate) return [];

  const overrideByOrig = new Map<string, OccurrenceOverride>();
  for (const ov of overrides) {
    if (ov.recurringRuleId === rule.id) {
      overrideByOrig.set(ov.originalDueDate, ov);
    }
  }

  // Expand scan buffer by ±45 days so rescheduled occurrences moving into the window are captured
  const scanFrom = addDays(fromDate, -45);
  const scanTo = addDays(toDate, 45);
  const startStep = estimateStartStep(rule.anchorDate, rule.frequency, scanFrom);

  const results: RecurringOccurrence[] = [];
  for (let step = startStep; step < startStep + 1000; step++) {
    const orig = occurrenceAtStep(rule.anchorDate, rule.frequency, step);
    if (rule.endDate && orig > rule.endDate) break;
    if (orig > scanTo) break;

    const ov = overrideByOrig.get(orig);
    if (ov?.action === 'skip') continue;

    const effective =
      ov?.action === 'reschedule' && ov.rescheduledDate ? ov.rescheduledDate : orig;

    if (effective < fromDate || effective > toDate) continue;

    const key = `${rule.id}:${orig}`;
    const paidTxId = paidMap.get(key) ?? null;
    const isPaid = paidTxId !== null;

    // Only unpaid occurrences on or after trackFromDate count (in Safe to spend, forecast, calendar, reminders)
    if (!options?.ignoreTrackFrom && !isPaid && effective < rule.trackFromDate) {
      continue;
    }

    results.push({
      ruleId: rule.id,
      ruleName: rule.name,
      kind: rule.kind,
      isMainPayday: rule.isMainPayday,
      amountCents: rule.amountCents,
      originalDueDate: orig,
      effectiveDueDate: effective,
      isRescheduled: effective !== orig,
      isPaid,
      paidTransactionId: paidTxId,
      isOverdue: !isPaid && effective < today,
      accountId: rule.accountId,
      categoryId: rule.categoryId
    });
  }

  return results;
}

/**
 * Finds the next unpaid occurrence on or after `fromDate` (for Subs "Next charge").
 * `today` is used to compute `isOverdue` accurately when `fromDate` looks back before today.
 */
export function getNextOccurrence(
  rule: RecurringRuleSpec,
  fromDate: string,
  overrides: readonly OccurrenceOverride[] = [],
  paidMap: ReadonlyMap<string, string> = new Map(),
  today: string = fromDate
): RecurringOccurrence | null {
  const windowEnd = addYearsAnchored(today, 2);
  const occs = generateRuleOccurrences(rule, fromDate, windowEnd, today, overrides, paidMap);
  return occs.find((o) => !o.isPaid) ?? occs[0] ?? null;
}

export interface PaydayWindow {
  hasMainPaydayRule: boolean;
  mainPaydayRuleId: string | null;
  mainPaydayName: string | null;
  lastPaydayDate: string; // inclusive start of current pay cycle
  nextPaydayDate: string; // exclusive end of current pay cycle ("before next payday")
  nextPaydayOriginalDate: string | null;
  daysUntilPayday: number;
}

/**
 * Determines the current pay cycle [lastPaydayDate, nextPaydayDate) from the user's
 * main payday income rule (supports weekly, biweekly, monthly + single-payday overrides).
 * If no main payday rule exists yet, defaults cleanly to the 1st of next month.
 */
export function resolvePaydayWindow(
  rules: readonly RecurringRuleSpec[],
  today: string,
  overrides: readonly OccurrenceOverride[] = []
): PaydayWindow {
  const mainRule = rules.find(
    (r) =>
      r.kind === 'income' &&
      r.isMainPayday &&
      (r.status === 'active' || r.status === 'trial')
  );

  if (!mainRule) {
    const { year, month } = parseIsoDate(today);
    const cycleStart = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    const nextMonth = addMonthsAnchored(cycleStart, 1);
    return {
      hasMainPaydayRule: false,
      mainPaydayRuleId: null,
      mainPaydayName: null,
      lastPaydayDate: cycleStart,
      nextPaydayDate: nextMonth,
      nextPaydayOriginalDate: null,
      daysUntilPayday: Math.max(1, diffDays(nextMonth, today))
    };
  }

  const pastWindowStart = addDays(today, -95);
  const futureWindowEnd = addYearsAnchored(today, 1);
  const occs = generateRuleOccurrences(
    mainRule,
    pastWindowStart,
    futureWindowEnd,
    today,
    overrides,
    new Map(),
    { ignoreTrackFrom: true }
  ).sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));

  // Strictly future payday (> today), so on payday itself we look forward to the next cycle!
  const nextOcc = occs.find((o) => o.effectiveDueDate > today);
  const prevOccs = occs.filter((o) => o.effectiveDueDate <= today);
  const lastOcc = prevOccs[prevOccs.length - 1];

  const nextPaydayDate = nextOcc?.effectiveDueDate ?? addMonthsAnchored(today, 1);
  const lastPaydayDate = lastOcc?.effectiveDueDate ?? addDays(nextPaydayDate, -30);

  return {
    hasMainPaydayRule: true,
    mainPaydayRuleId: mainRule.id,
    mainPaydayName: mainRule.name,
    lastPaydayDate,
    nextPaydayDate,
    nextPaydayOriginalDate: nextOcc?.originalDueDate ?? null,
    daysUntilPayday: Math.max(1, diffDays(nextPaydayDate, today))
  };
}

/**
 * Normalizes a recurring rule's amount to monthly and yearly integer cents.
 */
export function normalizeToMonthlyAndYearlyCents(
  amountCents: number,
  frequency: RecurrenceFrequency
): { monthlyCents: number; yearlyCents: number } {
  switch (frequency) {
    case 'weekly': {
      const yearly = amountCents * 52;
      return { monthlyCents: Math.round(yearly / 12), yearlyCents: yearly };
    }
    case 'biweekly': {
      const yearly = amountCents * 26;
      return { monthlyCents: Math.round(yearly / 12), yearlyCents: yearly };
    }
    case 'monthly':
      return { monthlyCents: amountCents, yearlyCents: amountCents * 12 };
    case 'quarterly':
      return { monthlyCents: Math.round(amountCents / 3), yearlyCents: amountCents * 4 };
    case 'yearly':
      return { monthlyCents: Math.round(amountCents / 12), yearlyCents: amountCents };
  }
}

export interface UnpaidBillMatch {
  ruleId: string;
  ruleName: string;
  originalDueDate: string;
  effectiveDueDate: string;
  expectedAmountCents: number;
  confidence: 'high' | 'medium';
}

/**
 * Checks whether a manually-entered expense looks like an unpaid recurring bill/sub
 * so the UI can ask the user whether to link them (preventing double-counting).
 */
export function findMatchingUnpaidBill(
  expense: { description: string; amountCents: number; date: string },
  unpaidOccurrences: readonly RecurringOccurrence[]
): UnpaidBillMatch | null {
  const cleanDesc = expense.description.trim().toLowerCase();
  if (!cleanDesc && expense.amountCents <= 0) return null;

  let best: { match: UnpaidBillMatch; score: number } | null = null;

  for (const occ of unpaidOccurrences) {
    if (occ.isPaid || occ.kind === 'income') continue;
    const daysApart = Math.abs(diffDays(expense.date, occ.effectiveDueDate));
    if (daysApart > 10) continue;

    const ruleLower = occ.ruleName.trim().toLowerCase();
    const nameMatch =
      cleanDesc.length >= 2 &&
      (ruleLower === cleanDesc ||
        ruleLower.includes(cleanDesc) ||
        cleanDesc.includes(ruleLower));

    const amountDiff = Math.abs(expense.amountCents - occ.amountCents);
    const exactAmount = amountDiff === 0;
    const closeAmount = occ.amountCents > 0 && amountDiff / occ.amountCents <= 0.15;

    if (!nameMatch && !exactAmount) continue;

    let score = 0;
    if (nameMatch) score += 60;
    if (exactAmount) score += 50;
    else if (closeAmount) score += 20;
    score -= daysApart * 2;

    if (score >= 45 && (!best || score > best.score)) {
      best = {
        score,
        match: {
          ruleId: occ.ruleId,
          ruleName: occ.ruleName,
          originalDueDate: occ.originalDueDate,
          effectiveDueDate: occ.effectiveDueDate,
          expectedAmountCents: occ.amountCents,
          confidence: nameMatch && (exactAmount || closeAmount) ? 'high' : 'medium'
        }
      };
    }
  }

  return best?.match ?? null;
}
