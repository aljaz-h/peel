import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { dismissSpottedSubscription } from '#lib/server/queries/planning';
import type { RequestHandler } from './$types';

const Schema = z.object({
  normalizedName: z.string().trim().min(1).max(200)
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
    return json({ error: 'Invalid name' }, { status: 400 });
  }
  dismissSpottedSubscription(getDbHandle(), locals.user!.id, parsed.data.normalizedName);
  return json({ ok: true });
};
