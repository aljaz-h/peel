import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { getMonthSummary } from '#lib/server/queries/transactions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);
  const currentMonth = today.slice(0, 7);

  const summary = getMonthSummary(handle, ownerId, currentMonth);

  return {
    currentMonth,
    summary
  };
};
