import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { listMcpAccessLog } from '#lib/server/connections/mcp';
import { createApiToken, listApiTokens } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const PostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    name: z.string().trim().min(1, 'Enter a token name.').max(100),
    scopeRead: z.boolean().default(true),
    scopeWrite: z.boolean().default(false),
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional()
  }),
  z.object({
    action: z.literal('toggle_mcp'),
    enabled: z.boolean()
  })
]);

export const GET: RequestHandler = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const settings = handle.db
    .select({ mcpEnabled: userSettings.mcpEnabled })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  return json({
    mcpEnabled: settings?.mcpEnabled ?? false,
    tokens: listApiTokens(handle, ownerId),
    mcpLog: listMcpAccessLog(handle, ownerId, 30)
  });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
  }

  if (parsed.data.action === 'toggle_mcp') {
    handle.db
      .update(userSettings)
      .set({ mcpEnabled: parsed.data.enabled, updatedAt: Date.now() })
      .where(eq(userSettings.ownerId, ownerId))
      .run();
    return json({ ok: true, mcpEnabled: parsed.data.enabled });
  }

  const created = createApiToken(handle, ownerId, parsed.data);
  return json({ ok: true, ...created }, { status: 201 });
};
