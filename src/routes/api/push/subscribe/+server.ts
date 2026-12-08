import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import {
  deletePushSubscription,
  deletePushSubscriptionById,
  ensureVapidKeys,
  listPushDevices,
  savePushSubscription
} from '#lib/server/notifications';
import { sendTestPushToDevice } from '#lib/server/notifications/center';
import type { RequestHandler } from './$types';

const SubscribeSchema = z.object({
  endpoint: z.string().url(),
  deviceName: z.string().trim().min(1).max(80).optional(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1)
  })
});

export const GET: RequestHandler = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const keys = ensureVapidKeys(handle, ownerId);
  const devices = listPushDevices(handle, ownerId);
  if (!keys) {
    return json(
      {
        enabled: false,
        devices,
        reason: 'Configure a 64-hex-char SECRETS_KEY in .env to enable Web Push.'
      },
      { status: 200 }
    );
  }
  return json({ enabled: true, publicKey: keys.publicKey, devices });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (
    typeof body === 'object' &&
    body !== null &&
    'action' in body &&
    (body as { action?: unknown }).action === 'test'
  ) {
    const id = String((body as { id?: unknown }).id ?? '');
    if (!id) return json({ error: 'Missing device id.' }, { status: 400 });
    const res = await sendTestPushToDevice(handle, ownerId, id);
    return json(res, { status: res.ok ? 200 : 400 });
  }

  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid push subscription.' }, { status: 400 });
  }
  const id = savePushSubscription(handle, ownerId, {
    endpoint: parsed.data.endpoint,
    p256dh: parsed.data.keys.p256dh,
    auth: parsed.data.keys.auth,
    deviceName: parsed.data.deviceName ?? null,
    userAgent: request.headers.get('user-agent')
  });
  return json({ ok: true, id });
};

export const DELETE: RequestHandler = async ({ locals, request }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (typeof obj.id === 'string' && obj.id) {
    deletePushSubscriptionById(handle, ownerId, obj.id);
    return json({ ok: true });
  }
  if (typeof obj.endpoint === 'string' && obj.endpoint) {
    deletePushSubscription(handle, ownerId, obj.endpoint);
    return json({ ok: true });
  }
  return json({ error: 'Missing id or endpoint' }, { status: 400 });
};
