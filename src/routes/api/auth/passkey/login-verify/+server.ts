import { json } from '@sveltejs/kit';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import {
  createSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import { finishPasskeyLogin } from '#lib/server/auth/webauthn';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

const Schema = z.object({
  challengeId: z.string().min(1),
  remember: z.boolean().default(true),
  response: z.unknown()
});

export const POST: RequestHandler = async ({ request, cookies, url }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(raw);
  if (!parsed.success || !parsed.data.response) {
    return json({ error: 'Invalid passkey login payload.' }, { status: 400 });
  }

  const handle = getDbHandle();
  const res = await finishPasskeyLogin(
    handle,
    parsed.data.challengeId,
    parsed.data.response as AuthenticationResponseJSON,
    url
  );
  if (!res.ok) {
    return json({ error: res.error }, { status: 401 });
  }

  const session = createSession(handle.db, res.ownerId, parsed.data.remember);
  const secure = shouldUseSecureCookie(url, request.headers);
  setSessionCookie(cookies, session.token, session.expiresAt, parsed.data.remember, secure);
  return json({ ok: true });
};
