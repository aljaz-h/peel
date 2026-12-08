import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { addDays, todayInTimezone } from '#lib/domain/dates';
import { formatCents } from '#lib/domain/money';
import type { DatabaseHandle } from '../db';
import { userSettings } from '../db/schema';
import { listOccurrencesInRange } from '../queries/recurring';

function hashFeedToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function rotateCalendarFeedToken(handle: DatabaseHandle, ownerId: string): string {
  const raw = randomBytes(24).toString('hex');
  const hash = hashFeedToken(raw);
  handle.db
    .update(userSettings)
    .set({ calendarFeedTokenHash: hash, updatedAt: Date.now() })
    .where(eq(userSettings.ownerId, ownerId))
    .run();
  return raw;
}

export function revokeCalendarFeedToken(handle: DatabaseHandle, ownerId: string): void {
  handle.db
    .update(userSettings)
    .set({ calendarFeedTokenHash: null, updatedAt: Date.now() })
    .where(eq(userSettings.ownerId, ownerId))
    .run();
}

export function findOwnerByCalendarToken(
  handle: DatabaseHandle,
  rawToken: string
): {
  ownerId: string;
  timezone: string;
  currencyCode: string;
  locale: string;
  hideAmounts: boolean;
} | null {
  if (!rawToken || rawToken.length < 16) return null;
  const hash = hashFeedToken(rawToken);
  const row = handle.db
    .select({
      ownerId: userSettings.ownerId,
      timezone: userSettings.timezone,
      currencyCode: userSettings.currencyCode,
      locale: userSettings.locale,
      hideAmounts: userSettings.calendarFeedHideAmounts
    })
    .from(userSettings)
    .where(eq(userSettings.calendarFeedTokenHash, hash))
    .get();
  return row ?? null;
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function isoToIcsDate(iso: string): string {
  return iso.replace(/-/g, '');
}

/**
 * Generates an RFC 5545 `.ics` calendar feed of upcoming bills, subscriptions, and paydays
 * for the next 180 days. Amounts are hidden by default (`hideAmounts = true`).
 */
export function buildOwnerIcsFeed(
  handle: DatabaseHandle,
  owner: {
    ownerId: string;
    timezone: string;
    currencyCode: string;
    locale: string;
    hideAmounts: boolean;
  }
): string {
  const today = todayInTimezone(owner.timezone);
  const start = addDays(today, -7);
  const end = addDays(today, 180);
  const occs = listOccurrencesInRange(handle, owner.ownerId, start, end, today);

  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Peel//Personal Finance//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Peel Bills & Paydays'
  ];

  for (const occ of occs) {
    const kindLabel = occ.kind === 'income' ? 'Payday' : 'Bill';
    const amountSuffix = owner.hideAmounts
      ? ''
      : ` — ${formatCents(occ.amountCents, { currencyCode: owner.currencyCode, locale: owner.locale })}`;
    const summary = `${occ.ruleName}${amountSuffix}`;
    const nextDay = addDays(occ.effectiveDueDate, 1);
    const uid = `${occ.ruleId}-${occ.originalDueDate}@peel.local`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${isoToIcsDate(occ.effectiveDueDate)}`);
    lines.push(`DTEND;VALUE=DATE:${isoToIcsDate(nextDay)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(
      `DESCRIPTION:${escapeIcsText(`${kindLabel} tracked in Peel${occ.isPaid ? ' (Paid)' : ''}.`)}`
    );
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
