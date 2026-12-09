import { eq } from 'drizzle-orm';
import { todayInTimezone } from '#lib/domain/dates';
import { getTwoFactorStatus } from '#lib/server/auth/totp';
import { listUserPasskeys } from '#lib/server/auth/webauthn';
import { listEncryptedBackupsOnDisk } from '#lib/server/backup/encrypted';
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
import { listCategories } from '#lib/server/queries/categories';
import { getOwnerPaydayWindow } from '#lib/server/queries/recurring';
import { listTrash } from '#lib/server/queries/transactions';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, parent }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const { accounts: activeAccounts } = await parent();

  const archivedRows = handle.sqlite
    .prepare(
      `SELECT
         a.id,
         a.name,
         a.type,
         a.starting_balance_cents AS startingBalanceCents,
         a.starting_balance_cents + COALESCE(
           (SELECT SUM(t.signed_amount_cents) FROM transactions t
            WHERE t.owner_id = a.owner_id AND t.deleted_at IS NULL AND t.account_id = a.id),
           0
         ) AS balanceCents,
         a.is_spendable AS isSpendable,
         a.sort_order AS sortOrder,
         a.archived_at AS archivedAt
       FROM accounts a
       WHERE a.owner_id = ? AND a.archived_at IS NOT NULL
       ORDER BY a.sort_order ASC, a.created_at ASC`
    )
    .all(ownerId) as Array<{
    id: string;
    name: string;
    type: 'checking' | 'card' | 'cash' | 'savings';
    startingBalanceCents: number;
    balanceCents: number;
    isSpendable: number;
    sortOrder: number;
    archivedAt: number;
  }>;

  const allAccounts = [
    ...activeAccounts,
    ...archivedRows.map((r) => ({ ...r, isSpendable: Boolean(r.isSpendable) }))
  ];

  const settingsRow = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const today = todayInTimezone(locals.settings.timezone);
  const payday = getOwnerPaydayWindow(handle, ownerId, today);

  const activeSessionCount =
    (
      handle.sqlite
        .prepare('SELECT count(*) AS c FROM sessions WHERE user_id = ? AND expires_at > ?')
        .get(ownerId, Date.now()) as { c: number } | undefined
    )?.c ?? 1;

  const dataSummary = {
    transactions:
      (
        handle.sqlite
          .prepare('SELECT count(*) AS c FROM transactions WHERE owner_id = ?')
          .get(ownerId) as { c: number } | undefined
      )?.c ?? 0,
    recurringRules:
      (
        handle.sqlite
          .prepare('SELECT count(*) AS c FROM recurring_rules WHERE owner_id = ?')
          .get(ownerId) as { c: number } | undefined
      )?.c ?? 0,
    goals:
      (
        handle.sqlite
          .prepare('SELECT count(*) AS c FROM goals WHERE owner_id = ?')
          .get(ownerId) as { c: number } | undefined
      )?.c ?? 0
  };

  return {
    allAccounts,
    allCategories: listCategories(handle, ownerId, true),
    trashCount: listTrash(handle, ownerId, 200).length,
    payday,
    comfortCents: settingsRow?.comfortCents ?? 5000,
    activeSessionCount,
    dataSummary,
    extras: {
      weeklyCheckinEnabled: settingsRow?.weeklyCheckinEnabled ?? false,
      showNoSpendStreaks: settingsRow?.showNoSpendStreaks ?? false
    },
    connections: {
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
    },
    security: {
      ...getTwoFactorStatus(handle, ownerId),
      passkeys: listUserPasskeys(handle, ownerId)
    },
    notifications: {
      remindBeforeDays: settingsRow?.remindBeforeDays ?? 2,
      notifyBillReminders: settingsRow?.notifyBillReminders ?? true,
      notifyPriceChanges: settingsRow?.notifyPriceChanges ?? true,
      notifyEmailEnabled: settingsRow?.notifyEmailEnabled ?? false,
      notifyEmailBackup: settingsRow?.notifyEmailBackup ?? false,
      notifyWeeklySummary: settingsRow?.notifyWeeklySummary ?? false,
      smtpHost: settingsRow?.smtpHost ?? '',
      smtpPort: settingsRow?.smtpPort ?? 587,
      smtpUser: settingsRow?.smtpUser ?? '',
      hasSmtpPass: Boolean(settingsRow?.smtpPassEnc),
      smtpFrom: settingsRow?.smtpFrom ?? '',
      smtpTo: settingsRow?.smtpTo ?? '',
      smtpSecure: settingsRow?.smtpSecure ?? true
    },
    autoBackup: {
      enabled: settingsRow?.autoBackupEnabled ?? false,
      retention: settingsRow?.autoBackupRetention ?? 14,
      passphraseConfigured: (process.env.BACKUP_PASSPHRASE ?? '').trim().length >= 8,
      secretsKeyConfigured: Boolean(getEnv().secretsKeyHex),
      files: listEncryptedBackupsOnDisk().slice(0, 5)
    }
  };
};
