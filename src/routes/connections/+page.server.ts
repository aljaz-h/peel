import { eq } from 'drizzle-orm';
import { listMcpAccessLog } from '#lib/server/connections/mcp';
import { listApiTokens } from '#lib/server/connections/tokens';
import { listWebhooks } from '#lib/server/connections/webhooks';
import { getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import { getEnv } from '#lib/server/env';
import { listPushDevices } from '#lib/server/notifications';
import {
  getNotificationMatrix,
  getUnreadInboxCount,
  listDeliveryLogs,
  listInboxNotifications
} from '#lib/server/notifications/center';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const settingsRow = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  return {
    secretsKeyConfigured: Boolean(getEnv().secretsKeyHex),
    inbox: listInboxNotifications(handle, ownerId, 40),
    unreadCount: getUnreadInboxCount(handle, ownerId),
    matrix: getNotificationMatrix(handle, ownerId),
    deliveries: listDeliveryLogs(handle, ownerId, 40),
    pushDevices: listPushDevices(handle, ownerId),
    webhooks: listWebhooks(handle, ownerId),
    tokens: listApiTokens(handle, ownerId),
    mcpLog: listMcpAccessLog(handle, ownerId, 30),
    settings: {
      pushHideDetails: settingsRow?.pushHideDetails ?? true,
      quietHoursEnabled: settingsRow?.quietHoursEnabled ?? false,
      quietHoursStart: settingsRow?.quietHoursStart ?? '22:00',
      quietHoursEnd: settingsRow?.quietHoursEnd ?? '08:00',
      dailyDigestEnabled: settingsRow?.dailyDigestEnabled ?? false,
      mcpEnabled: settingsRow?.mcpEnabled ?? false,
      hasCalendarFeed: Boolean(settingsRow?.calendarFeedTokenHash),
      calendarFeedHideAmounts: settingsRow?.calendarFeedHideAmounts ?? true,
      lastBackupError: settingsRow?.lastBackupError ?? null
    }
  };
};
