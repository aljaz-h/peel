import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { createFavorite, listFavorites } from '#lib/server/queries/favorites';
import type { RequestHandler } from './$types';

const FavoriteSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  type: z.enum(['expense', 'income']).default('expense'),
  amountCents: z.number().int().positive('Amount must be greater than zero.'),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().min(1, 'Select an account.'),
  notes: z.string().max(300).nullable().optional()
});

export const GET: RequestHandler = ({ locals }) => {
  const items = listFavorites(getDbHandle(), locals.user!.id);
  return json({ favorites: items });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = FavoriteSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid favorite data.' },
      { status: 400 }
    );
  }

  try {
    const id = createFavorite(getDbHandle(), locals.user!.id, parsed.data);
    return json({ ok: true, id }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'ACCOUNT_NOT_FOUND' || code === 'CATEGORY_NOT_FOUND') {
      return json({ error: 'Selected account or category was not found.' }, { status: 400 });
    }
    return json({ error: 'Could not save favorite.' }, { status: 500 });
  }
};
