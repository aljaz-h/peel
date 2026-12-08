import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  revokeCalendarFeedToken,
  rotateCalendarFeedToken
} from '#lib/server/connections/calendar-feed';
import { getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const ManageSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('rotate') }),
  z.object({ action: z.literal('revoke') }),
  z.object({ action: z.literal('toggle_hide_amounts'), hideAmounts: z.boolean() })
]);

export const POST: RequestHandler = async ({ locals, request }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const parsed = ManageSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid calendar feed action.' }, { status: 400 });
  }

  if (parsed.data.action === 'rotate') {
    const rawToken = rotateCalendarFeedToken(handle, ownerId);
    return json({ ok: true, feedPath: `/api/calendar/${rawToken}.ics` });
  }
  if (parsed.data.action === 'revoke') {
    revokeCalendarFeedToken(handle, ownerId);
    return json({ ok: true });
  }

  handle.db
    .update(userSettings)
    .set({ calendarFeedHideAmounts: parsed.data.hideAmounts, updatedAt: Date.now() })
    .where(eq(userSettings.ownerId, ownerId))
    .run();
  return json({ ok: true });
};
