import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { getCategoryLimitsForMonth } from '#lib/server/queries/planning';
import { getStatsSummary, type StatsPeriod } from '#lib/server/queries/stats';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
  const periodParam = url.searchParams.get('period');
  const period: StatsPeriod =
    periodParam === '3months' || periodParam === 'year' ? periodParam : 'month';

  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const stats = getStatsSummary(handle, ownerId, today, period, locals.settings.locale);
  const categoryLimits = getCategoryLimitsForMonth(handle, ownerId, today.slice(0, 7));

  return { stats, categoryLimits };
};
