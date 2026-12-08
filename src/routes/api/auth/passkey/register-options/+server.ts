import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { verifyPassword } from '#lib/server/auth/password';
import { createPasskeyRegistrationOptions } from '#lib/server/auth/webauthn';
import { getDbHandle } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const Schema = z.object({
  password: z.string().min(1, 'Enter your password to add a passkey.')
});

export const POST: RequestHandler = async ({ locals, request, url }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: 'Enter your current password first.' }, { status: 400 });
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

  const { challengeId, options } = await createPasskeyRegistrationOptions(
    handle,
    user.id,
    user.username,
    url
  );
  return json({ ok: true, challengeId, options });
};
