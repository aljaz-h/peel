import { json } from '@sveltejs/kit';
import { revokeApiToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = ({ locals, params }) => {
  const ok = revokeApiToken(getDbHandle(), locals.user!.id, params.id);
  if (!ok) return json({ error: 'Token not found.' }, { status: 404 });
  return json({ ok: true });
};
