import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { isValidIsoDate } from '#lib/domain/dates';
import { assertIntegerCents } from '#lib/domain/money';
import type { GoalSnapshot } from '#lib/domain/safe-to-spend';
import type { DatabaseHandle } from '../db';
import { accounts, goalContributions, goals, transactions } from '../db/schema';
import { emitNotificationEvent } from '../notifications/center';

export interface GoalWithDetails extends GoalSnapshot {
  accountName: string;
  targetDate: string | null;
  contributionDay: number | null;
  sortOrder: number;
  completedAt: number | null;
  percent: number;
}

export function listGoalsWithDetails(
  handle: DatabaseHandle,
  ownerId: string,
  cycleStartDate: string
): GoalWithDetails[] {
  const rows = handle.sqlite
    .prepare(
      `SELECT
         g.id,
         g.name,
         g.account_id AS accountId,
         a.name AS accountName,
         a.is_spendable AS accountIsSpendable,
         g.target_cents AS targetCents,
         g.saved_cents AS savedCents,
         g.monthly_contribution_cents AS monthlyContributionCents,
         g.contribution_day AS contributionDay,
         g.target_date AS targetDate,
         g.sort_order AS sortOrder,
         g.completed_at AS completedAt,
         COALESCE(
           (SELECT SUM(CASE WHEN gc.amount_cents > 0 THEN gc.amount_cents ELSE 0 END)
            FROM goal_contributions gc
            WHERE gc.owner_id = g.owner_id
              AND gc.goal_id = g.id
              AND gc.date >= ?),
           0
         ) AS contributedThisCycleCents
       FROM goals g
       JOIN accounts a ON a.id = g.account_id
       WHERE g.owner_id = ? AND g.deleted_at IS NULL
       ORDER BY g.sort_order ASC, g.created_at ASC`
    )
    .all(cycleStartDate, ownerId) as Array<{
    id: string;
    name: string;
    accountId: string;
    accountName: string;
    accountIsSpendable: number;
    targetCents: number;
    savedCents: number;
    monthlyContributionCents: number;
    contributionDay: number | null;
    targetDate: string | null;
    sortOrder: number;
    completedAt: number | null;
    contributedThisCycleCents: number;
  }>;

  return rows.map((r) => ({
    ...r,
    accountIsSpendable: Boolean(r.accountIsSpendable),
    percent: r.targetCents > 0 ? Math.min(100, Math.round((r.savedCents / r.targetCents) * 100)) : 0
  }));
}

export interface CreateGoalInput {
  name: string;
  accountId: string;
  targetCents: number;
  monthlyContributionCents: number;
  targetDate?: string | null;
  initialSavedCents?: number;
  initialDate?: string;
}

export function createGoal(
  handle: DatabaseHandle,
  ownerId: string,
  input: CreateGoalInput
): string {
  assertIntegerCents(input.targetCents, 'targetCents');
  assertIntegerCents(input.monthlyContributionCents, 'monthlyContributionCents');
  if (input.targetCents <= 0 || input.monthlyContributionCents < 0) {
    throw new RangeError('Invalid goal amounts');
  }

  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) throw new Error('ACCOUNT_NOT_FOUND');

  const id = randomUUID();
  const now = Date.now();
  const initialSaved = input.initialSavedCents ?? 0;
  assertIntegerCents(initialSaved, 'initialSavedCents');
  if (initialSaved < 0) throw new RangeError('initialSavedCents cannot be negative');

  const tx = handle.sqlite.transaction(() => {
    const maxOrder = handle.db
      .select({ max: sql<number>`COALESCE(MAX(${goals.sortOrder}), -1)` })
      .from(goals)
      .where(eq(goals.ownerId, ownerId))
      .get();

    handle.db
      .insert(goals)
      .values({
        id,
        ownerId,
        name: input.name.trim(),
        accountId: input.accountId,
        targetCents: input.targetCents,
        savedCents: initialSaved,
        monthlyContributionCents: input.monthlyContributionCents,
        targetDate: input.targetDate && isValidIsoDate(input.targetDate) ? input.targetDate : null,
        sortOrder: (maxOrder?.max ?? -1) + 1,
        completedAt: initialSaved >= input.targetCents ? now : null,
        createdAt: now,
        updatedAt: now
      })
      .run();

    if (initialSaved > 0) {
      handle.db
        .insert(goalContributions)
        .values({
          id: randomUUID(),
          ownerId,
          goalId: id,
          amountCents: initialSaved,
          linkedTransactionId: null,
          date: input.initialDate && isValidIsoDate(input.initialDate) ? input.initialDate : '2026-01-01',
          note: 'Starting amount',
          createdAt: now
        })
        .run();
    }
  });
  tx();

  return id;
}

export function updateGoal(
  handle: DatabaseHandle,
  ownerId: string,
  goalId: string,
  input: {
    name: string;
    accountId: string;
    targetCents: number;
    monthlyContributionCents: number;
    targetDate?: string | null;
  }
): boolean {
  assertIntegerCents(input.targetCents, 'targetCents');
  assertIntegerCents(input.monthlyContributionCents, 'monthlyContributionCents');
  if (input.targetCents <= 0 || input.monthlyContributionCents < 0) {
    throw new RangeError('Invalid goal update');
  }

  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, input.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) throw new Error('ACCOUNT_NOT_FOUND');

  const existing = handle.db
    .select({ savedCents: goals.savedCents, completedAt: goals.completedAt })
    .from(goals)
    .where(and(eq(goals.id, goalId), eq(goals.ownerId, ownerId)))
    .get();
  if (!existing) return false;

  const now = Date.now();
  const completedAt =
    existing.savedCents >= input.targetCents ? (existing.completedAt ?? now) : null;

  handle.db
    .update(goals)
    .set({
      name: input.name.trim(),
      accountId: input.accountId,
      targetCents: input.targetCents,
      monthlyContributionCents: input.monthlyContributionCents,
      targetDate: input.targetDate && isValidIsoDate(input.targetDate) ? input.targetDate : null,
      completedAt,
      updatedAt: now
    })
    .where(and(eq(goals.id, goalId), eq(goals.ownerId, ownerId)))
    .run();

  return true;
}

/**
 * Adds a deposit (>0) or withdrawal (<0) to a goal and updates `goals.saved_cents`
 * atomically in the exact same SQLite transaction so `saved_cents` NEVER drifts
 * from `SUM(goal_contributions.amount_cents)`.
 *
 * - Spendable-linked account: virtual envelope reservation (no transfer needed).
 * - Non-spendable-linked account: records an atomic 2-leg transfer between a spendable
 *   account and the goal's non-spendable account so it is not double-deducted.
 */
export function recordGoalContribution(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    goalId: string;
    signedAmountCents: number; // >0 deposit, <0 withdrawal
    date: string;
    sourceAccountId?: string | null; // spendable account for transfer if goal is non-spendable
    note?: string | null;
  }
): { newSavedCents: number; justCompleted: boolean; linkedTransactionId: string | null } {
  assertIntegerCents(input.signedAmountCents, 'signedAmountCents');
  if (input.signedAmountCents === 0 || !isValidIsoDate(input.date)) {
    throw new RangeError('Invalid contribution amount or date');
  }

  let result = { newSavedCents: 0, justCompleted: false, linkedTransactionId: null as string | null };

  const tx = handle.sqlite.transaction(() => {
    const goal = handle.db
      .select()
      .from(goals)
      .where(and(eq(goals.id, input.goalId), eq(goals.ownerId, ownerId)))
      .get();
    if (!goal || goal.deletedAt !== null) {
      throw new Error('GOAL_NOT_FOUND');
    }

    const goalAcct = handle.db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, goal.accountId), eq(accounts.ownerId, ownerId)))
      .get();
    if (!goalAcct) throw new Error('ACCOUNT_NOT_FOUND');

    // Compute current truth from goal_contributions
    const sumRow = handle.sqlite
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM goal_contributions
         WHERE owner_id = ? AND goal_id = ?`
      )
      .get(ownerId, goal.id) as { total: number };

    const nextTotal = (sumRow?.total ?? 0) + input.signedAmountCents;
    if (nextTotal < 0) {
      throw new Error('INSUFFICIENT_GOAL_BALANCE');
    }

    const now = Date.now();
    let linkedTransactionId: string | null = null;

    // Non-spendable goal account: record a real transfer to/from a spendable account
    if (!goalAcct.isSpendable) {
      let spendableAcctId = input.sourceAccountId ?? null;
      if (!spendableAcctId) {
        const fallback = handle.sqlite
          .prepare(
            `SELECT id FROM accounts
             WHERE owner_id = ? AND archived_at IS NULL AND is_spendable = 1
             ORDER BY sort_order ASC LIMIT 1`
          )
          .get(ownerId) as { id: string } | undefined;
        spendableAcctId = fallback?.id ?? null;
      }

      if (spendableAcctId && spendableAcctId !== goalAcct.id) {
        const groupId = randomUUID();
        const outId = randomUUID();
        const inId = randomUUID();
        const absAmount = Math.abs(input.signedAmountCents);
        const isDeposit = input.signedAmountCents > 0;
        const fromId = isDeposit ? spendableAcctId : goalAcct.id;
        const toId = isDeposit ? goalAcct.id : spendableAcctId;
        const desc = isDeposit ? `Goal: ${goal.name}` : `Withdraw from ${goal.name}`;

        handle.db
          .insert(transactions)
          .values([
            {
              id: outId,
              ownerId,
              type: 'transfer',
              signedAmountCents: -absAmount,
              transferGroupId: groupId,
              date: input.date,
              description: desc,
              categoryId: null,
              accountId: fromId,
              notes: input.note?.trim() || null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: inId,
              ownerId,
              type: 'transfer',
              signedAmountCents: absAmount,
              transferGroupId: groupId,
              date: input.date,
              description: desc,
              categoryId: null,
              accountId: toId,
              notes: input.note?.trim() || null,
              createdAt: now,
              updatedAt: now
            }
          ])
          .run();

        linkedTransactionId = outId;
      }
    }

    handle.db
      .insert(goalContributions)
      .values({
        id: randomUUID(),
        ownerId,
        goalId: goal.id,
        amountCents: input.signedAmountCents,
        linkedTransactionId,
        date: input.date,
        note: input.note?.trim() || null,
        createdAt: now
      })
      .run();

    // Recompute directly from ledger so saved_cents and goal_contributions can never drift
    const verified = handle.sqlite
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM goal_contributions
         WHERE owner_id = ? AND goal_id = ?`
      )
      .get(ownerId, goal.id) as { total: number };

    const newSavedCents = verified.total;
    const wasCompleted = goal.savedCents >= goal.targetCents;
    const isNowCompleted = newSavedCents >= goal.targetCents;
    const justCompleted = !wasCompleted && isNowCompleted;

    handle.db
      .update(goals)
      .set({
        savedCents: newSavedCents,
        completedAt: isNowCompleted ? (goal.completedAt ?? now) : null,
        updatedAt: now
      })
      .where(and(eq(goals.id, goal.id), eq(goals.ownerId, ownerId)))
      .run();

    result = { newSavedCents, justCompleted, linkedTransactionId };
  });

  tx();
  if (result.justCompleted) {
    const gRow = handle.db
      .select({ name: goals.name })
      .from(goals)
      .where(and(eq(goals.id, input.goalId), eq(goals.ownerId, ownerId)))
      .get();
    void emitNotificationEvent(handle, ownerId, {
      eventType: 'goal_reached',
      title: `Goal reached: ${gRow?.name ?? 'Savings goal'}`,
      body: 'You hit 100% of your savings goal.',
      url: '/goals',
      dedupeKey: `goal_reached:${input.goalId}`
    });
  }
  return result;
}

export function deleteGoal(handle: DatabaseHandle, ownerId: string, goalId: string): boolean {
  const res = handle.db
    .update(goals)
    .set({ deletedAt: Date.now(), updatedAt: Date.now() })
    .where(and(eq(goals.id, goalId), eq(goals.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export function reorderGoals(
  handle: DatabaseHandle,
  ownerId: string,
  orderedIds: readonly string[]
): void {
  const stmt = handle.sqlite.prepare(
    `UPDATE goals SET sort_order = ?, updated_at = ? WHERE id = ? AND owner_id = ?`
  );
  const now = Date.now();
  const tx = handle.sqlite.transaction((ids: readonly string[]) => {
    ids.forEach((id, idx) => stmt.run(idx, now, id, ownerId));
  });
  tx(orderedIds);
}
