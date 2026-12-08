import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { verifyPassword } from '#lib/server/auth/password';
import { deletePasskey } from '#lib/server/auth/webauthn';
import { getDbHandle } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const Schema = z.object({
  password: z.string().min(1)
});

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'Enter your current password to remove a passkey.' }, { status: 400 });
  }
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: 'Enter your current password to remove a passkey.' }, { status: 400 });
  }

  const handle = getDbHandle();
  const user = locals.user!;
  const row = handle.db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id))
    .get();
  if (!row || !(await verifyPassword(row.passwordHash, parsed.data.password))) {
    return json({ error: 'Current password is incorrect.' }, { status: 403 });
  }

  const deleted = deletePasskey(handle, user.id, params.id);
  if (!deleted) {
    return json({ error: 'Passkey not found.' }, { status: 404 });
  }
  return json({ ok: true });
};
