import { addDays } from './dates';

export type DebtDirection = 'owed_to_me' | 'i_owe';

export interface DebtSnapshot {
  id: string;
  direction: DebtDirection;
  personName: string;
  amountCents: number;
  paidCents: number;
  dueDate: string | null;
  linkedRecurringRuleId: string | null;
  settledAt: number | null;
}

export interface UpcomingDebtItem {
  id: string;
  personName: string;
  remainingCents: number;
  dueDate: string;
}

export interface DebtSafeToSpendImpact {
  owingBeforePaydayCents: number;
  items: UpcomingDebtItem[];
}

/**
 * Computes how much open "I owe" debts reduce Safe to spend before the next payday.
 *
 * Rules:
 * - Money owed TO me (`owed_to_me`) NEVER raises Safe to spend.
 * - Money I owe (`i_owe`) with a `dueDate` strictly before `nextPaydayDate` lowers
 *   Safe to spend by its remaining unpaid balance (`amountCents - paidCents`).
 * - A debt linked to a recurring rule already counted in unpaid bills (`countedRuleIds`)
 *   is skipped so it is NEVER counted twice.
 */
export function computeDebtImpactBeforePayday(input: {
  debts: readonly DebtSnapshot[];
  nextPaydayDate: string;
  countedRuleIds?: ReadonlySet<string>;
}): DebtSafeToSpendImpact {
  const windowEnd = addDays(input.nextPaydayDate, -1); // strictly < nextPaydayDate
  const items: UpcomingDebtItem[] = [];

  for (const d of input.debts) {
    if (d.direction !== 'i_owe') continue;
    if (d.settledAt !== null) continue;
    if (!d.dueDate || d.dueDate > windowEnd) continue;
    if (d.linkedRecurringRuleId && input.countedRuleIds?.has(d.linkedRecurringRuleId)) continue;

    const remainingCents = Math.max(0, d.amountCents - d.paidCents);
    if (remainingCents <= 0) continue;

    items.push({
      id: d.id,
      personName: d.personName,
      remainingCents,
      dueDate: d.dueDate
    });
  }

  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.personName.localeCompare(b.personName));
  const owingBeforePaydayCents = items.reduce((s, i) => s + i.remainingCents, 0);

  return { owingBeforePaydayCents, items };
}
