import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import {
  deletePushSubscription,
  ensureVapidKeys,
  savePushSubscription
} from '#lib/server/notifications';
import type { RequestHandler } from './$types';

const SubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1)
  })
});

export const GET: RequestHandler = ({ locals }) => {
  const keys = ensureVapidKeys(getDbHandle(), locals.user!.id);
  if (!keys) {
    return json(
      {
        enabled: false,
        reason: 'Configure a 64-hex-char SECRETS_KEY in .env to enable Web Push.'
      },
      { status: 200 }
    );
  }
  return json({ enabled: true, publicKey: keys.publicKey });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid push subscription.' }, { status: 400 });
  }
  savePushSubscription(getDbHandle(), locals.user!.id, {
    endpoint: parsed.data.endpoint,
    p256dh: parsed.data.keys.p256dh,
    auth: parsed.data.keys.auth,
    userAgent: request.headers.get('user-agent')
  });
  return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const endpoint =
    typeof body === 'object' && body !== null && 'endpoint' in body
      ? String((body as { endpoint: unknown }).endpoint)
      : '';
  if (!endpoint) return json({ error: 'Missing endpoint' }, { status: 400 });
  deletePushSubscription(getDbHandle(), locals.user!.id, endpoint);
  return json({ ok: true });
};
