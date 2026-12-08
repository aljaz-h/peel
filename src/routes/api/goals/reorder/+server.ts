import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { reorderGoals } from '#lib/server/queries/goals';
import type { RequestHandler } from './$types';

const Schema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1).max(200)
});

export const POST: RequestHandler = async ({ locals, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid goal order' }, { status: 400 });
  }
  reorderGoals(getDbHandle(), locals.user!.id, parsed.data.orderedIds);
  return json({ ok: true });
};
