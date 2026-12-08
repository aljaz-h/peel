import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { getMonthSummary } from '#lib/server/queries/transactions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);
  const currentMonth = today.slice(0, 7);

  const { accounts } = await parent();
  const spendableBalanceCents = accounts
    .filter((a) => a.isSpendable)
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const summary = getMonthSummary(handle, ownerId, currentMonth, spendableBalanceCents);

  return {
    currentMonth,
    summary
  };
};
