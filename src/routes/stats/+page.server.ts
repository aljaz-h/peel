import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { getStatsSummary, type StatsPeriod } from '#lib/server/queries/stats';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
  const periodParam = url.searchParams.get('period');
  const period: StatsPeriod =
    periodParam === '3months' || periodParam === 'year' ? periodParam : 'month';

  const today = todayInTimezone(locals.settings.timezone);
  const stats = getStatsSummary(
    getDbHandle(),
    locals.user!.id,
    today,
    period,
    locals.settings.locale
  );

  return { stats };
};
