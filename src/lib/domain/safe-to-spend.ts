import { computeActiveBillCushions, type BillCushionItem } from './bill-cushion';
import { addDays } from './dates';
import {
  computeDebtImpactBeforePayday,
  type DebtSnapshot,
  type UpcomingDebtItem
} from './debts';
import {
  generateRuleOccurrences,
  resolvePaydayWindow,
  type OccurrenceOverride,
  type PaydayWindow,
  type RecurringOccurrence,
  type RecurringRuleSpec
} from './recurrence';

export interface SpendableAccountSnapshot {
  id: string;
  name: string;
  balanceCents: number;
  isSpendable: boolean;
}

export interface GoalSnapshot {
  id: string;
  name: string;
  accountId: string;
  accountIsSpendable: boolean;
  targetCents: number;
  savedCents: number;
  monthlyContributionCents: number;
  contributedThisCycleCents: number;
}

export interface SafeToSpendBreakdown {
  safeToSpendCents: number;
  dailyAllowanceCents: number;
  payday: PaydayWindow;
  spendableBalanceCents: number;
  reservedGoalSavingsCents: number;
  unpaidBillsCents: number;
  billCushionsCents: number;
  upcomingDebtsCents: number;
  plannedGoalsCents: number;
  spendableAccounts: Array<{ id: string; name: string; balanceCents: number }>;
  reservedGoals: Array<{ id: string; name: string; reservedCents: number }>;
  unpaidBills: RecurringOccurrence[];
  billCushions: BillCushionItem[];
  upcomingDebts: UpcomingDebtItem[];
  plannedGoals: Array<{ id: string; name: string; remainingPlannedCents: number }>;
}

/**
 * Computes Safe to spend:
 *   spendable balances
 *   − reserved goal savings held inside spendable accounts (non-spendable accounts already transferred out)
 *   − unpaid bills due strictly before next payday (plus overdue unpaid bills)
 *   − remaining planned goal contributions for this pay cycle (reduced by amounts already added this cycle)
 *
 * A bill is never counted twice because paid occurrences are excluded via `paidMap`.
 * Can be negative.
 */
export function computeSafeToSpend(input: {
  today: string;
  accounts: readonly SpendableAccountSnapshot[];
  rules: readonly RecurringRuleSpec[];
  overrides: readonly OccurrenceOverride[];
  paidMap: ReadonlyMap<string, string>;
  goals: readonly GoalSnapshot[];
  debts?: readonly DebtSnapshot[];
}): SafeToSpendBreakdown {
  const payday = resolvePaydayWindow(input.rules, input.today, input.overrides);

  // 1. Spendable balances
  const spendableAccounts = input.accounts
    .filter((a) => a.isSpendable)
    .map((a) => ({ id: a.id, name: a.name, balanceCents: a.balanceCents }));
  const spendableBalanceCents = spendableAccounts.reduce((s, a) => s + a.balanceCents, 0);

  // 2. Goal savings reserved inside spendable accounts (non-spendable accounts are NOT double-deducted)
  const reservedGoals = input.goals
    .filter((g) => g.accountIsSpendable && g.savedCents > 0)
    .map((g) => ({ id: g.id, name: g.name, reservedCents: g.savedCents }));
  const reservedGoalSavingsCents = reservedGoals.reduce((s, g) => s + g.reservedCents, 0);

  // 3. ALL unpaid bills on or after each rule's `trackFromDate` and due strictly before next payday,
  // including overdue unpaid bills from earlier cycles on/after `trackFromDate`.
  // Skipped occurrences (override.action === 'skip') and paid occurrences (present in paidMap) are excluded.
  const windowEnd = addDays(payday.nextPaydayDate, -1); // strictly < nextPaydayDate

  const unpaidBills: RecurringOccurrence[] = [];
  for (const rule of input.rules) {
    if (rule.kind === 'income') continue;
    if (rule.trackFromDate > windowEnd) continue;
    const occs = generateRuleOccurrences(
      rule,
      rule.trackFromDate,
      windowEnd,
      input.today,
      input.overrides,
      input.paidMap
    );
    for (const occ of occs) {
      if (!occ.isPaid) {
        unpaidBills.push(occ);
      }
    }
  }
  unpaidBills.sort(
    (a, b) =>
      a.effectiveDueDate.localeCompare(b.effectiveDueDate) || a.ruleName.localeCompare(b.ruleName)
  );
  const unpaidBillsCents = unpaidBills.reduce((s, b) => s + b.amountCents, 0);

  // 3b. Virtual bill cushions for quarterly/yearly bills due in FUTURE pay cycles.
  // Any bill due in the current cycle is already deducted in `unpaidBills` above, so
  // `computeActiveBillCushions` returns 0 for it (never double-deducted).
  const billCushions = computeActiveBillCushions({
    today: input.today,
    payday,
    rules: input.rules,
    overrides: input.overrides,
    paidMap: input.paidMap
  });
  const billCushionsCents = billCushions.reduce((s, c) => s + c.reservedNowCents, 0);

  // 4. Planned goal contributions remaining for this pay cycle
  const plannedGoals: Array<{ id: string; name: string; remainingPlannedCents: number }> = [];
  for (const g of input.goals) {
    const remainingToTarget = Math.max(0, g.targetCents - g.savedCents);
    if (remainingToTarget <= 0 || g.monthlyContributionCents <= 0) continue;
    const cycleTarget = Math.min(g.monthlyContributionCents, remainingToTarget);
    const alreadyAdded = Math.max(0, g.contributedThisCycleCents);
    const remainingPlanned = Math.max(0, cycleTarget - alreadyAdded);
    if (remainingPlanned > 0) {
      plannedGoals.push({
        id: g.id,
        name: g.name,
        remainingPlannedCents: remainingPlanned
      });
    }
  }
  const plannedGoalsCents = plannedGoals.reduce((s, g) => s + g.remainingPlannedCents, 0);

  // 5. Open "I owe" debts due strictly before next payday (never double-counted with tracked bills;
  //    money owed TO me never raises Safe to spend).
  const countedRuleIds = new Set(unpaidBills.map((b) => b.ruleId));
  const debtImpact = computeDebtImpactBeforePayday({
    debts: input.debts ?? [],
    nextPaydayDate: payday.nextPaydayDate,
    countedRuleIds
  });
  const upcomingDebtsCents = debtImpact.owingBeforePaydayCents;
  const upcomingDebts = debtImpact.items;

  const safeToSpendCents =
    spendableBalanceCents -
    reservedGoalSavingsCents -
    unpaidBillsCents -
    billCushionsCents -
    upcomingDebtsCents -
    plannedGoalsCents;

  const dailyAllowanceCents = Math.trunc(safeToSpendCents / Math.max(1, payday.daysUntilPayday));

  return {
    safeToSpendCents,
    dailyAllowanceCents,
    payday,
    spendableBalanceCents,
    reservedGoalSavingsCents,
    unpaidBillsCents,
    billCushionsCents,
    upcomingDebtsCents,
    plannedGoalsCents,
    spendableAccounts,
    reservedGoals,
    unpaidBills,
    billCushions,
    upcomingDebts,
    plannedGoals
  };
}
