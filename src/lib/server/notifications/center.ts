import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import * as webpush from 'web-push';
import { APP_NAME } from '#lib/config';
import { decryptSecret } from '../crypto';
import type { DatabaseHandle } from '../db';
import {
  inboxNotifications,
  notificationDeliveries,
  notificationLog,
  notificationPreferences,
  pushSubscriptions,
  userSettings,
  webhooks
} from '../db/schema';
import { deliverSingleWebhook } from '../connections/webhooks';
import { deletePushSubscription, ensureVapidKeys } from './index';

export const NOTIFICATION_EVENTS = [
  { id: 'bill_due', label: 'Bill due soon', description: 'Upcoming bills within your reminder window.' },
  { id: 'bill_overdue', label: 'Bill overdue', description: 'Tracked bills past their due date.' },
  { id: 'price_change', label: 'Price change', description: 'Detected recurring bill amount changes.' },
  { id: 'low_point', label: 'Low point warning', description: 'Forecast balance dips below your cushion.' },
  { id: 'category_limit', label: 'Category limit', description: 'Monthly category hits 80% or goes over.' },
  { id: 'goal_reached', label: 'Goal reached', description: 'A savings goal reaches 100%.' },
  { id: 'payday', label: 'Payday', description: 'Your main payday arrives.' },
  { id: 'weekly_checkin', label: 'Weekly check-in', description: 'Reminder when weekly check-in is ready.' },
  { id: 'backup_failed', label: 'Backup failed', description: 'Scheduled encrypted backup failed.' },
  { id: 'new_login', label: 'New login', description: 'A new session signed in to your account.' }
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENTS)[number]['id'];

export interface NotificationPrefRow {
  eventType: NotificationEventType;
  label: string;
  description: string;
  inApp: boolean;
  push: boolean;
  email: boolean;
  webhook: boolean;
}

export interface InboxItem {
  id: string;
  eventType: string;
  title: string;
  body: string;
  url: string;
  readAt: number | null;
  createdAt: number;
}

export interface DeliveryLogRow {
  id: string;
  eventType: string;
  channel: 'web_push' | 'email' | 'webhook';
  target: string | null;
  status: 'sent' | 'failed' | 'queued_digest' | 'skipped_quiet';
  attempts: number;
  httpStatus: number | null;
  errorMessage: string | null;
  createdAt: number;
}

function parseHHMM(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Returns true if the current local time in `timezone` falls inside `[startHHMM, endHHMM)`.
 * Supports overnight windows (e.g. `22:00` to `08:00`).
 */
export function isInQuietHours(
  now: Date,
  timezone: string,
  startHHMM: string,
  endHHMM: string
): boolean {
  let hour = 0;
  let minute = 0;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);
    hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  } catch {
    hour = now.getUTCHours();
    minute = now.getUTCMinutes();
  }
  const current = hour * 60 + minute;
  const start = parseHHMM(startHHMM);
  const end = parseHHMM(endHHMM);
  if (start === end) return false;
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

function formatVapidSubject(smtpFrom: string | null | undefined): string {
  if (!smtpFrom) return 'mailto:peel@localhost';
  const trimmed = smtpFrom.trim();
  const angle = /<([^>]+)>/.exec(trimmed);
  const email = (angle ? angle[1] : trimmed) ?? '';
  if (email.startsWith('mailto:') || email.startsWith('https://')) return email;
  if (email.includes('@')) return `mailto:${email}`;
  return 'mailto:peel@localhost';
}

export function formatReadableSmtpError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown SMTP error');
  if (/ECONNREFUSED/i.test(raw)) return 'Connection refused — check SMTP host and port.';
  if (/ETIMEDOUT|ESOCKET/i.test(raw)) return 'Connection timed out — check firewall, host, or TLS port.';
  if (/ENOTFOUND/i.test(raw)) return 'SMTP host could not be found (DNS error).';
  if (/535|Invalid login|Authentication|AUTH/i.test(raw)) {
    return 'Authentication failed — check SMTP username and password.';
  }
  if (/TLS|SSL|certificate|wrong version number/i.test(raw)) {
    return 'TLS handshake failed — try toggling TLS/SSL or switching between port 465 and 587.';
  }
  return raw.slice(0, 200);
}

export function getNotificationMatrix(
  handle: DatabaseHandle,
  ownerId: string
): NotificationPrefRow[] {
  const saved = handle.db
    .select()
    .from(notificationPreferences)
    .where(eq(notificationPreferences.ownerId, ownerId))
    .all();
  const byEvent = new Map(saved.map((r) => [r.eventType, r]));

  return NOTIFICATION_EVENTS.map((ev) => {
    const row = byEvent.get(ev.id);
    return {
      eventType: ev.id,
      label: ev.label,
      description: ev.description,
      inApp: row ? row.inApp : true,
      push: row ? row.push : false,
      email: row ? row.email : false,
      webhook: row ? row.webhook : false
    };
  });
}

export function saveNotificationPref(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    eventType: NotificationEventType;
    inApp: boolean;
    push: boolean;
    email: boolean;
    webhook: boolean;
  }
): void {
  const now = Date.now();
  handle.sqlite
    .prepare(
      `INSERT INTO notification_preferences (id, owner_id, event_type, in_app, push, email, webhook, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(owner_id, event_type) DO UPDATE SET
         in_app = excluded.in_app,
         push = excluded.push,
         email = excluded.email,
         webhook = excluded.webhook,
         updated_at = excluded.updated_at`
    )
    .run(
      randomUUID(),
      ownerId,
      input.eventType,
      input.inApp ? 1 : 0,
      input.push ? 1 : 0,
      input.email ? 1 : 0,
      input.webhook ? 1 : 0,
      now
    );
}

export function listInboxNotifications(
  handle: DatabaseHandle,
  ownerId: string,
  limit = 40
): InboxItem[] {
  return handle.db
    .select({
      id: inboxNotifications.id,
      eventType: inboxNotifications.eventType,
      title: inboxNotifications.title,
      body: inboxNotifications.body,
      url: inboxNotifications.url,
      readAt: inboxNotifications.readAt,
      createdAt: inboxNotifications.createdAt
    })
    .from(inboxNotifications)
    .where(eq(inboxNotifications.ownerId, ownerId))
    .orderBy(desc(inboxNotifications.createdAt))
    .limit(limit)
    .all();
}

export function getUnreadInboxCount(handle: DatabaseHandle, ownerId: string): number {
  const row = handle.sqlite
    .prepare('SELECT count(*) as c FROM inbox_notifications WHERE owner_id = ? AND read_at IS NULL')
    .get(ownerId) as { c: number };
  return row.c;
}

export function markInboxRead(
  handle: DatabaseHandle,
  ownerId: string,
  id?: string
): void {
  const now = Date.now();
  if (id) {
    handle.db
      .update(inboxNotifications)
      .set({ readAt: now })
      .where(and(eq(inboxNotifications.id, id), eq(inboxNotifications.ownerId, ownerId)))
      .run();
  } else {
    handle.db
      .update(inboxNotifications)
      .set({ readAt: now })
      .where(and(eq(inboxNotifications.ownerId, ownerId), isNull(inboxNotifications.readAt)))
      .run();
  }
}

export function listDeliveryLogs(
  handle: DatabaseHandle,
  ownerId: string,
  limit = 40
): DeliveryLogRow[] {
  return handle.db
    .select({
      id: notificationDeliveries.id,
      eventType: notificationDeliveries.eventType,
      channel: notificationDeliveries.channel,
      target: notificationDeliveries.target,
      status: notificationDeliveries.status,
      attempts: notificationDeliveries.attempts,
      httpStatus: notificationDeliveries.httpStatus,
      errorMessage: notificationDeliveries.errorMessage,
      createdAt: notificationDeliveries.createdAt
    })
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.ownerId, ownerId))
    .orderBy(desc(notificationDeliveries.createdAt))
    .limit(limit)
    .all();
}

function recordDelivery(
  handle: DatabaseHandle,
  ownerId: string,
  row: {
    eventType: string;
    channel: 'web_push' | 'email' | 'webhook';
    target?: string | null;
    dedupeKey?: string | null;
    status: 'sent' | 'failed' | 'queued_digest' | 'skipped_quiet';
    attempts?: number;
    httpStatus?: number | null;
    errorMessage?: string | null;
  }
): void {
  handle.db
    .insert(notificationDeliveries)
    .values({
      id: randomUUID(),
      ownerId,
      eventType: row.eventType,
      channel: row.channel,
      target: row.target ?? null,
      dedupeKey: row.dedupeKey ?? null,
      status: row.status,
      attempts: row.attempts ?? 1,
      httpStatus: row.httpStatus ?? null,
      errorMessage: row.errorMessage ?? null,
      createdAt: Date.now()
    })
    .run();
}

function hasAlreadyDeliveredChannel(
  handle: DatabaseHandle,
  ownerId: string,
  dedupeKey: string,
  channel: 'web_push' | 'email' | 'webhook'
): boolean {
  const row = handle.sqlite
    .prepare(
      `SELECT id FROM notification_deliveries
       WHERE owner_id = ? AND dedupe_key = ? AND channel = ? AND status IN ('sent', 'queued_digest')
       LIMIT 1`
    )
    .get(ownerId, dedupeKey, channel);
  if (row) return true;
  if (channel === 'web_push' || channel === 'email') {
    const legacy = handle.db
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
    if (legacy) return true;
  }
  return false;
}

/**
 * Emits a notification event through the Notification Center:
 * - Always deduplicates across restarts using SQLite constraints/logs.
 * - Inserts into the in-app inbox if enabled.
 * - Routes to enabled outbound channels (push, email, webhook) while respecting
 *   quiet hours, daily digest, and lock-screen privacy (`pushHideDetails`).
 */
export async function emitNotificationEvent(
  handle: DatabaseHandle,
  ownerId: string,
  event: {
    eventType: NotificationEventType;
    title: string;
    body: string;
    url?: string;
    dedupeKey?: string;
    bypassQuietHours?: boolean;
    now?: Date;
    pushSender?: (
      sub: { endpoint: string; keys: { p256dh: string; auth: string } },
      payload: string
    ) => Promise<unknown>;
  }
): Promise<{ inboxAdded: boolean; pushSent: number; emailSent: boolean; webhooksSent: number }> {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  if (!settings) {
    return { inboxAdded: false, pushSent: 0, emailSent: false, webhooksSent: 0 };
  }

  const matrix = getNotificationMatrix(handle, ownerId);
  const pref = matrix.find((m) => m.eventType === event.eventType);
  const targetUrl = event.url ?? '/';
  const now = event.now ?? new Date();

  let inboxAdded = false;
  if (pref?.inApp ?? true) {
    const res = handle.sqlite
      .prepare(
        `INSERT OR IGNORE INTO inbox_notifications
         (id, owner_id, event_type, title, body, url, dedupe_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        ownerId,
        event.eventType,
        event.title,
        event.body,
        targetUrl,
        event.dedupeKey ?? null,
        now.getTime()
      );
    inboxAdded = res.changes > 0;
  }

  const inQuiet =
    !event.bypassQuietHours &&
    settings.quietHoursEnabled &&
    isInQuietHours(now, settings.timezone, settings.quietHoursStart, settings.quietHoursEnd);

  let pushSent = 0;
  let emailSent = false;
  let webhooksSent = 0;

  // 1. Web Push
  if (pref?.push) {
    const deduped = event.dedupeKey
      ? hasAlreadyDeliveredChannel(handle, ownerId, event.dedupeKey, 'web_push')
      : false;
    if (!deduped) {
      if (inQuiet) {
        recordDelivery(handle, ownerId, {
          eventType: event.eventType,
          channel: 'web_push',
          dedupeKey: event.dedupeKey,
          status: 'skipped_quiet'
        });
      } else {
        const vapid = ensureVapidKeys(handle, ownerId);
        const subs = handle.db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.ownerId, ownerId))
          .all();
        if (vapid && subs.length > 0) {
          const contact = formatVapidSubject(settings.smtpFrom);
          webpush.setVapidDetails(contact, vapid.publicKey, vapid.privateKey);
          const unreadCount = getUnreadInboxCount(handle, ownerId);
          // Lock-screen privacy: hide amounts & payee/bill names by default
          const pushPayload = JSON.stringify({
            title: settings.pushHideDetails ? APP_NAME : event.title,
            body: settings.pushHideDetails
              ? 'You have a new update in Peel.'
              : event.body,
            url: targetUrl,
            badgeCount: unreadCount
          });

          for (const sub of subs) {
            try {
              const sendPush = event.pushSender ?? webpush.sendNotification;
              await sendPush(
                { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                pushPayload
              );
              pushSent += 1;
              handle.db
                .update(pushSubscriptions)
                .set({ lastUsedAt: Date.now() })
                .where(eq(pushSubscriptions.id, sub.id))
                .run();
              recordDelivery(handle, ownerId, {
                eventType: event.eventType,
                channel: 'web_push',
                target: sub.deviceName,
                dedupeKey: event.dedupeKey,
                status: 'sent',
                httpStatus: 201
              });
            } catch (err: unknown) {
              const statusCode =
                typeof err === 'object' && err !== null && 'statusCode' in err
                  ? Number((err as { statusCode: number }).statusCode)
                  : 0;
              if (statusCode === 404 || statusCode === 410) {
                deletePushSubscription(handle, ownerId, sub.endpoint);
              }
              recordDelivery(handle, ownerId, {
                eventType: event.eventType,
                channel: 'web_push',
                target: sub.deviceName,
                dedupeKey: event.dedupeKey,
                status: 'failed',
                httpStatus: statusCode || null,
                errorMessage: err instanceof Error ? err.message.slice(0, 180) : 'Push failed'
              });
            }
          }
        }
      }
    }
  }

  // 2. Email (SMTP)
  if (
    pref?.email &&
    settings.notifyEmailEnabled &&
    settings.smtpHost &&
    settings.smtpPort &&
    settings.smtpFrom &&
    settings.smtpTo
  ) {
    const deduped = event.dedupeKey
      ? hasAlreadyDeliveredChannel(handle, ownerId, event.dedupeKey, 'email')
      : false;
    if (!deduped) {
      if (inQuiet) {
        recordDelivery(handle, ownerId, {
          eventType: event.eventType,
          channel: 'email',
          target: settings.smtpTo,
          dedupeKey: event.dedupeKey,
          status: 'skipped_quiet'
        });
      } else if (settings.dailyDigestEnabled && !event.bypassQuietHours && event.eventType !== 'backup_failed') {
        recordDelivery(handle, ownerId, {
          eventType: event.eventType,
          channel: 'email',
          target: settings.smtpTo,
          dedupeKey: event.dedupeKey,
          status: 'queued_digest'
        });
      } else {
        const res = await sendSmtpEmail(settings, {
          subject: `${APP_NAME}: ${event.title}`,
          text: event.body
        });
        emailSent = res.ok;
        recordDelivery(handle, ownerId, {
          eventType: event.eventType,
          channel: 'email',
          target: settings.smtpTo,
          dedupeKey: event.dedupeKey,
          status: res.ok ? 'sent' : 'failed',
          attempts: res.attempts,
          errorMessage: res.error
        });
      }
    }
  }

  // 3. Webhooks
  if (pref?.webhook) {
    const deduped = event.dedupeKey
      ? hasAlreadyDeliveredChannel(handle, ownerId, event.dedupeKey, 'webhook')
      : false;
    if (!deduped) {
      if (inQuiet) {
        recordDelivery(handle, ownerId, {
          eventType: event.eventType,
          channel: 'webhook',
          dedupeKey: event.dedupeKey,
          status: 'skipped_quiet'
        });
      } else {
        const activeHooks = handle.db
          .select()
          .from(webhooks)
          .where(and(eq(webhooks.ownerId, ownerId), eq(webhooks.enabled, true)))
          .all();
        for (const hook of activeHooks) {
          const res = await deliverSingleWebhook(hook, {
            eventType: event.eventType,
            title: event.title,
            body: event.body,
            url: targetUrl
          });
          if (res.ok) webhooksSent += 1;
          recordDelivery(handle, ownerId, {
            eventType: event.eventType,
            channel: 'webhook',
            target: hook.name,
            dedupeKey: event.dedupeKey,
            status: res.ok ? 'sent' : 'failed',
            attempts: res.attempts,
            httpStatus: res.httpStatus,
            errorMessage: res.error
          });
        }
      }
    }
  }

  return { inboxAdded, pushSent, emailSent, webhooksSent };
}

export async function sendSmtpEmail(
  settings: {
    smtpHost: string | null;
    smtpPort: number | null;
    smtpUser: string | null;
    smtpPassEnc: string | null;
    smtpFrom: string | null;
    smtpTo: string | null;
    smtpSecure: boolean;
  },
  mail: { subject: string; text: string },
  options?: { maxAttempts?: number }
): Promise<{ ok: boolean; attempts: number; error: string | null }> {
  if (!settings.smtpHost || !settings.smtpPort || !settings.smtpFrom || !settings.smtpTo) {
    return { ok: false, attempts: 0, error: 'Complete SMTP host, port, From, and To addresses first.' };
  }
  const maxAttempts = options?.maxAttempts ?? 2;
  let lastError: string | null = null;

  let password: string | undefined;
  if (settings.smtpPassEnc) {
    try {
      password = decryptSecret(settings.smtpPassEnc);
    } catch {
      return {
        ok: false,
        attempts: 0,
        error: 'Could not decrypt saved SMTP password — check SECRETS_KEY or re-save SMTP settings.'
      };
    }
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const transport = nodemailer.createTransport({
        host: settings.smtpHost,
        port: settings.smtpPort,
        secure: settings.smtpSecure,
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        ...(settings.smtpUser ? { auth: { user: settings.smtpUser, pass: password ?? '' } } : {})
      });
      await transport.sendMail({
        from: settings.smtpFrom,
        to: settings.smtpTo,
        subject: mail.subject,
        text: mail.text
      });
      return { ok: true, attempts: attempt, error: null };
    } catch (err) {
      lastError = formatReadableSmtpError(err);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  }
  return { ok: false, attempts: maxAttempts, error: lastError };
}

export async function sendTestEmail(
  handle: DatabaseHandle,
  ownerId: string
): Promise<{ ok: boolean; error: string | null }> {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  if (!settings) return { ok: false, error: 'Settings not found.' };
  const res = await sendSmtpEmail(
    settings,
    {
      subject: `${APP_NAME}: Test email`,
      text: 'This is a test email from your self-hosted Peel instance. Your SMTP settings are working.'
    },
    { maxAttempts: 1 }
  );
  recordDelivery(handle, ownerId, {
    eventType: 'test',
    channel: 'email',
    target: settings.smtpTo,
    status: res.ok ? 'sent' : 'failed',
    attempts: res.attempts,
    errorMessage: res.error
  });
  return { ok: res.ok, error: res.error };
}

export async function sendTestPushToDevice(
  handle: DatabaseHandle,
  ownerId: string,
  subscriptionId: string,
  pushSender?: (
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string
  ) => Promise<unknown>
): Promise<{ ok: boolean; error: string | null; removedDead?: boolean }> {
  const sub = handle.db
    .select()
    .from(pushSubscriptions)
    .where(and(eq(pushSubscriptions.id, subscriptionId), eq(pushSubscriptions.ownerId, ownerId)))
    .get();
  if (!sub) return { ok: false, error: 'Push device not found.' };

  const vapid = ensureVapidKeys(handle, ownerId);
  if (!vapid) return { ok: false, error: 'Configure SECRETS_KEY in .env first.' };

  const settings = handle.db
    .select({ smtpFrom: userSettings.smtpFrom, pushHideDetails: userSettings.pushHideDetails })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  webpush.setVapidDetails(formatVapidSubject(settings?.smtpFrom), vapid.publicKey, vapid.privateKey);
  try {
    const sendPush = pushSender ?? webpush.sendNotification;
    await sendPush(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({
        title: APP_NAME,
        body: 'Test notification — Web Push is working on this device.',
        url: '/settings#connections'
      })
    );
    handle.db
      .update(pushSubscriptions)
      .set({ lastUsedAt: Date.now() })
      .where(eq(pushSubscriptions.id, sub.id))
      .run();
    recordDelivery(handle, ownerId, {
      eventType: 'test',
      channel: 'web_push',
      target: sub.deviceName,
      status: 'sent',
      httpStatus: 201
    });
    return { ok: true, error: null };
  } catch (err: unknown) {
    const statusCode =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode: number }).statusCode)
        : 0;
    let removedDead = false;
    if (statusCode === 404 || statusCode === 410) {
      deletePushSubscription(handle, ownerId, sub.endpoint);
      removedDead = true;
    }
    const msg = removedDead
      ? 'Subscription expired and was removed automatically.'
      : err instanceof Error
        ? err.message.slice(0, 180)
        : 'Push delivery failed.';
    recordDelivery(handle, ownerId, {
      eventType: 'test',
      channel: 'web_push',
      target: sub.deviceName,
      status: 'failed',
      httpStatus: statusCode || null,
      errorMessage: msg
    });
    return { ok: false, error: msg, removedDead };
  }
}

/**
 * Bundles any `queued_digest` email deliveries into a single daily digest email once per day
 * at or after `settings.dailyDigestHour` (in the user's timezone), deduplicated across restarts.
 */
export async function flushDailyEmailDigest(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  now = new Date()
): Promise<{ sent: boolean; itemCount: number }> {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  if (!settings || !settings.dailyDigestEnabled || !settings.notifyEmailEnabled) {
    return { sent: false, itemCount: 0 };
  }

  let localHour = now.getUTCHours();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timezone,
      hour: '2-digit',
      hour12: false
    }).formatToParts(now);
    localHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  } catch {
    localHour = now.getUTCHours();
  }
  if (localHour < settings.dailyDigestHour) {
    return { sent: false, itemCount: 0 };
  }

  const digestDedupeKey = `daily_digest:${today}`;
  if (hasAlreadyDeliveredChannel(handle, ownerId, digestDedupeKey, 'email')) {
    return { sent: false, itemCount: 0 };
  }

  const queued = handle.db
    .select()
    .from(notificationDeliveries)
    .where(
      and(
        eq(notificationDeliveries.ownerId, ownerId),
        eq(notificationDeliveries.channel, 'email'),
        eq(notificationDeliveries.status, 'queued_digest')
      )
    )
    .all();
  if (queued.length === 0) {
    return { sent: false, itemCount: 0 };
  }

  const lines = queued.map((q, i) => `${i + 1}. [${q.eventType}] ${q.dedupeKey ?? 'update'}`);
  const res = await sendSmtpEmail(settings, {
    subject: `${APP_NAME}: Daily digest (${today})`,
    text: `Here is your Peel daily digest (${queued.length} items):\n\n${lines.join('\n')}`
  });

  recordDelivery(handle, ownerId, {
    eventType: 'daily_digest',
    channel: 'email',
    target: settings.smtpTo,
    dedupeKey: digestDedupeKey,
    status: res.ok ? 'sent' : 'failed',
    attempts: res.attempts,
    errorMessage: res.error
  });

  if (res.ok) {
    for (const q of queued) {
      handle.db
        .update(notificationDeliveries)
        .set({ status: 'sent' })
        .where(eq(notificationDeliveries.id, q.id))
        .run();
    }
  }

  return { sent: res.ok, itemCount: queued.length };
}
