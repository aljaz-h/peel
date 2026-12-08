import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { deleteDebt, recordDebtPayment } from '#lib/server/queries/debts';
import type { RequestHandler } from './$types';

const PaymentSchema = z.object({
  amountCents: z.number().int().positive('Payment amount must be greater than zero.'),
  date: z.string().refine(isValidIsoDate, 'Invalid date').optional(),
  note: z.string().max(300).nullable().optional(),
  accountId: z.string().nullable().optional(),
  createTransaction: z.boolean().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = PaymentSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid payment.' },
      { status: 400 }
    );
  }

  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);
  try {
    const res = recordDebtPayment(handle, ownerId, params.id, {
      amountCents: parsed.data.amountCents,
      date: parsed.data.date ?? today,
      note: parsed.data.note ?? null,
      accountId: parsed.data.accountId ?? null,
      createTransaction: parsed.data.createTransaction ?? false
    });
    return json({ ok: true, ...res });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Could not record payment.' },
      { status: 400 }
    );
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const deleted = deleteDebt(handle, ownerId, params.id);
  if (!deleted) {
    return json({ error: 'Entry not found.' }, { status: 404 });
  }
  return json({ ok: true });
};
