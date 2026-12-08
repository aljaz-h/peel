import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import {
  getWeeklyCheckinData,
  markWeeklyCheckinDone,
  updateCheckinAndFunSettings
} from '#lib/server/queries/checkins';
import type { RequestHandler } from './$types';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('complete') }),
  z.object({ action: z.literal('skip') }),
  z.object({
    action: z.literal('settings'),
    weeklyCheckinEnabled: z.boolean().optional(),
    showNoSpendStreaks: z.boolean().optional()
  })
]);

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const handle = getDbHandle();
  return json(getWeeklyCheckinData(handle, ownerId, today));
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid check-in request.' }, { status: 400 });
  }

  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);

  if (parsed.data.action === 'complete' || parsed.data.action === 'skip') {
    const weekKey = markWeeklyCheckinDone(handle, ownerId, today);
    return json({ ok: true, weekKey });
  }

  updateCheckinAndFunSettings(handle, ownerId, {
    weeklyCheckinEnabled: parsed.data.weeklyCheckinEnabled,
    showNoSpendStreaks: parsed.data.showNoSpendStreaks
  });
  return json({ ok: true });
};
