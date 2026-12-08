import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import { finishPasskeyRegistration } from '#lib/server/auth/webauthn';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

const Schema = z.object({
  challengeId: z.string().min(1),
  name: z.string().trim().min(1).max(80).default('Passkey'),
  response: z.unknown()
});

export const POST: RequestHandler = async ({ locals, request, url }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = Schema.safeParse(raw);
  if (!parsed.success || !parsed.data.response) {
    return json({ error: 'Invalid passkey registration payload.' }, { status: 400 });
  }

  const res = await finishPasskeyRegistration(
    getDbHandle(),
    locals.user!.id,
    parsed.data.challengeId,
    parsed.data.name,
    parsed.data.response as RegistrationResponseJSON,
    url
  );
  if (!res.ok) {
    return json({ error: res.error }, { status: 400 });
  }
  return json({ ok: true, passkeyId: res.passkeyId });
};
