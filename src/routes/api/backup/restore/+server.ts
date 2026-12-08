import { json } from '@sveltejs/kit';
import { restoreOwnerBackup } from '#lib/server/backup';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON backup file.' }, { status: 400 });
  }

  const handle = getDbHandle();
  try {
    const counts = restoreOwnerBackup(handle, ownerId, body);
    return json({ ok: true, restored: counts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid backup file.';
    return json({ error: `Could not restore backup: ${message}` }, { status: 400 });
  }
};
