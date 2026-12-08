import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DebtDirection, DebtSnapshot } from '#lib/domain/debts';
import type { DatabaseHandle } from '../db';
import { debtPayments, debts, transactions } from '../db/schema';

export interface DebtPaymentRecord {
  id: string;
  debtId: string;
  amountCents: number;
  date: string;
  linkedTransactionId: string | null;
  note: string | null;
  createdAt: number;
}

export interface DebtWithPayments extends DebtSnapshot {
  remainingCents: number;
  note: string | null;
  createdAt: number;
  updatedAt: number;
  payments: DebtPaymentRecord[];
}

export function listDebtSnapshots(handle: DatabaseHandle, ownerId: string): DebtSnapshot[] {
  return handle.db
    .select({
      id: debts.id,
      direction: debts.direction,
      personName: debts.personName,
      amountCents: debts.amountCents,
      paidCents: debts.paidCents,
      dueDate: debts.dueDate,
      linkedRecurringRuleId: debts.linkedRecurringRuleId,
      settledAt: debts.settledAt
    })
    .from(debts)
    .where(eq(debts.ownerId, ownerId))
    .all();
}

export function listDebtsWithPayments(handle: DatabaseHandle, ownerId: string): DebtWithPayments[] {
  const rows = handle.db
    .select()
    .from(debts)
    .where(eq(debts.ownerId, ownerId))
    .orderBy(desc(debts.createdAt))
    .all();

  const paymentRows = handle.db
    .select()
    .from(debtPayments)
    .where(eq(debtPayments.ownerId, ownerId))
    .orderBy(desc(debtPayments.date), desc(debtPayments.createdAt))
    .all();

  const byDebt = new Map<string, DebtPaymentRecord[]>();
  for (const p of paymentRows) {
    const arr = byDebt.get(p.debtId) ?? [];
    arr.push({
      id: p.id,
      debtId: p.debtId,
      amountCents: p.amountCents,
      date: p.date,
      linkedTransactionId: p.linkedTransactionId,
      note: p.note,
      createdAt: p.createdAt
    });
    byDebt.set(p.debtId, arr);
  }

  return rows.map((d) => ({
    id: d.id,
    direction: d.direction,
    personName: d.personName,
    amountCents: d.amountCents,
    paidCents: d.paidCents,
    remainingCents: Math.max(0, d.amountCents - d.paidCents),
    dueDate: d.dueDate,
    linkedRecurringRuleId: d.linkedRecurringRuleId,
    note: d.note,
    settledAt: d.settledAt,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    payments: byDebt.get(d.id) ?? []
  }));
}

export function createDebt(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    direction: DebtDirection;
    personName: string;
    amountCents: number;
    dueDate?: string | null;
    linkedRecurringRuleId?: string | null;
    note?: string | null;
  }
): string {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Amount must be greater than zero.');
  }
  const personName = input.personName.trim();
  if (!personName) throw new Error('Person name is required.');

  const id = randomUUID();
  const now = Date.now();
  handle.db
    .insert(debts)
    .values({
      id,
      ownerId,
      direction: input.direction,
      personName,
      amountCents: input.amountCents,
      paidCents: 0,
      dueDate: input.dueDate || null,
      linkedRecurringRuleId: input.linkedRecurringRuleId || null,
      note: input.note?.trim() || null,
      settledAt: null,
      createdAt: now,
      updatedAt: now
    })
    .run();
  return id;
}

/**
 * Records a partial or full payment on a debt.
 * Optionally creates a matching income (if `owed_to_me`) or expense (if `i_owe`) transaction
 * in the chosen account in the same SQLite transaction.
 */
export function recordDebtPayment(
  handle: DatabaseHandle,
  ownerId: string,
  debtId: string,
  input: {
    amountCents: number;
    date: string;
    note?: string | null;
    accountId?: string | null;
    createTransaction?: boolean;
  }
): { paymentId: string; settled: boolean; linkedTransactionId: string | null } {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  return handle.sqlite.transaction(() => {
    const debt = handle.db
      .select()
      .from(debts)
      .where(and(eq(debts.id, debtId), eq(debts.ownerId, ownerId)))
      .get();
    if (!debt) throw new Error('Entry not found.');
    if (debt.settledAt !== null) throw new Error('Already settled.');

    const remaining = debt.amountCents - debt.paidCents;
    if (input.amountCents > remaining) {
      throw new Error('Payment exceeds the remaining balance.');
    }

    const now = Date.now();
    let linkedTransactionId: string | null = null;

    if (input.createTransaction && input.accountId) {
      linkedTransactionId = randomUUID();
      const isIncome = debt.direction === 'owed_to_me';
      handle.db
        .insert(transactions)
        .values({
          id: linkedTransactionId,
          ownerId,
          type: isIncome ? 'income' : 'expense',
          signedAmountCents: isIncome ? input.amountCents : -input.amountCents,
          date: input.date,
          description: isIncome
            ? `${debt.personName} paid back`
            : `Paid ${debt.personName}`,
          accountId: input.accountId,
          categoryId: null,
          notes: input.note?.trim() || debt.note || null,
          createdAt: now,
          updatedAt: now
        })
        .run();
    }

    const paymentId = randomUUID();
    handle.db
      .insert(debtPayments)
      .values({
        id: paymentId,
        ownerId,
        debtId,
        amountCents: input.amountCents,
        date: input.date,
        linkedTransactionId,
        note: input.note?.trim() || null,
        createdAt: now
      })
      .run();

    const newPaidCents = debt.paidCents + input.amountCents;
    const settled = newPaidCents >= debt.amountCents;

    handle.db
      .update(debts)
      .set({
        paidCents: newPaidCents,
        settledAt: settled ? now : null,
        updatedAt: now
      })
      .where(and(eq(debts.id, debtId), eq(debts.ownerId, ownerId)))
      .run();

    return { paymentId, settled, linkedTransactionId };
  })();
}

export function deleteDebt(handle: DatabaseHandle, ownerId: string, debtId: string): boolean {
  const res = handle.db
    .delete(debts)
    .where(and(eq(debts.id, debtId), eq(debts.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}
