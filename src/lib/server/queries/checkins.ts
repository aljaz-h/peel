import { eq } from 'drizzle-orm';
import { getIsoWeekKey, isWeeklyCheckinDue } from '#lib/domain/checkin';
import { addDays, formatIsoDate, parseIsoDate } from '#lib/domain/dates';
import { generateRuleOccurrences, type RecurringOccurrence } from '#lib/domain/recurrence';
import {
  computeNoSpendStreak,
  type NoSpendStreakResult,
  type StreakTransactionInput
} from '#lib/domain/streaks';
import type { DatabaseHandle } from '../db';
import { userSettings } from '../db/schema';
import { listAccountsWithBalances } from './accounts';
import { getPaidOccurrenceMap, listOverrides, listRecurringRuleSpecs } from './recurring';
import { getStatsSummary } from './stats';

export interface MonthlyRecapData {
  yearMonth: string;
  monthLabel: string;
  noSpendDays: number;
  daysElapsed: number;
  topCategoryName: string | null;
  topCategoryCents: number;
  totalSpentCents: number;
  totalIncomeCents: number;
}

export interface WeeklyCheckinPayload {
  weekKey: string;
  due: boolean;
  enabled: boolean;
  unpaidBills: RecurringOccurrence[];
  weekAheadBills: RecurringOccurrence[];
  weekAheadIncomeCents: number;
  weekAheadBillsCents: number;
  accounts: Array<{ id: string; name: string; balanceCents: number; isSpendable: boolean }>;
}

export function getNoSpendStreakForOwner(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): NoSpendStreakResult {
  const fromDate = addDays(today, -365);

  const earliestRow = handle.sqlite
    .prepare(
      `SELECT MIN(date) AS earliest
       FROM transactions
       WHERE owner_id = ? AND deleted_at IS NULL AND date <= ?`
    )
    .get(ownerId, today) as { earliest: string | null } | undefined;

  const rows = handle.sqlite
    .prepare(
      `SELECT DISTINCT
         t.date,
         t.type,
         t.recurring_rule_id AS recurringRuleId,
         c.name AS categoryName
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.owner_id = ?
         AND t.deleted_at IS NULL
         AND t.type = 'expense'
         AND t.date >= ?
         AND t.date <= ?`
    )
    .all(ownerId, fromDate, today) as StreakTransactionInput[];

  return computeNoSpendStreak({
    today,
    earliestActivityDate: earliestRow?.earliest ?? null,
    transactions: rows
  });
}

export function getMonthlyRecapForOwner(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  locale = 'en-IE'
): MonthlyRecapData {
  const { year, month } = parseIsoDate(today);
  const yearMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const monthStart = formatIsoDate(year, month, 1);

  const stats = getStatsSummary(handle, ownerId, today, 'month', locale);
  const streak = getNoSpendStreakForOwner(handle, ownerId, today);

  const incRow = handle.sqlite
    .prepare(
      `SELECT COALESCE(SUM(signed_amount_cents), 0) AS total
       FROM transactions
       WHERE owner_id = ?
         AND deleted_at IS NULL
         AND type = 'income'
         AND date >= ?
         AND date <= ?`
    )
    .get(ownerId, monthStart, today) as { total: number };

  return {
    yearMonth,
    monthLabel: stats.periodLabel,
    noSpendDays: streak.noSpendDaysThisMonth,
    daysElapsed: streak.daysElapsedThisMonth,
    topCategoryName: stats.biggestCategory?.name ?? null,
    topCategoryCents: stats.biggestCategory?.spentCents ?? 0,
    totalSpentCents: stats.totalSpentCents,
    totalIncomeCents: incRow.total ?? 0
  };
}

export function getWeeklyCheckinData(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  preloadedAccounts?: Array<{ id: string; name: string; balanceCents: number; isSpendable: boolean }>
): WeeklyCheckinPayload {
  const settings = handle.db
    .select({
      weeklyCheckinEnabled: userSettings.weeklyCheckinEnabled,
      lastCheckinWeekKey: userSettings.lastCheckinWeekKey
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const enabled = settings?.weeklyCheckinEnabled ?? false;
  const weekKey = getIsoWeekKey(today);
  const due = isWeeklyCheckinDue({
    enabled,
    today,
    lastCheckinWeekKey: settings?.lastCheckinWeekKey ?? null
  });

  if (!due) {
    return {
      weekKey,
      due: false,
      enabled,
      unpaidBills: [],
      weekAheadBills: [],
      weekAheadIncomeCents: 0,
      weekAheadBillsCents: 0,
      accounts: []
    };
  }

  const rules = listRecurringRuleSpecs(handle, ownerId);
  const overrides = listOverrides(handle, ownerId);
  const paidMap = getPaidOccurrenceMap(handle, ownerId);
  const weekEnd = addDays(today, 7);

  const unpaidBills: RecurringOccurrence[] = [];
  const weekAheadBills: RecurringOccurrence[] = [];
  let weekAheadIncomeCents = 0;

  for (const rule of rules) {
    if (rule.trackFromDate > weekEnd) continue;
    const occs = generateRuleOccurrences(
      rule,
      rule.trackFromDate,
      weekEnd,
      today,
      overrides,
      paidMap
    );
    for (const occ of occs) {
      if (occ.isPaid) continue;
      if (rule.kind === 'income') {
        if (occ.effectiveDueDate >= today && occ.effectiveDueDate <= weekEnd) {
          weekAheadIncomeCents += occ.amountCents;
        }
      } else {
        if (occ.effectiveDueDate <= today) {
          unpaidBills.push(occ);
        } else if (occ.effectiveDueDate <= weekEnd) {
          weekAheadBills.push(occ);
        }
      }
    }
  }

  unpaidBills.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));
  weekAheadBills.sort((a, b) => a.effectiveDueDate.localeCompare(b.effectiveDueDate));

  const accounts =
    preloadedAccounts ??
    listAccountsWithBalances(handle, ownerId, false).map((a) => ({
      id: a.id,
      name: a.name,
      balanceCents: a.balanceCents,
      isSpendable: a.isSpendable
    }));

  return {
    weekKey,
    due,
    enabled,
    unpaidBills,
    weekAheadBills,
    weekAheadIncomeCents,
    weekAheadBillsCents: weekAheadBills.reduce((s, b) => s + b.amountCents, 0),
    accounts
  };
}

export function markWeeklyCheckinDone(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): string {
  const weekKey = getIsoWeekKey(today);
  handle.db
    .update(userSettings)
    .set({ lastCheckinWeekKey: weekKey, updatedAt: Date.now() })
    .where(eq(userSettings.ownerId, ownerId))
    .run();
  return weekKey;
}

export function updateCheckinAndFunSettings(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    weeklyCheckinEnabled?: boolean;
    showNoSpendStreaks?: boolean;
  }
): void {
  const patch: Partial<typeof userSettings.$inferInsert> = { updatedAt: Date.now() };
  if (input.weeklyCheckinEnabled !== undefined) {
    patch.weeklyCheckinEnabled = input.weeklyCheckinEnabled;
  }
  if (input.showNoSpendStreaks !== undefined) {
    patch.showNoSpendStreaks = input.showNoSpendStreaks;
  }
  handle.db.update(userSettings).set(patch).where(eq(userSettings.ownerId, ownerId)).run();
}
