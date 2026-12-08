import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { findBillMatchForExpense } from '#lib/server/queries/recurring';
import type { RequestHandler } from './$types';

const MatchSchema = z.object({
  description: z.string().max(200),
  amountCents: z.number().int().positive(),
  date: z.string().refine(isValidIsoDate)
});

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ match: null });
  }
  const parsed = MatchSchema.safeParse(body);
  if (!parsed.success) return json({ match: null });

  const today = todayInTimezone(locals.settings.timezone);
  const match = findBillMatchForExpense(getDbHandle(), ownerId, parsed.data, today);
  return json({ match });
};
