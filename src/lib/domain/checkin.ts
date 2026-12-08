import { parseIsoDate } from './dates';

/**
 * Returns an ISO-style week key (`YYYY-Www`) for a YYYY-MM-DD date (UTC).
 */
export function getIsoWeekKey(isoDate: string): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day));
  // ISO week date: Thursday determines the year
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Determines whether the optional weekly check-in prompt should appear on Home today.
 * - Off by default (`enabled === false` -> always false).
 * - Once completed or skipped for the current ISO week, stays quiet until next week.
 */
export function isWeeklyCheckinDue(input: {
  enabled: boolean;
  today: string;
  lastCheckinWeekKey: string | null;
}): boolean {
  if (!input.enabled) return false;
  const currentWeek = getIsoWeekKey(input.today);
  return input.lastCheckinWeekKey !== currentWeek;
}
