import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { verifyPassword } from '#lib/server/auth/password';
import { beginTotpSetup, confirmTotpSetup, disableTotp } from '#lib/server/auth/totp';
import { getDbHandle } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const BodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('begin') }),
  z.object({
    action: z.literal('confirm'),
    code: z.string().min(6).max(12),
    recoveryCodesSeen: z.boolean()
  }),
  z.object({
    action: z.literal('disable'),
    password: z.string().min(1)
  })
]);

export const POST: RequestHandler = async ({ locals, request }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: 'Invalid request.' }, { status: 400 });
  }

  const handle = getDbHandle();
  const user = locals.user!;

  if (parsed.data.action === 'begin') {
    try {
      const setup = await beginTotpSetup(handle, user.id, user.username);
      return json({
        ok: true,
        secret: setup.secret,
        qrSvg: setup.qrSvg,
        recoveryCodes: setup.recoveryCodes
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.message === 'TWO_FACTOR_ALREADY_ENABLED'
          ? 'Two-factor authentication is already enabled.'
          : err instanceof Error
            ? err.message
            : 'Could not start two-factor setup.';
      return json({ error: msg }, { status: 400 });
    }
  }

  if (parsed.data.action === 'confirm') {
    const res = confirmTotpSetup(handle, user.id, parsed.data.code, parsed.data.recoveryCodesSeen);
    if (!res.ok) {
      return json({ error: res.error }, { status: 400 });
    }
    return json({ ok: true });
  }

  // Disable requires current password verification
  const userRow = handle.db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id))
    .get();
  if (!userRow || !(await verifyPassword(userRow.passwordHash, parsed.data.password))) {
    return json({ error: 'Current password is incorrect.' }, { status: 403 });
  }

  disableTotp(handle, user.id);
  return json({ ok: true });
};
