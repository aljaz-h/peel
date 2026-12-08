import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { reorderCategories } from '#lib/server/queries/categories';
import type { RequestHandler } from './$types';

const ReorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1).max(200)
});

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const parsed = ReorderSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid category order.' }, { status: 400 });
  }

  const handle = getDbHandle();
  reorderCategories(handle, ownerId, parsed.data.orderedIds);
  return json({ ok: true });
};
