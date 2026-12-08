import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidIsoDate } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { transactions } from '#lib/server/db/schema';
import { createRecurringRule } from '#lib/server/queries/recurring';
import {
  createTransaction,
  getQuickEntrySuggestions,
  listTransactionsPage,
  lookupLastCategoryForDescription
} from '#lib/server/queries/transactions';
import type { RequestHandler } from './$types';

const CreateTxSchema = z
  .object({
    type: z.enum(['expense', 'income', 'transfer', 'adjustment']),
    amountCents: z.number().int().positive().optional(),
    signedAmountCents: z.number().int().refine((n) => n !== 0, 'Adjustment cannot be zero').optional(),
    date: z.string().refine(isValidIsoDate, 'Invalid date'),
    description: z.string().trim().min(1, 'Enter a description.').max(200),
    categoryId: z.string().nullable().optional(),
    accountId: z.string().min(1, 'Select an account.'),
    toAccountId: z.string().nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
    clientId: z.string().max(128).nullable().optional(),
    recurringRuleId: z.string().nullable().optional(),
    recurringDueDate: z.string().refine(isValidIsoDate).nullable().optional(),
    repeatMonthly: z.boolean().optional(),
    splits: z
      .array(
        z.object({
          categoryId: z.string().nullable(),
          amountCents: z.number().int().positive(),
          note: z.string().max(200).nullable().optional()
        })
      )
      .min(2)
      .max(20)
      .nullable()
      .optional()
  })
  .refine(
    (d) =>
      d.type === 'adjustment'
        ? typeof d.signedAmountCents === 'number' && d.signedAmountCents !== 0
        : typeof d.amountCents === 'number' && d.amountCents > 0,
    'Provide a valid amount.'
  );

export const GET: RequestHandler = ({ locals, url }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();

  const mode = url.searchParams.get('mode');
  if (mode === 'suggestions') {
    const suggestions = getQuickEntrySuggestions(handle, ownerId, 40);
    return json({ suggestions });
  }

  if (mode === 'autocat') {
    const name = url.searchParams.get('name') ?? '';
    const txType = url.searchParams.get('type') === 'income' ? 'income' : 'expense';
    const match = lookupLastCategoryForDescription(handle, ownerId, name, txType);
    return json({ match });
  }

  const typeParam = url.searchParams.get('type') ?? 'all';
  const type =
    typeParam === 'income' ||
    typeParam === 'expense' ||
    typeParam === 'transfer' ||
    typeParam === 'adjustment'
      ? typeParam
      : 'all';

  const cursorDate = url.searchParams.get('cursorDate');
  const cursorId = url.searchParams.get('cursorId');
  const cursor = cursorDate && cursorId ? { date: cursorDate, id: cursorId } : null;

  const limitRaw = Number.parseInt(url.searchParams.get('limit') ?? '50', 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, limitRaw)) : 50;

  const page = listTransactionsPage(handle, ownerId, {
    type,
    categoryId: url.searchParams.get('categoryId') || null,
    accountId: url.searchParams.get('accountId') || null,
    month: url.searchParams.get('month') || null,
    q: url.searchParams.get('q') || null,
    cursor,
    limit
  });

  return json(page);
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = CreateTxSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid transaction data.' },
      { status: 400 }
    );
  }

  const handle = getDbHandle();
  try {
    // Check idempotency BEFORE creating any side-effect recurring rule
    if (parsed.data.clientId) {
      const existing = handle.db
        .select({ id: transactions.id })
        .from(transactions)
        .where(
          and(eq(transactions.ownerId, ownerId), eq(transactions.clientId, parsed.data.clientId))
        )
        .get();
      if (existing) {
        return json({ ok: true, id: existing.id, deduplicated: true }, { status: 200 });
      }
    }

    let recurringRuleId = parsed.data.recurringRuleId ?? null;
    let recurringDueDate = parsed.data.recurringDueDate ?? null;

    if (
      parsed.data.repeatMonthly &&
      !recurringRuleId &&
      parsed.data.type !== 'transfer' &&
      parsed.data.type !== 'adjustment' &&
      parsed.data.amountCents
    ) {
      recurringRuleId = createRecurringRule(handle, ownerId, {
        name: parsed.data.description,
        kind: parsed.data.type === 'income' ? 'income' : 'bill',
        amountCents: parsed.data.amountCents,
        frequency: 'monthly',
        anchorDate: parsed.data.date,
        trackFromDate: parsed.data.date,
        accountId: parsed.data.accountId,
        categoryId: parsed.data.categoryId ?? null
      });
      recurringDueDate = parsed.data.date;
    }

    const result = createTransaction(handle, ownerId, {
      ...parsed.data,
      recurringRuleId,
      recurringDueDate,
      splits: parsed.data.splits ?? null
    });
    return json(
      { ok: true, id: result.id, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 }
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'ACCOUNT_NOT_FOUND' || code === 'CATEGORY_NOT_FOUND') {
      return json({ error: 'Selected account or category was not found.' }, { status: 400 });
    }
    if (code === 'INVALID_TRANSFER_ACCOUNT') {
      return json({ error: 'Pick two different accounts for a transfer.' }, { status: 400 });
    }
    return json({ error: 'Could not save transaction.' }, { status: 500 });
  }
};
