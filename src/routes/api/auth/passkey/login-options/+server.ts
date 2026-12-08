import { json } from '@sveltejs/kit';
import { createPasskeyLoginOptions } from '#lib/server/auth/webauthn';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ url }) => {
  const { challengeId, options } = await createPasskeyLoginOptions(getDbHandle(), url);
  return json({ ok: true, challengeId, options });
};
