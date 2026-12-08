import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createWebhook, listWebhooks } from '#lib/server/connections/webhooks';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

const CreateWebhookSchema = z.object({
  name: z.string().trim().min(1, 'Enter a webhook name.').max(100),
  preset: z.enum(['generic', 'ntfy', 'discord']).default('generic'),
  url: z.string().trim().url('Enter a valid URL.'),
  secret: z.string().max(256).nullable().optional(),
  allowPrivateNetwork: z.boolean().optional(),
  enabled: z.boolean().optional()
});

export const GET: RequestHandler = ({ locals }) => {
  const handle = getDbHandle();
  return json({ webhooks: listWebhooks(handle, locals.user!.id) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const parsed = CreateWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid webhook settings.' },
      { status: 400 }
    );
  }
  const handle = getDbHandle();
  try {
    const id = await createWebhook(handle, locals.user!.id, parsed.data);
    return json({ ok: true, id }, { status: 201 });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Could not save webhook.' },
      { status: 400 }
    );
  }
};
