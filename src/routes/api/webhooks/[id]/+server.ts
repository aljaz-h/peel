import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import {
  deleteWebhook,
  deliverSingleWebhook,
  toggleWebhookEnabled
} from '#lib/server/connections/webhooks';
import { getDbHandle } from '#lib/server/db';
import { notificationDeliveries, webhooks } from '#lib/server/db/schema';
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const enabled =
    typeof body === 'object' && body !== null && 'enabled' in body
      ? Boolean((body as { enabled: unknown }).enabled)
      : false;
  const ok = toggleWebhookEnabled(getDbHandle(), locals.user!.id, params.id, enabled);
  if (!ok) return json({ error: 'Webhook not found.' }, { status: 404 });
  return json({ ok: true });
};

export const POST: RequestHandler = async ({ locals, params }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const hook = handle.db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.id, params.id), eq(webhooks.ownerId, ownerId)))
    .get();
  if (!hook) return json({ error: 'Webhook not found.' }, { status: 404 });

  const res = await deliverSingleWebhook(
    hook,
    {
      eventType: 'test',
      title: 'Peel test webhook',
      body: 'Your Peel webhook is connected and verified.',
      url: '/settings/connections'
    },
    { maxAttempts: 1 }
  );

  handle.db
    .insert(notificationDeliveries)
    .values({
      id: randomUUID(),
      ownerId,
      eventType: 'test',
      channel: 'webhook',
      target: hook.name,
      dedupeKey: null,
      status: res.ok ? 'sent' : 'failed',
      attempts: res.attempts,
      httpStatus: res.httpStatus,
      errorMessage: res.error,
      createdAt: Date.now()
    })
    .run();

  return json(res, { status: res.ok ? 200 : 400 });
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  const ok = deleteWebhook(getDbHandle(), locals.user!.id, params.id);
  if (!ok) return json({ error: 'Webhook not found.' }, { status: 404 });
  return json({ ok: true });
};
