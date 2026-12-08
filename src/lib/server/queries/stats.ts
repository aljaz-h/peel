import { addMonthsAnchored, diffDays, formatIsoDate, parseIsoDate } from '#lib/domain/dates';
import { normalizeToMonthlyAndYearlyCents } from '#lib/domain/recurrence';
import type { DatabaseHandle } from '../db';
import { listRecurringRuleSpecs } from './recurring';

export type StatsPeriod = 'month' | '3months' | 'year';

export interface MonthlyBarPoint {
  month: string; // YYYY-MM
  label: string;
  spentCents: number;
  isCurrent: boolean;
}

export interface CategoryStatRow {
  categoryId: string | null;
  name: string;
  spentCents: number;
  sharePct: number;
}

export interface StatsSummary {
  period: StatsPeriod;
  periodLabel: string;
  totalSpentCents: number;
  monthlyBars: MonthlyBarPoint[];
  categories: CategoryStatRow[];
  biggestCategory: { name: string; spentCents: number } | null;
  averagePerDayCents: number;
  daysElapsed: number;
  subscriptionsMonthlyCents: number;
}

export function getStatsSummary(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  period: StatsPeriod,
  locale = 'en-IE'
): StatsSummary {
  const { year, month, day } = parseIsoDate(today);
  const currentYm = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  const currentMonthStart = formatIsoDate(year, month, 1);

  const rangeStart =
    period === 'month'
      ? currentMonthStart
      : period === '3months'
        ? addMonthsAnchored(currentMonthStart, -2)
        : addMonthsAnchored(currentMonthStart, -11);

  const barMonthCount = period === 'year' ? 12 : 6;
  const barStart = addMonthsAnchored(currentMonthStart, -(barMonthCount - 1));

  // Monthly spending bars via indexed range scan
  const barRows = handle.sqlite
    .prepare(
      `SELECT substr(date, 1, 7) AS ym, COALESCE(SUM(-signed_amount_cents), 0) AS spentCents
       FROM transactions
       WHERE owner_id = ?
         AND deleted_at IS NULL
         AND type = 'expense'
         AND date >= ?
         AND date <= ?
       GROUP BY substr(date, 1, 7)
       ORDER BY ym ASC`
    )
    .all(ownerId, barStart, today) as Array<{ ym: string; spentCents: number }>;

  const spentByYm = new Map(barRows.map((r) => [r.ym, r.spentCents]));
  const monthlyBars: MonthlyBarPoint[] = [];
  for (let i = barMonthCount - 1; i >= 0; i--) {
    const dtStr = addMonthsAnchored(currentMonthStart, -i);
    const ym = dtStr.slice(0, 7);
    const label = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
      new Date(`${dtStr}T12:00:00Z`)
    );
    monthlyBars.push({
      month: ym,
      label,
      spentCents: spentByYm.get(ym) ?? 0,
      isCurrent: ym === currentYm
    });
  }

  // Category breakdown for selected period (uses split parts when a transaction is split,
  // never double-counting the parent transaction).
  const catRows = handle.sqlite
    .prepare(
      `WITH expense_parts AS (
         SELECT t.category_id AS category_id, -t.signed_amount_cents AS amount_cents
         FROM transactions t
         WHERE t.owner_id = ?
           AND t.deleted_at IS NULL
           AND t.type = 'expense'
           AND t.date >= ?
           AND t.date <= ?
           AND NOT EXISTS (
             SELECT 1 FROM transaction_splits s
             WHERE s.transaction_id = t.id AND s.owner_id = t.owner_id
           )
         UNION ALL
         SELECT s.category_id AS category_id, s.amount_cents AS amount_cents
         FROM transaction_splits s
         INNER JOIN transactions t ON t.id = s.transaction_id
         WHERE t.owner_id = ?
           AND s.owner_id = ?
           AND t.deleted_at IS NULL
           AND t.type = 'expense'
           AND t.date >= ?
           AND t.date <= ?
       )
       SELECT
         ep.category_id AS categoryId,
         COALESCE(c.name, 'Other') AS name,
         COALESCE(SUM(ep.amount_cents), 0) AS spentCents
       FROM expense_parts ep
       LEFT JOIN categories c ON c.id = ep.category_id
       GROUP BY ep.category_id, COALESCE(c.name, 'Other')
       ORDER BY spentCents DESC`
    )
    .all(ownerId, rangeStart, today, ownerId, ownerId, rangeStart, today) as Array<{
    categoryId: string | null;
    name: string;
    spentCents: number;
  }>;

  const totalSpentCents = catRows.reduce((s, r) => s + r.spentCents, 0);
  const categories: CategoryStatRow[] = catRows.map((r) => ({
    ...r,
    sharePct: totalSpentCents > 0 ? Math.round((r.spentCents / totalSpentCents) * 100) : 0
  }));

  const biggestCategory = categories[0]
    ? { name: categories[0].name, spentCents: categories[0].spentCents }
    : null;

  const daysElapsed =
    period === 'month' ? Math.max(1, day) : Math.max(1, diffDays(today, rangeStart) + 1);
  const averagePerDayCents = Math.round(totalSpentCents / daysElapsed);

  const rules = listRecurringRuleSpecs(handle, ownerId).filter(
    (r) => r.kind !== 'income' && (r.status === 'active' || r.status === 'trial')
  );
  const subscriptionsMonthlyCents = rules.reduce(
    (s, r) => s + normalizeToMonthlyAndYearlyCents(r.amountCents, r.frequency).monthlyCents,
    0
  );

  const currentMonthName = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC'
  }).format(new Date(`${currentMonthStart}T12:00:00Z`));

  const periodLabel =
    period === 'month'
      ? currentMonthName
      : period === '3months'
        ? 'Last 3 months'
        : 'Last 12 months';

  return {
    period,
    periodLabel,
    totalSpentCents,
    monthlyBars,
    categories,
    biggestCategory,
    averagePerDayCents,
    daysElapsed,
    subscriptionsMonthlyCents
  };
}
