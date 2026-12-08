import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { setRuleCushionEnabled } from '#lib/server/queries/planning';
import type { RequestHandler } from './$types';

const Schema = z.object({
  enabled: z.boolean()
});

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid payload' }, { status: 400 });
  }

  const today = todayInTimezone(locals.settings.timezone);
  const ok = setRuleCushionEnabled(
    getDbHandle(),
    locals.user!.id,
    params.id,
    parsed.data.enabled,
    today
  );
  if (!ok) {
    return json({ error: 'Bill cushion is only available for quarterly or yearly bills.' }, { status: 400 });
  }
  return json({ ok: true });
};
