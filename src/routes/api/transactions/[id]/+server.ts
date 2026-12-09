import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { softDeleteTransaction, updateTransaction } from '#lib/server/queries/transactions';
import type { RequestHandler } from './$types';

const UpdateTxSchema = z.object({
  type: z.enum(['expense', 'income']),
  amountCents: z.number().int().positive(),
  date: z.string().refine(isValidIsoDate, 'Invalid date'),
  description: z.string().trim().min(1).max(200),
  categoryId: z.string().nullable(),
  accountId: z.string().min(1),
  notes: z.string().max(500).nullable().optional(),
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
});

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = UpdateTxSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid transaction update.' },
      { status: 400 }
    );
  }

  const handle = getDbHandle();
  try {
    const ok = updateTransaction(handle, ownerId, params.id, parsed.data);
    if (!ok) return json({ error: 'Transaction not found.' }, { status: 404 });
    return json({ ok: true });
  } catch {
    return json({ error: 'Could not update transaction.' }, { status: 400 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const ok = softDeleteTransaction(handle, ownerId, params.id);
  if (!ok) {
    return json({ error: 'Transaction not found.' }, { status: 404 });
  }
  return json({ ok: true, id: params.id });
};
