import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { setCategoryMonthlyLimit } from '#lib/server/queries/categories';
import type { RequestHandler } from './$types';

const Schema = z.object({
  monthlyLimitCents: z.number().int().positive().nullable()
});

export const POST: RequestHandler = async ({ locals, params, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Enter a valid limit greater than zero, or clear it.' }, { status: 400 });
  }
  const ok = setCategoryMonthlyLimit(
    getDbHandle(),
    locals.user!.id,
    params.id,
    parsed.data.monthlyLimitCents
  );
  if (!ok) {
    return json({ error: 'Category not found' }, { status: 404 });
  }
  return json({ ok: true });
};
