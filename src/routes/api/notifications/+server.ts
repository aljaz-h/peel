import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import {
  getNotificationMatrix,
  getUnreadInboxCount,
  listDeliveryLogs,
  listInboxNotifications,
  markInboxRead,
  saveNotificationPref,
  sendTestEmail
} from '#lib/server/notifications/center';
import type { RequestHandler } from './$types';

const EventEnum = z.enum([
  'bill_due',
  'bill_overdue',
  'price_change',
  'low_point',
  'category_limit',
  'goal_reached',
  'payday',
  'weekly_checkin',
  'backup_failed',
  'new_login'
]);

const PostSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('mark_read'), id: z.string().optional() }),
  z.object({
    action: z.literal('save_pref'),
    eventType: EventEnum,
    inApp: z.boolean(),
    push: z.boolean(),
    email: z.boolean(),
    webhook: z.boolean()
  }),
  z.object({
    action: z.literal('save_settings'),
    pushHideDetails: z.boolean().optional(),
    quietHoursEnabled: z.boolean().optional(),
    quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    dailyDigestEnabled: z.boolean().optional(),
    dailyDigestHour: z.number().int().min(0).max(23).optional()
  }),
  z.object({ action: z.literal('test_email') })
]);

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const settings = handle.db
    .select({
      pushHideDetails: userSettings.pushHideDetails,
      quietHoursEnabled: userSettings.quietHoursEnabled,
      quietHoursStart: userSettings.quietHoursStart,
      quietHoursEnd: userSettings.quietHoursEnd,
      dailyDigestEnabled: userSettings.dailyDigestEnabled,
      dailyDigestHour: userSettings.dailyDigestHour
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  return json({
    unreadCount: getUnreadInboxCount(handle, ownerId),
    inbox: listInboxNotifications(handle, ownerId, 40),
    matrix: getNotificationMatrix(handle, ownerId),
    deliveries: listDeliveryLogs(handle, ownerId, 40),
    settings: settings ?? {
      pushHideDetails: true,
      quietHoursEnabled: false,
      quietHoursStart: '22:00',
      quietHoursEnd: '08:00',
      dailyDigestEnabled: false,
      dailyDigestHour: 8
    }
  });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const parsed = PostSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid notification action.' }, { status: 400 });
  }

  const handle = getDbHandle();
  if (parsed.data.action === 'mark_read') {
    markInboxRead(handle, ownerId, parsed.data.id);
    return json({ ok: true, unreadCount: getUnreadInboxCount(handle, ownerId) });
  }

  if (parsed.data.action === 'save_pref') {
    saveNotificationPref(handle, ownerId, parsed.data);
    return json({ ok: true });
  }

  if (parsed.data.action === 'save_settings') {
    const { action: _, ...patch } = parsed.data;
    handle.db
      .update(userSettings)
      .set({ ...patch, updatedAt: Date.now() })
      .where(eq(userSettings.ownerId, ownerId))
      .run();
    return json({ ok: true });
  }

  const testRes = await sendTestEmail(handle, ownerId);
  if (!testRes.ok) {
    return json({ ok: false, error: testRes.error ?? 'Test email failed.' }, { status: 400 });
  }
  return json({ ok: true });
};
