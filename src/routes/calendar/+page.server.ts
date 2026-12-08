import {
  addMonthsAnchored,
  daysInMonth,
  formatIsoDate,
  parseIsoDate,
  todayInTimezone
} from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { listOccurrencesInRange } from '#lib/server/queries/recurring';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const monthParam = url.searchParams.get('month');
  const activeMonth =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : today.slice(0, 7);

  const [year, month] = activeMonth.split('-').map((n) => Number.parseInt(n, 10)) as [
    number,
    number
  ];
  const lastDay = daysInMonth(year, month);
  const fromDate = formatIsoDate(year, month, 1);
  const toDate = formatIsoDate(year, month, lastDay);

  const prevMonth = addMonthsAnchored(fromDate, -1).slice(0, 7);
  const nextMonth = addMonthsAnchored(fromDate, 1).slice(0, 7);

  // Compute Monday-first leading blank cells (0..6)
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const leadingEmpty = (firstDow + 6) % 7;

  const occurrences = listOccurrencesInRange(getDbHandle(), ownerId, fromDate, toDate, today);

  return {
    today,
    activeMonth,
    year,
    month,
    daysInMonth: lastDay,
    leadingEmpty,
    prevMonth,
    nextMonth,
    occurrences,
    todayDay: parseIsoDate(today).day
  };
};
