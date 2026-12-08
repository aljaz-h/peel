/**
 * Calendar date utilities using YYYY-MM-DD strings exclusively.
 * Zero local-timezone drift for date math; user's IANA timezone is only used
 * to compute "today".
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid month: ${month}`);
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseIsoDate(dateStr: string): CalendarDateParts {
  const match = ISO_DATE_RE.exec(dateStr);
  if (!match) {
    throw new RangeError(`Invalid YYYY-MM-DD date: "${dateStr}"`);
  }
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Invalid calendar date: "${dateStr}"`);
  }
  return { year, month, day };
}

export function isValidIsoDate(dateStr: string): boolean {
  try {
    parseIsoDate(dateStr);
    return true;
  } catch {
    return false;
  }
}

export function formatIsoDate(year: number, month: number, day: number): string {
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new RangeError(`Invalid date: ${year}-${month}-${day}`);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function compareIsoDates(a: string, b: string): -1 | 0 | 1 {
  parseIsoDate(a);
  parseIsoDate(b);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Add calendar days using UTC noon epoch arithmetic (immune to DST shifts).
 */
export function addDays(dateStr: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new RangeError(`days must be an integer, got ${days}`);
  }
  const { year, month, day } = parseIsoDate(dateStr);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return formatIsoDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * Signed whole-day difference: diffDays('2026-12-20', '2026-12-08') === 12.
 */
export function diffDays(laterDate: string, earlierDate: string): number {
  const a = parseIsoDate(laterDate);
  const b = parseIsoDate(earlierDate);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msA - msB) / 86_400_000);
}

/**
 * Advance by `months` months while anchoring to `anchorDay` (1..31).
 * A monthly item anchored on the 31st uses the last day of shorter months
 * (e.g. Feb 28 / Feb 29 in leap years, Apr 30), then returns to the 31st in 31-day months.
 */
export function addMonthsAnchored(anchorDate: string, monthsToAdd: number): string {
  if (!Number.isInteger(monthsToAdd)) {
    throw new RangeError(`monthsToAdd must be an integer, got ${monthsToAdd}`);
  }
  const { year, month, day: anchorDay } = parseIsoDate(anchorDate);
  const totalMonths = year * 12 + (month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return formatIsoDate(targetYear, targetMonth, clampedDay);
}

/**
 * Advance by `years` years while anchoring to the original month/day
 * (e.g. 2024-02-29 + 1 year -> 2025-02-28; + 4 years -> 2028-02-29).
 */
export function addYearsAnchored(anchorDate: string, yearsToAdd: number): string {
  return addMonthsAnchored(anchorDate, yearsToAdd * 12);
}

/**
 * Return today's YYYY-MM-DD in the user's IANA timezone (defaults to UTC if invalid).
 */
export function todayInTimezone(timeZone = 'UTC', now: Date = new Date()): string {
  let tz = timeZone;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
  } catch {
    tz = 'UTC';
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function formatShortDate(dateStr: string, locale = 'en-IE'): string {
  const { year, month, day } = parseIsoDate(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(dt);
}
