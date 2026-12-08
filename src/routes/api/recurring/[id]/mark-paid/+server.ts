import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { markOccurrencePaid } from '#lib/server/queries/recurring';
import type { RequestHandler } from './$types';

const MarkPaidSchema = z.object({
  originalDueDate: z.string().refine(isValidIsoDate, 'Invalid due date'),
  paidDate: z.string().refine(isValidIsoDate, 'Invalid paid date').optional(),
  actualAmountCents: z.number().int().positive().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = MarkPaidSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
  }

  const today = todayInTimezone(locals.settings.timezone);
  try {
    const res = markOccurrencePaid(getDbHandle(), ownerId, {
      ruleId: params.id,
      originalDueDate: parsed.data.originalDueDate,
      paidDate: parsed.data.paidDate ?? today,
      actualAmountCents: parsed.data.actualAmountCents
    });
    return json({ ok: true, ...res });
  } catch {
    return json({ error: 'Could not mark bill paid.' }, { status: 400 });
  }
};
