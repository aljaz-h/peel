import { json } from '@sveltejs/kit';
import { getDbHandle } from '#lib/server/db';
import { restoreTransaction } from '#lib/server/queries/transactions';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals, params }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const ok = restoreTransaction(handle, ownerId, params.id);
  if (!ok) {
    return json({ error: 'Transaction not found.' }, { status: 404 });
  }
  return json({ ok: true });
};
