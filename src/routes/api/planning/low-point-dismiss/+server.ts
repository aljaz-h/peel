import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { dismissLowPointWarning } from '#lib/server/queries/planning';
import type { RequestHandler } from './$types';

const Schema = z.object({
  dismissKey: z.string().min(1).max(120)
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
    return json({ error: 'Invalid dismissKey' }, { status: 400 });
  }
  dismissLowPointWarning(getDbHandle(), locals.user!.id, parsed.data.dismissKey);
  return json({ ok: true });
};
