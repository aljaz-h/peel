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
import {
  listDueBillReminders,
  listEnrichedRecurringRules,
  runAutoPostForOwner
} from '../queries/recurring';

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
  sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null }
): void {
  handle.sqlite
    .prepare(
      `INSERT INTO push_subscriptions (id, owner_id, endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         owner_id = excluded.owner_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent`
    )
    .run(randomUUID(), ownerId, sub.endpoint, sub.p256dh, sub.auth, sub.userAgent ?? null, Date.now());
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
      const when =
        daysLeft < 0
          ? `overdue (${occ.effectiveDueDate})`
          : daysLeft === 0
            ? 'due today'
            : daysLeft === 1
              ? 'due tomorrow'
              : `due in ${daysLeft} days`;
      const res = await dispatchNotification(handle, ownerId, {
        title: `${occ.ruleName} ${when}`,
        body: `${formatCents(occ.amountCents, { currencyCode: settings.currencyCode, locale: settings.locale })} on ${occ.effectiveDueDate}`,
        url: '/subs',
        dedupeKey: `bill:${occ.ruleId}:${occ.originalDueDate}:${settings.remindBeforeDays}d`
      });
      if (res.webPushSent > 0 || res.emailSent) notificationsSent += 1;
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
      const res = await dispatchNotification(handle, ownerId, {
        title: 'Subscription price went up',
        body: `Changed from ${formatCents(inc.oldAmountCents, { currencyCode: settings.currencyCode })} to ${formatCents(inc.newAmountCents, { currencyCode: settings.currencyCode })}.`,
        url: '/subs',
        dedupeKey: `price:${inc.id}`
      });
      if (res.webPushSent > 0 || res.emailSent) notificationsSent += 1;
    }
  }

  if (settings.autoBackupEnabled && (process.env.BACKUP_PASSPHRASE ?? '').trim().length >= 8) {
    try {
      runEncryptedBackupToDisk(handle, ownerId);
    } catch {
      // Never interrupt maintenance pass
    }
  }

  return { autoPosted, notificationsSent };
}

let schedulerStarted = false;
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
    } catch {
      // Never crash background loop
    }
  };

  // Run every 30 minutes
  const timer = setInterval(() => void tick(), 30 * 60 * 1000);
  timer.unref();
}
