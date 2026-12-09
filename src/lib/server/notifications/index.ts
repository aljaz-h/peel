import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import * as webpush from 'web-push';
import { APP_NAME } from '#lib/config';
import { diffDays, todayInTimezone } from '#lib/domain/dates';
import { formatCents } from '#lib/domain/money';
import { decryptSecret, encryptSecret } from '../crypto';
import { runEncryptedBackupToDisk } from '../backup/encrypted';
import type { DatabaseHandle } from '../db';
import {
  notificationLog,
  pushSubscriptions,
  recurringPriceHistory,
  users,
  userSettings
} from '../db/schema';
import { getEnv } from '../env';
import { writeLocalLog } from '../logger';
import {
  listDueBillReminders,
  listEnrichedRecurringRules,
  runAutoPostForOwner
} from '../queries/recurring';
import { getOwnerFinancialOverview } from '../queries/forecast';
import { getCategoryLimitsForMonth } from '../queries/planning';
import { getWeeklyCheckinData } from '../queries/checkins';
import { emitNotificationEvent, flushDailyEmailDigest } from './center';

export function ensureVapidKeys(
  handle: DatabaseHandle,
  ownerId: string
): { publicKey: string; privateKey: string } | null {
  const row = handle.db
    .select({
      vapidPublicKey: userSettings.vapidPublicKey,
      vapidPrivateKeyEnc: userSettings.vapidPrivateKeyEnc
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const env = getEnv();
  if (row?.vapidPublicKey && row.vapidPrivateKeyEnc) {
    if (!env.secretsKeyHex) return null;
    try {
      return {
        publicKey: row.vapidPublicKey,
        privateKey: decryptSecret(row.vapidPrivateKeyEnc)
      };
    } catch {
      return null;
    }
  }

  if (!env.secretsKeyHex) {
    return null;
  }

  const keys = webpush.generateVAPIDKeys();
  const encPriv = encryptSecret(keys.privateKey);
  handle.db
    .update(userSettings)
    .set({
      vapidPublicKey: keys.publicKey,
      vapidPrivateKeyEnc: encPriv,
      updatedAt: Date.now()
    })
    .where(eq(userSettings.ownerId, ownerId))
    .run();

  return keys;
}

export function savePushSubscription(
  handle: DatabaseHandle,
  ownerId: string,
  sub: {
    endpoint: string;
    p256dh: string;
    auth: string;
    deviceName?: string | null;
    userAgent?: string | null;
  }
): string {
  const id = randomUUID();
  const deviceName = sub.deviceName?.trim() || 'This browser';
  handle.sqlite
    .prepare(
      `INSERT INTO push_subscriptions (id, owner_id, endpoint, p256dh, auth, device_name, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         owner_id = excluded.owner_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         device_name = excluded.device_name,
         user_agent = excluded.user_agent`
    )
    .run(id, ownerId, sub.endpoint, sub.p256dh, sub.auth, deviceName, sub.userAgent ?? null, Date.now());
  return id;
}

export function listPushDevices(handle: DatabaseHandle, ownerId: string) {
  return handle.db
    .select({
      id: pushSubscriptions.id,
      deviceName: pushSubscriptions.deviceName,
      endpoint: pushSubscriptions.endpoint,
      userAgent: pushSubscriptions.userAgent,
      lastUsedAt: pushSubscriptions.lastUsedAt,
      createdAt: pushSubscriptions.createdAt
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.ownerId, ownerId))
    .all();
}

export function deletePushSubscriptionById(
  handle: DatabaseHandle,
  ownerId: string,
  id: string
): boolean {
  const res = handle.db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.ownerId, ownerId), eq(pushSubscriptions.id, id)))
    .run();
  return res.changes > 0;
}

export function deletePushSubscription(
  handle: DatabaseHandle,
  ownerId: string,
  endpoint: string
): void {
  handle.db
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.ownerId, ownerId), eq(pushSubscriptions.endpoint, endpoint)))
    .run();
}

function alreadySent(
  handle: DatabaseHandle,
  ownerId: string,
  dedupeKey: string,
  channel: 'web_push' | 'email'
): boolean {
  const row = handle.db
    .select({ id: notificationLog.id })
    .from(notificationLog)
    .where(
      and(
        eq(notificationLog.ownerId, ownerId),
        eq(notificationLog.dedupeKey, dedupeKey),
        eq(notificationLog.channel, channel)
      )
    )
    .get();
  return Boolean(row);
}

function markSent(
  handle: DatabaseHandle,
  ownerId: string,
  dedupeKey: string,
  channel: 'web_push' | 'email'
): void {
  handle.sqlite
    .prepare(
      `INSERT OR IGNORE INTO notification_log (id, owner_id, dedupe_key, channel, sent_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(randomUUID(), ownerId, dedupeKey, channel, Date.now());
}

export async function dispatchNotification(
  handle: DatabaseHandle,
  ownerId: string,
  payload: { title: string; body: string; url?: string; dedupeKey?: string }
): Promise<{ webPushSent: number; emailSent: boolean }> {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  if (!settings) return { webPushSent: 0, emailSent: false };

  let webPushSent = 0;
  const vapid = ensureVapidKeys(handle, ownerId);
  const subs = handle.db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.ownerId, ownerId))
    .all();

  if (
    vapid &&
    subs.length > 0 &&
    (!payload.dedupeKey || !alreadySent(handle, ownerId, payload.dedupeKey, 'web_push'))
  ) {
    const contact = settings.smtpFrom || 'mailto:peel@localhost';
    webpush.setVapidDetails(contact, vapid.publicKey, vapid.privateKey);
    const bodyJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/subs'
    });

    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          bodyJson
        );
        webPushSent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          deletePushSubscription(handle, ownerId, sub.endpoint);
        }
      }
    }

    if (webPushSent > 0 && payload.dedupeKey) {
      markSent(handle, ownerId, payload.dedupeKey, 'web_push');
    }
  }

  let emailSent = false;
  if (
    settings.notifyEmailEnabled &&
    settings.smtpHost &&
    settings.smtpPort &&
    settings.smtpFrom &&
    settings.smtpTo &&
    (!payload.dedupeKey || !alreadySent(handle, ownerId, payload.dedupeKey, 'email'))
  ) {
    try {
      const password = settings.smtpPassEnc ? decryptSecret(settings.smtpPassEnc) : undefined;
      const transport = nodemailer.createTransport({
        host: settings.smtpHost,
        port: settings.smtpPort,
        secure: settings.smtpSecure,
        ...(settings.smtpUser ? { auth: { user: settings.smtpUser, pass: password ?? '' } } : {})
      });
      await transport.sendMail({
        from: settings.smtpFrom,
        to: settings.smtpTo,
        subject: `${APP_NAME}: ${payload.title}`,
        text: payload.body
      });
      emailSent = true;
      if (payload.dedupeKey) {
        markSent(handle, ownerId, payload.dedupeKey, 'email');
      }
    } catch {
      // SMTP delivery failure should never crash the server
    }
  }

  return { webPushSent, emailSent };
}

export async function runOwnerMaintenancePass(
  handle: DatabaseHandle,
  ownerId: string
): Promise<{ autoPosted: number; notificationsSent: number }> {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  if (!settings) return { autoPosted: 0, notificationsSent: 0 };

  const today = todayInTimezone(settings.timezone);
  const autoPosted = runAutoPostForOwner(handle, ownerId, today);
  let notificationsSent = 0;

  if (settings.notifyBillReminders) {
    const remindDays = Math.max(1, settings.remindBeforeDays);
    const upcoming = listDueBillReminders(handle, ownerId, today, remindDays);

    for (const occ of upcoming) {
      const daysLeft = diffDays(occ.effectiveDueDate, today);
      const isOverdue = daysLeft < 0;
      const when = isOverdue
        ? `overdue (${occ.effectiveDueDate})`
        : daysLeft === 0
          ? 'due today'
          : daysLeft === 1
            ? 'due tomorrow'
            : `due in ${daysLeft} days`;
      const res = await emitNotificationEvent(handle, ownerId, {
        eventType: isOverdue ? 'bill_overdue' : 'bill_due',
        title: `${occ.ruleName} ${when}`,
        body: `${formatCents(occ.amountCents, { currencyCode: settings.currencyCode, locale: settings.locale })} on ${occ.effectiveDueDate}`,
        url: '/subs',
        dedupeKey: `bill:${occ.ruleId}:${occ.originalDueDate}:${isOverdue ? 'overdue' : `${settings.remindBeforeDays}d`}`
      });
      if (res.inboxAdded || res.pushSent > 0 || res.emailSent || res.webhooksSent > 0) {
        notificationsSent += 1;
      }
    }

    // Cancel-by & trial ending warnings
    const rules = listEnrichedRecurringRules(handle, ownerId, today);
    for (const r of rules) {
      if (r.cancelByDate) {
        const left = diffDays(r.cancelByDate, today);
        if (left >= 0 && left <= settings.remindBeforeDays) {
          const res = await dispatchNotification(handle, ownerId, {
            title: `Cancel-by deadline for ${r.name}`,
            body: `Cancel by ${r.cancelByDate} to avoid renewal.`,
            url: '/subs',
            dedupeKey: `cancel:${r.id}:${r.cancelByDate}`
          });
          if (res.webPushSent > 0 || res.emailSent) notificationsSent += 1;
        }
      }
      if (r.trialEndsOn) {
        const left = diffDays(r.trialEndsOn, today);
        if (left >= 0 && left <= settings.remindBeforeDays) {
          const res = await dispatchNotification(handle, ownerId, {
            title: `Free trial ending for ${r.name}`,
            body: `Trial ends on ${r.trialEndsOn}.`,
            url: '/subs',
            dedupeKey: `trial:${r.id}:${r.trialEndsOn}`
          });
          if (res.webPushSent > 0 || res.emailSent) notificationsSent += 1;
        }
      }
    }
  }

  if (settings.notifyPriceChanges) {
    const increases = handle.db
      .select()
      .from(recurringPriceHistory)
      .where(
        and(
          eq(recurringPriceHistory.ownerId, ownerId),
          isNull(recurringPriceHistory.acknowledgedAt)
        )
      )
      .all();

    for (const inc of increases) {
      if (inc.newAmountCents <= inc.oldAmountCents) continue;
      const res = await emitNotificationEvent(handle, ownerId, {
        eventType: 'price_change',
        title: 'Subscription price went up',
        body: `Changed from ${formatCents(inc.oldAmountCents, { currencyCode: settings.currencyCode })} to ${formatCents(inc.newAmountCents, { currencyCode: settings.currencyCode })}.`,
        url: '/subs',
        dedupeKey: `price:${inc.id}`
      });
      if (res.inboxAdded || res.pushSent > 0 || res.emailSent || res.webhooksSent > 0) {
        notificationsSent += 1;
      }
    }
  }

  // Low point, payday, category limits, weekly check-in
  try {
    const overview = getOwnerFinancialOverview(handle, ownerId, today, { horizonMonths: 1 });
    if (overview.lowPoint.isBelowComfort && !overview.lowPoint.isDismissed) {
      await emitNotificationEvent(handle, ownerId, {
        eventType: 'low_point',
        title: 'Low balance point ahead',
        body: `Forecast dips to ${formatCents(overview.lowPoint.lowestBalanceCents, { currencyCode: settings.currencyCode, locale: settings.locale })} on ${overview.lowPoint.lowestDate}.`,
        url: '/',
        dedupeKey: `low_point:${overview.lowPoint.dismissKey}`
      });
    }
    if (overview.safeToSpend.payday.lastPaydayDate === today) {
      await emitNotificationEvent(handle, ownerId, {
        eventType: 'payday',
        title: 'Payday today',
        body: 'Your main payday has arrived.',
        url: '/',
        dedupeKey: `payday:${today}`
      });
    }
    const monthKey = today.slice(0, 7);
    const limits = getCategoryLimitsForMonth(handle, ownerId, monthKey);
    for (const lim of limits) {
      if (lim.status !== 'quiet') {
        await emitNotificationEvent(handle, ownerId, {
          eventType: 'category_limit',
          title:
            lim.status === 'over'
              ? `${lim.categoryName} is over limit`
              : `${lim.categoryName} reached ${lim.percent}% of limit`,
          body: `${formatCents(lim.spentCents, { currencyCode: settings.currencyCode, locale: settings.locale })} of ${formatCents(lim.monthlyLimitCents, { currencyCode: settings.currencyCode, locale: settings.locale })}.`,
          url: '/stats',
          dedupeKey: `catlim:${lim.categoryId}:${monthKey}:${lim.status}`
        });
      }
    }
    const checkin = getWeeklyCheckinData(handle, ownerId, today);
    if (checkin.due) {
      await emitNotificationEvent(handle, ownerId, {
        eventType: 'weekly_checkin',
        title: 'Weekly check-in ready',
        body: 'Take 2 minutes to review bills, balances, and the week ahead.',
        url: '/',
        dedupeKey: `checkin:${checkin.weekKey}`
      });
    }
    await flushDailyEmailDigest(handle, ownerId, today);
  } catch {
    // Non-critical check
  }

  if (settings.autoBackupEnabled) {
    try {
      runEncryptedBackupToDisk(handle, ownerId);
      if (settings.lastBackupError) {
        handle.db
          .update(userSettings)
          .set({ lastBackupError: null, lastBackupFailedAt: null, updatedAt: Date.now() })
          .where(eq(userSettings.ownerId, ownerId))
          .run();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message.slice(0, 200) : 'Encrypted backup failed.';
      handle.db
        .update(userSettings)
        .set({ lastBackupError: msg, lastBackupFailedAt: Date.now(), updatedAt: Date.now() })
        .where(eq(userSettings.ownerId, ownerId))
        .run();
      await emitNotificationEvent(handle, ownerId, {
        eventType: 'backup_failed',
        title: 'Scheduled backup failed',
        body: msg,
        url: '/settings#data',
        dedupeKey: `backup_failed:${today}`,
        bypassQuietHours: true
      });
    }
  }

  return { autoPosted, notificationsSent };
}

let schedulerStarted = false;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let schedulerBootTimer: ReturnType<typeof setTimeout> | null = null;

export function stopMaintenanceScheduler(): void {
  if (schedulerBootTimer) {
    clearTimeout(schedulerBootTimer);
    schedulerBootTimer = null;
  }
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
  }
  schedulerStarted = false;
}

export function startMaintenanceScheduler(getHandle: () => DatabaseHandle): void {
  if (schedulerStarted || process.env.VITEST) return;
  schedulerStarted = true;

  const tick = async () => {
    try {
      const handle = getHandle();
      const allUsers = handle.db.select({ id: users.id }).from(users).all();
      for (const u of allUsers) {
        await runOwnerMaintenancePass(handle, u.id);
      }
    } catch (err) {
      writeLocalLog('error', 'Maintenance pass failed', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  };

  // Run an initial catch-up pass 10 seconds after startup (dedupe prevents duplicates after restart)
  schedulerBootTimer = setTimeout(() => void tick(), 10_000);
  schedulerBootTimer.unref();

  // Run every 30 minutes
  schedulerInterval = setInterval(() => void tick(), 30 * 60 * 1000);
  schedulerInterval.unref();
}
