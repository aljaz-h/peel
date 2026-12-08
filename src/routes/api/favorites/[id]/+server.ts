import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { deleteFavorite, updateFavorite } from '#lib/server/queries/favorites';
import type { RequestHandler } from './$types';

const UpdateFavoriteSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  type: z.enum(['expense', 'income']).default('expense'),
  amountCents: z.number().int().positive('Amount must be greater than zero.'),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().min(1, 'Select an account.'),
  notes: z.string().max(300).nullable().optional()
});

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const parsed = UpdateFavoriteSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid favorite update.' },
      { status: 400 }
    );
  }

  try {
    const updated = updateFavorite(getDbHandle(), locals.user!.id, params.id, parsed.data);
    if (!updated) return json({ error: 'Favorite not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (err) {
    const code = err instanceof Error ? err.message : 'ERROR';
    if (code === 'ACCOUNT_NOT_FOUND' || code === 'CATEGORY_NOT_FOUND') {
      return json({ error: 'Selected account or category was not found.' }, { status: 400 });
    }
    return json({ error: 'Could not update favorite.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  const deleted = deleteFavorite(getDbHandle(), locals.user!.id, params.id);
  if (!deleted) return json({ error: 'Favorite not found.' }, { status: 404 });
  return json({ ok: true });
};
