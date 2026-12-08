import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { setOccurrenceOverride } from '#lib/server/queries/recurring';
import type { RequestHandler } from './$types';

const OverrideSchema = z.object({
  originalDueDate: z.string().refine(isValidIsoDate),
  action: z.enum(['skip', 'reschedule']),
  rescheduledDate: z.string().refine(isValidIsoDate).nullable().optional(),
  note: z.string().max(200).nullable().optional()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = OverrideSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid override request.' }, { status: 400 });
  }

  try {
    setOccurrenceOverride(getDbHandle(), ownerId, {
      recurringRuleId: params.id,
      originalDueDate: parsed.data.originalDueDate,
      action: parsed.data.action,
      rescheduledDate: parsed.data.rescheduledDate ?? null,
      note: parsed.data.note ?? null
    });
    return json({ ok: true });
  } catch {
    return json({ error: 'Could not update occurrence.' }, { status: 400 });
  }
};
