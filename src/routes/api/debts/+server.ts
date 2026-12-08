import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { createDebt, listDebtsWithPayments } from '#lib/server/queries/debts';
import type { RequestHandler } from './$types';

const CreateDebtSchema = z.object({
  direction: z.enum(['owed_to_me', 'i_owe']),
  personName: z.string().trim().min(1, 'Enter a person name.').max(160),
  amountCents: z.number().int().positive('Amount must be greater than zero.'),
  dueDate: z.string().refine(isValidIsoDate, 'Invalid due date').nullable().optional(),
  linkedRecurringRuleId: z.string().nullable().optional(),
  note: z.string().max(400).nullable().optional()
});

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  return json({ debts: listDebtsWithPayments(handle, ownerId) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = CreateDebtSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid debt entry.' },
      { status: 400 }
    );
  }

  const handle = getDbHandle();
  try {
    const id = createDebt(handle, ownerId, parsed.data);
    return json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Could not save entry.' },
      { status: 400 }
    );
  }
};
