import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  evaluateCategoryLimits,
  type CategoryLimitStatus
} from '#lib/domain/category-limits';
import { addDays } from '#lib/domain/dates';
import {
  spotSubscriptions,
  type SpottedSubscription,
  type SpottingTransaction
} from '#lib/domain/subscription-spotting';
import type { DatabaseHandle } from '../db';
import {
  dismissedSubscriptionSuggestions,
  recurringRules,
  userSettings
} from '../db/schema';
import { listRecurringRuleSpecs } from './recurring';

export function getSpottedSubscriptionsForOwner(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): SpottedSubscription[] {
  const fromDate = addDays(today, -180);
  const txs = handle.sqlite
    .prepare(
      `SELECT
         description,
         signed_amount_cents AS signedAmountCents,
         date,
         account_id AS accountId,
         category_id AS categoryId,
         recurring_rule_id AS recurringRuleId
       FROM transactions
       WHERE owner_id = ?
         AND deleted_at IS NULL
         AND type = 'expense'
         AND recurring_rule_id IS NULL
         AND date >= ?
       ORDER BY date ASC`
    )
    .all(ownerId, fromDate) as SpottingTransaction[];

  const existingRules = listRecurringRuleSpecs(handle, ownerId);
  const dismissedRows = handle.db
    .select({ normalizedName: dismissedSubscriptionSuggestions.normalizedName })
    .from(dismissedSubscriptionSuggestions)
    .where(eq(dismissedSubscriptionSuggestions.ownerId, ownerId))
    .all();

  return spotSubscriptions({
    transactions: txs,
    existingRules,
    dismissedNormalizedNames: new Set(dismissedRows.map((d) => d.normalizedName))
  });
}

export function dismissSpottedSubscription(
  handle: DatabaseHandle,
  ownerId: string,
  normalizedName: string
): void {
  const clean = normalizedName.trim().toLowerCase();
  if (!clean) return;
  handle.db
    .insert(dismissedSubscriptionSuggestions)
    .values({
      id: randomUUID(),
      ownerId,
      normalizedName: clean,
      dismissedAt: Date.now()
    })
    .onConflictDoNothing()
    .run();
}

export function getCategoryLimitsForMonth(
  handle: DatabaseHandle,
  ownerId: string,
  yearMonth: string
): CategoryLimitStatus[] {
  const rows = handle.sqlite
    .prepare(
      `WITH expense_parts AS (
         SELECT t.category_id AS category_id, ABS(t.signed_amount_cents) AS amount_cents
         FROM transactions t
         WHERE t.owner_id = ?
           AND t.deleted_at IS NULL
           AND t.type = 'expense'
           AND substr(t.date, 1, 7) = ?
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
           AND substr(t.date, 1, 7) = ?
       )
       SELECT
         c.id AS categoryId,
         c.name AS categoryName,
         c.monthly_limit_cents AS monthlyLimitCents,
         COALESCE(SUM(ep.amount_cents), 0) AS spentCents
       FROM categories c
       LEFT JOIN expense_parts ep ON ep.category_id = c.id
       WHERE c.owner_id = ?
         AND c.kind = 'expense'
         AND c.archived_at IS NULL
         AND c.monthly_limit_cents IS NOT NULL
       GROUP BY c.id
       ORDER BY c.sort_order ASC`
    )
    .all(ownerId, yearMonth, ownerId, ownerId, yearMonth, ownerId) as Array<{
    categoryId: string;
    categoryName: string;
    monthlyLimitCents: number;
    spentCents: number;
  }>;

  return evaluateCategoryLimits(rows);
}

export function dismissLowPointWarning(
  handle: DatabaseHandle,
  ownerId: string,
  dismissKey: string
): void {
  handle.db
    .update(userSettings)
    .set({ lowPointDismissedKey: dismissKey, updatedAt: Date.now() })
    .where(eq(userSettings.ownerId, ownerId))
    .run();
}

export function setRuleCushionEnabled(
  handle: DatabaseHandle,
  ownerId: string,
  ruleId: string,
  enabled: boolean,
  today: string
): boolean {
  const rule = handle.db
    .select({ id: recurringRules.id, kind: recurringRules.kind, frequency: recurringRules.frequency })
    .from(recurringRules)
    .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
    .get();
  if (!rule || rule.kind === 'income') return false;
  if (rule.frequency !== 'quarterly' && rule.frequency !== 'yearly') return false;

  const res = handle.db
    .update(recurringRules)
    .set({
      cushionEnabled: enabled,
      cushionStartedOn: enabled ? today : null,
      updatedAt: Date.now()
    })
    .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
    .run();

  return res.changes > 0;
}
