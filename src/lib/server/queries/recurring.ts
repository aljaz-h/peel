import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { computeRuleBillCushion, type BillCushionItem } from '#lib/domain/bill-cushion';
import { addDays, isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { assertIntegerCents } from '#lib/domain/money';
import {
  findMatchingUnpaidBill,
  generateRuleOccurrences,
  getNextOccurrence,
  resolvePaydayWindow,
  type OccurrenceOverride,
  type PaydayWindow,
  type RecurrenceFrequency,
  type RecurringKind,
  type RecurringOccurrence,
  type RecurringRuleSpec,
  type RecurringStatus,
  type UnpaidBillMatch
} from '#lib/domain/recurrence';
import type { DatabaseHandle } from '../db';
import {
  accounts,
  categories,
  recurringOccurrenceOverrides,
  recurringPriceHistory,
  recurringRules,
  transactions,
  userSettings
} from '../db/schema';

export interface EnrichedRecurringRule extends RecurringRuleSpec {
  accountName: string;
  categoryName: string | null;
  notes: string | null;
  nextOccurrence: RecurringOccurrence | null;
  cushion: BillCushionItem | null;
  cushionPreviewIfEnabled: BillCushionItem | null;
  latestPriceIncrease: {
    id: string;
    oldAmountCents: number;
    newAmountCents: number;
    effectiveDate: string;
  } | null;
}

export function getPaidOccurrenceMap(
  handle: DatabaseHandle,
  ownerId: string,
  fromDate?: string,
  toDate?: string
): Map<string, string> {
  const rows = (
    fromDate && toDate
      ? handle.sqlite
          .prepare(
            `SELECT id, recurring_rule_id AS ruleId, recurring_due_date AS dueDate
             FROM transactions
             WHERE owner_id = ?
               AND deleted_at IS NULL
               AND recurring_rule_id IS NOT NULL
               AND recurring_due_date IS NOT NULL
               AND recurring_due_date >= ?
               AND recurring_due_date <= ?`
          )
          .all(ownerId, fromDate, toDate)
      : handle.sqlite
          .prepare(
            `SELECT id, recurring_rule_id AS ruleId, recurring_due_date AS dueDate
             FROM transactions
             WHERE owner_id = ?
               AND deleted_at IS NULL
               AND recurring_rule_id IS NOT NULL
               AND recurring_due_date IS NOT NULL`
          )
          .all(ownerId)
  ) as Array<{ id: string; ruleId: string; dueDate: string }>;

  const map = new Map<string, string>();
  for (const r of rows) {
    map.set(`${r.ruleId}:${r.dueDate}`, r.id);
  }
  return map;
}

export function listOverrides(handle: DatabaseHandle, ownerId: string): OccurrenceOverride[] {
  return handle.db
    .select({
      recurringRuleId: recurringOccurrenceOverrides.recurringRuleId,
      originalDueDate: recurringOccurrenceOverrides.originalDueDate,
      action: recurringOccurrenceOverrides.action,
      rescheduledDate: recurringOccurrenceOverrides.rescheduledDate
    })
    .from(recurringOccurrenceOverrides)
    .where(eq(recurringOccurrenceOverrides.ownerId, ownerId))
    .all();
}

export function listRecurringRuleSpecs(
  handle: DatabaseHandle,
  ownerId: string
): RecurringRuleSpec[] {
  const rows = handle.db
    .select({
      id: recurringRules.id,
      name: recurringRules.name,
      kind: recurringRules.kind,
      isMainPayday: recurringRules.isMainPayday,
      amountCents: recurringRules.amountCents,
      frequency: recurringRules.frequency,
      anchorDate: recurringRules.anchorDate,
      trackFromDate: recurringRules.trackFromDate,
      endDate: recurringRules.endDate,
      status: recurringRules.status,
      trialEndsOn: recurringRules.trialEndsOn,
      cancelByDate: recurringRules.cancelByDate,
      remindDaysBefore: recurringRules.remindDaysBefore,
      autoPost: recurringRules.autoPost,
      cushionEnabled: recurringRules.cushionEnabled,
      cushionStartedOn: recurringRules.cushionStartedOn,
      accountId: recurringRules.accountId,
      categoryId: recurringRules.categoryId
    })
    .from(recurringRules)
    .where(and(eq(recurringRules.ownerId, ownerId), isNull(recurringRules.deletedAt)))
    .all();

  return rows;
}

export function listEnrichedRecurringRules(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): EnrichedRecurringRule[] {
  const rows = handle.sqlite
    .prepare(
      `SELECT
         r.id,
         r.name,
         r.kind,
         r.is_main_payday AS isMainPayday,
         r.amount_cents AS amountCents,
         r.frequency,
         r.anchor_date AS anchorDate,
         r.track_from_date AS trackFromDate,
         r.end_date AS endDate,
         r.status,
         r.trial_ends_on AS trialEndsOn,
         r.cancel_by_date AS cancelByDate,
         r.remind_days_before AS remindDaysBefore,
         r.auto_post AS autoPost,
         r.cushion_enabled AS cushionEnabled,
         r.cushion_started_on AS cushionStartedOn,
         r.account_id AS accountId,
         a.name AS accountName,
         r.category_id AS categoryId,
         c.name AS categoryName,
         r.notes
       FROM recurring_rules r
       JOIN accounts a ON a.id = r.account_id
       LEFT JOIN categories c ON c.id = r.category_id
       WHERE r.owner_id = ? AND r.deleted_at IS NULL
       ORDER BY r.created_at ASC`
    )
    .all(ownerId) as Array<
    Omit<
      EnrichedRecurringRule,
      | 'isMainPayday'
      | 'autoPost'
      | 'cushionEnabled'
      | 'nextOccurrence'
      | 'cushion'
      | 'cushionPreviewIfEnabled'
      | 'latestPriceIncrease'
    > & {
      isMainPayday: number;
      autoPost: number;
      cushionEnabled: number;
    }
  >;

  const overrides = listOverrides(handle, ownerId);
  const paidMap = getPaidOccurrenceMap(handle, ownerId);
  const allSpecs: RecurringRuleSpec[] = rows.map((r) => ({
    ...r,
    isMainPayday: Boolean(r.isMainPayday),
    autoPost: Boolean(r.autoPost),
    cushionEnabled: Boolean(r.cushionEnabled)
  }));
  const payday = resolvePaydayWindow(allSpecs, today, overrides);

  const unackIncreases = handle.db
    .select()
    .from(recurringPriceHistory)
    .where(
      and(
        eq(recurringPriceHistory.ownerId, ownerId),
        isNull(recurringPriceHistory.acknowledgedAt)
      )
    )
    .orderBy(desc(recurringPriceHistory.effectiveDate), desc(recurringPriceHistory.createdAt))
    .all();

  const increaseByRule = new Map<
    string,
    { id: string; oldAmountCents: number; newAmountCents: number; effectiveDate: string }
  >();
  for (const h of unackIncreases) {
    if (h.newAmountCents > h.oldAmountCents && !increaseByRule.has(h.recurringRuleId)) {
      increaseByRule.set(h.recurringRuleId, {
        id: h.id,
        oldAmountCents: h.oldAmountCents,
        newAmountCents: h.newAmountCents,
        effectiveDate: h.effectiveDate
      });
    }
  }

  return rows
    .map((r, idx) => {
      const spec = allSpecs[idx]!;
      const lookback = addDays(today, -30);
      const nextFrom = spec.trackFromDate < lookback ? spec.trackFromDate : lookback;
      const nextOccurrence = getNextOccurrence(spec, nextFrom, overrides, paidMap, today);
      const isCushionEligible =
        spec.kind !== 'income' && (spec.frequency === 'quarterly' || spec.frequency === 'yearly');
      const cushion =
        isCushionEligible && spec.cushionEnabled
          ? computeRuleBillCushion({
              rule: spec,
              today,
              payday,
              allRules: allSpecs,
              overrides,
              paidMap
            })
          : null;
      const cushionPreviewIfEnabled =
        isCushionEligible && !spec.cushionEnabled
          ? computeRuleBillCushion({
              rule: spec,
              today,
              payday,
              allRules: allSpecs,
              overrides,
              paidMap,
              previewStartedOn: today
            })
          : null;
      return {
        ...spec,
        accountName: r.accountName,
        categoryName: r.categoryName,
        notes: r.notes,
        nextOccurrence,
        cushion,
        cushionPreviewIfEnabled,
        latestPriceIncrease: increaseByRule.get(r.id) ?? null
      };
    })
    .sort((a, b) => {
      const da = a.nextOccurrence?.effectiveDueDate ?? '9999-12-31';
      const db = b.nextOccurrence?.effectiveDueDate ?? '9999-12-31';
      return da.localeCompare(db) || a.name.localeCompare(b.name);
    });
}

export interface UpsertRecurringInput {
  name: string;
  kind: RecurringKind;
  isMainPayday?: boolean;
  amountCents: number;
  frequency: RecurrenceFrequency;
  anchorDate: string;
  trackFromDate?: string;
  endDate?: string | null;
  categoryId?: string | null;
  accountId: string;
  status?: RecurringStatus;
  trialEndsOn?: string | null;
  cancelByDate?: string | null;
  remindDaysBefore?: number | null;
  autoPost?: boolean;
  notes?: string | null;
}

export function createRecurringRule(
  handle: DatabaseHandle,
  ownerId: string,
  input: UpsertRecurringInput
): string {
  assertIntegerCents(input.amountCents, 'amountCents');
  if (input.amountCents <= 0 || !isValidIsoDate(input.anchorDate)) {
    throw new RangeError('Invalid recurring rule parameters');
  }
  if (input.trackFromDate !== undefined && !isValidIsoDate(input.trackFromDate)) {
    throw new RangeError('Invalid trackFromDate');
  }

  let resolvedTrackFromDate = input.trackFromDate;
  if (!resolvedTrackFromDate) {
    const tzRow = handle.db
      .select({ timezone: userSettings.timezone })
      .from(userSettings)
      .where(eq(userSettings.ownerId, ownerId))
      .get();
    resolvedTrackFromDate = todayInTimezone(tzRow?.timezone ?? 'UTC');
  }

  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) throw new Error('ACCOUNT_NOT_FOUND');

  if (input.categoryId) {
    const cat = handle.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.categoryId), eq(categories.ownerId, ownerId)))
      .get();
    if (!cat) throw new Error('CATEGORY_NOT_FOUND');
  }

  const isMainPayday = input.kind === 'income' && Boolean(input.isMainPayday);
  const id = randomUUID();
  const now = Date.now();

  const tx = handle.sqlite.transaction(() => {
    if (isMainPayday) {
      handle.db
        .update(recurringRules)
        .set({ isMainPayday: false, updatedAt: now })
        .where(and(eq(recurringRules.ownerId, ownerId), eq(recurringRules.isMainPayday, true)))
        .run();
    }

    handle.db
      .insert(recurringRules)
      .values({
        id,
        ownerId,
        name: input.name.trim(),
        kind: input.kind,
        isMainPayday,
        amountCents: input.amountCents,
        frequency: input.frequency,
        anchorDate: input.anchorDate,
        trackFromDate: resolvedTrackFromDate,
        endDate: input.endDate && isValidIsoDate(input.endDate) ? input.endDate : null,
        categoryId: input.categoryId ?? null,
        accountId: input.accountId,
        status: input.status ?? 'active',
        trialEndsOn:
          input.trialEndsOn && isValidIsoDate(input.trialEndsOn) ? input.trialEndsOn : null,
        cancelByDate:
          input.cancelByDate && isValidIsoDate(input.cancelByDate) ? input.cancelByDate : null,
        remindDaysBefore: input.remindDaysBefore ?? null,
        autoPost: Boolean(input.autoPost),
        notes: input.notes?.trim() || null,
        createdAt: now,
        updatedAt: now
      })
      .run();
  });
  tx();

  return id;
}

export function updateRecurringRule(
  handle: DatabaseHandle,
  ownerId: string,
  ruleId: string,
  input: UpsertRecurringInput,
  effectiveDate: string
): boolean {
  assertIntegerCents(input.amountCents, 'amountCents');
  if (input.amountCents <= 0 || !isValidIsoDate(input.anchorDate)) {
    throw new RangeError('Invalid recurring rule update');
  }
  if (input.trackFromDate !== undefined && !isValidIsoDate(input.trackFromDate)) {
    throw new RangeError('Invalid trackFromDate');
  }

  const existing = handle.db
    .select()
    .from(recurringRules)
    .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
    .get();
  if (!existing) return false;

  const isMainPayday = input.kind === 'income' && Boolean(input.isMainPayday);
  const now = Date.now();

  const tx = handle.sqlite.transaction(() => {
    if (isMainPayday) {
      handle.db
        .update(recurringRules)
        .set({ isMainPayday: false, updatedAt: now })
        .where(and(eq(recurringRules.ownerId, ownerId), eq(recurringRules.isMainPayday, true)))
        .run();
    }

    // Track price changes automatically in recurring_price_history
    if (existing.amountCents !== input.amountCents) {
      handle.db
        .insert(recurringPriceHistory)
        .values({
          id: randomUUID(),
          ownerId,
          recurringRuleId: ruleId,
          oldAmountCents: existing.amountCents,
          newAmountCents: input.amountCents,
          effectiveDate,
          createdAt: now
        })
        .run();
    }

    handle.db
      .update(recurringRules)
      .set({
        name: input.name.trim(),
        kind: input.kind,
        isMainPayday,
        amountCents: input.amountCents,
        frequency: input.frequency,
        anchorDate: input.anchorDate,
        trackFromDate: input.trackFromDate ?? existing.trackFromDate,
        endDate: input.endDate && isValidIsoDate(input.endDate) ? input.endDate : null,
        categoryId: input.categoryId ?? null,
        accountId: input.accountId,
        status: input.status ?? existing.status,
        trialEndsOn:
          input.trialEndsOn && isValidIsoDate(input.trialEndsOn) ? input.trialEndsOn : null,
        cancelByDate:
          input.cancelByDate && isValidIsoDate(input.cancelByDate) ? input.cancelByDate : null,
        remindDaysBefore: input.remindDaysBefore ?? null,
        autoPost: Boolean(input.autoPost),
        notes: input.notes?.trim() || null,
        updatedAt: now
      })
      .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
      .run();
  });
  tx();

  return true;
}

export function deleteRecurringRule(
  handle: DatabaseHandle,
  ownerId: string,
  ruleId: string
): boolean {
  const res = handle.db
    .update(recurringRules)
    .set({ deletedAt: Date.now(), isMainPayday: false, updatedAt: Date.now() })
    .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export function cancelRecurringRule(
  handle: DatabaseHandle,
  ownerId: string,
  ruleId: string
): boolean {
  const res = handle.db
    .update(recurringRules)
    .set({ status: 'cancelled', isMainPayday: false, updatedAt: Date.now() })
    .where(and(eq(recurringRules.id, ruleId), eq(recurringRules.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export function listPriceHistory(handle: DatabaseHandle, ownerId: string, ruleId: string) {
  return handle.db
    .select()
    .from(recurringPriceHistory)
    .where(
      and(
        eq(recurringPriceHistory.ownerId, ownerId),
        eq(recurringPriceHistory.recurringRuleId, ruleId)
      )
    )
    .orderBy(desc(recurringPriceHistory.effectiveDate), desc(recurringPriceHistory.createdAt))
    .all();
}

export function acknowledgePriceChange(
  handle: DatabaseHandle,
  ownerId: string,
  historyId: string
): void {
  handle.db
    .update(recurringPriceHistory)
    .set({ acknowledgedAt: Date.now() })
    .where(and(eq(recurringPriceHistory.id, historyId), eq(recurringPriceHistory.ownerId, ownerId)))
    .run();
}

export function setOccurrenceOverride(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    recurringRuleId: string;
    originalDueDate: string;
    action: 'skip' | 'reschedule';
    rescheduledDate?: string | null;
    note?: string | null;
  }
): void {
  if (!isValidIsoDate(input.originalDueDate)) {
    throw new RangeError('Invalid originalDueDate');
  }
  if (
    input.action === 'reschedule' &&
    (!input.rescheduledDate || !isValidIsoDate(input.rescheduledDate))
  ) {
    throw new RangeError('Invalid rescheduledDate');
  }

  const rule = handle.db
    .select({ id: recurringRules.id })
    .from(recurringRules)
    .where(and(eq(recurringRules.id, input.recurringRuleId), eq(recurringRules.ownerId, ownerId)))
    .get();
  if (!rule) throw new Error('RULE_NOT_FOUND');

  handle.sqlite
    .prepare(
      `INSERT INTO recurring_occurrence_overrides (
         id, owner_id, recurring_rule_id, original_due_date, action, rescheduled_date, note, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_id, recurring_rule_id, original_due_date) DO UPDATE SET
         action = excluded.action,
         rescheduled_date = excluded.rescheduled_date,
         note = excluded.note`
    )
    .run(
      randomUUID(),
      ownerId,
      input.recurringRuleId,
      input.originalDueDate,
      input.action,
      input.action === 'reschedule' ? input.rescheduledDate! : null,
      input.note?.trim() || null,
      Date.now()
    );
}

/**
 * Marks a recurring occurrence as paid by creating a linked transaction.
 * Because (owner_id, recurring_rule_id, recurring_due_date) is UNIQUE among active
 * transactions, a bill can NEVER be double-counted or double-paid.
 */
export function markOccurrencePaid(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    ruleId: string;
    originalDueDate: string;
    paidDate: string;
    actualAmountCents?: number;
  }
): { transactionId: string; alreadyPaid: boolean } {
  if (!isValidIsoDate(input.originalDueDate) || !isValidIsoDate(input.paidDate)) {
    throw new RangeError('Invalid dates');
  }

  const existing = handle.db
    .select({ id: transactions.id })
    .from(transactions)
    .where(
      and(
        eq(transactions.ownerId, ownerId),
        eq(transactions.recurringRuleId, input.ruleId),
        eq(transactions.recurringDueDate, input.originalDueDate),
        isNull(transactions.deletedAt)
      )
    )
    .get();

  if (existing) {
    return { transactionId: existing.id, alreadyPaid: true };
  }

  const rule = handle.db
    .select()
    .from(recurringRules)
    .where(and(eq(recurringRules.id, input.ruleId), eq(recurringRules.ownerId, ownerId)))
    .get();

  if (!rule) throw new Error('RULE_NOT_FOUND');

  const amount = input.actualAmountCents ?? rule.amountCents;
  assertIntegerCents(amount, 'amountCents');
  if (amount <= 0) throw new RangeError('amount must be positive');

  const txType = rule.kind === 'income' ? 'income' : 'expense';
  const signedAmountCents = txType === 'income' ? amount : -amount;
  const txId = randomUUID();
  const now = Date.now();

  handle.db
    .insert(transactions)
    .values({
      id: txId,
      ownerId,
      type: txType,
      signedAmountCents,
      date: input.paidDate,
      description: rule.name,
      categoryId: rule.categoryId,
      accountId: rule.accountId,
      recurringRuleId: rule.id,
      recurringDueDate: input.originalDueDate,
      createdAt: now,
      updatedAt: now
    })
    .run();

  return { transactionId: txId, alreadyPaid: false };
}

export function listOccurrencesInRange(
  handle: DatabaseHandle,
  ownerId: string,
  fromDate: string,
  toDate: string,
  today: string
): RecurringOccurrence[] {
  const specs = listRecurringRuleSpecs(handle, ownerId);
  const overrides = listOverrides(handle, ownerId);
  const paidMap = getPaidOccurrenceMap(handle, ownerId, addDays(fromDate, -45), addDays(toDate, 45));

  const all: RecurringOccurrence[] = [];
  for (const rule of specs) {
    all.push(...generateRuleOccurrences(rule, fromDate, toDate, today, overrides, paidMap));
  }
  return all.sort(
    (a, b) =>
      a.effectiveDueDate.localeCompare(b.effectiveDueDate) || a.ruleName.localeCompare(b.ruleName)
  );
}

/**
 * Returns unpaid non-income bills/subscriptions eligible for reminders:
 * effectiveDueDate >= rule.trackFromDate AND effectiveDueDate <= today + remindBeforeDays.
 * Past occurrences before trackFromDate never trigger reminders; earlier trackFromDate values
 * (for bills the user really owes) DO trigger overdue reminders until paid or skipped.
 */
export function listDueBillReminders(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  remindBeforeDays: number
): RecurringOccurrence[] {
  const specs = listRecurringRuleSpecs(handle, ownerId).filter((r) => r.kind !== 'income');
  if (specs.length === 0) return [];

  const horizon = addDays(today, Math.max(0, remindBeforeDays));
  const overrides = listOverrides(handle, ownerId);
  const paidMap = getPaidOccurrenceMap(handle, ownerId);

  const due: RecurringOccurrence[] = [];
  for (const rule of specs) {
    if (rule.trackFromDate > horizon) continue;
    const occs = generateRuleOccurrences(
      rule,
      rule.trackFromDate,
      horizon,
      today,
      overrides,
      paidMap
    );
    for (const occ of occs) {
      if (!occ.isPaid) {
        due.push(occ);
      }
    }
  }
  return due.sort(
    (a, b) =>
      a.effectiveDueDate.localeCompare(b.effectiveDueDate) || a.ruleName.localeCompare(b.ruleName)
  );
}

export function getOwnerPaydayWindow(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): PaydayWindow {
  const specs = listRecurringRuleSpecs(handle, ownerId);
  const overrides = listOverrides(handle, ownerId);
  return resolvePaydayWindow(specs, today, overrides);
}

export function findBillMatchForExpense(
  handle: DatabaseHandle,
  ownerId: string,
  expense: { description: string; amountCents: number; date: string },
  today: string
): UnpaidBillMatch | null {
  const occs = listOccurrencesInRange(
    handle,
    ownerId,
    addDays(expense.date, -14),
    addDays(expense.date, 14),
    today
  );
  return findMatchingUnpaidBill(expense, occs);
}

/**
 * Posts due occurrences for rules with `auto_post = true` (off by default).
 * Safe to run repeatedly — idempotent via unique paid occurrence check.
 */
export function runAutoPostForOwner(
  handle: DatabaseHandle,
  ownerId: string,
  today: string
): number {
  const specs = listRecurringRuleSpecs(handle, ownerId).filter((r) => r.autoPost);
  if (specs.length === 0) return 0;

  const overrides = listOverrides(handle, ownerId);
  const lookback = addDays(today, -31);
  const paidMap = getPaidOccurrenceMap(handle, ownerId, addDays(lookback, -45), addDays(today, 45));

  let posted = 0;
  for (const rule of specs) {
    const due = generateRuleOccurrences(rule, lookback, today, today, overrides, paidMap);
    for (const occ of due) {
      if (!occ.isPaid) {
        const res = markOccurrencePaid(handle, ownerId, {
          ruleId: occ.ruleId,
          originalDueDate: occ.originalDueDate,
          paidDate: occ.effectiveDueDate
        });
        if (!res.alreadyPaid) posted += 1;
      }
    }
  }
  return posted;
}
