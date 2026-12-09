import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { listDebtsWithPayments } from '#lib/server/queries/debts';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  getMonthSummary,
  listAvailableMonths,
  listTransactionsPage
} from '#lib/server/queries/transactions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, parent }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);
  const currentMonth = today.slice(0, 7);

  const typeParam = url.searchParams.get('type') ?? 'all';
  const type =
    typeParam === 'income' || typeParam === 'expense' || typeParam === 'transfer'
      ? typeParam
      : 'all';

  const categoryId = url.searchParams.get('categoryId') || null;
  const accountId = url.searchParams.get('accountId') || null;
  const monthParam = url.searchParams.get('month');
  const month = monthParam === 'all' ? null : monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth;
  const q = url.searchParams.get('q')?.trim() || null;

  const { accounts } = await parent();
  const spendableBalanceCents = accounts
    .filter((a) => a.isSpendable)
    .reduce((sum, a) => sum + a.balanceCents, 0);

  const page = listTransactionsPage(handle, ownerId, {
    type,
    categoryId,
    accountId,
    month,
    q,
    limit: 30
  });

  const summary = getMonthSummary(handle, ownerId, month, spendableBalanceCents);
  const overview = getOwnerFinancialOverview(handle, ownerId, today, {
    horizonMonths: 1,
    preloadedAccounts: accounts
  });
  const availableMonths = listAvailableMonths(handle, ownerId, currentMonth);
  const debts = listDebtsWithPayments(handle, ownerId);

  return {
    initialPage: page,
    summary,
    safeToSpendCents: overview.safeToSpend.safeToSpendCents,
    availableMonths,
    debts,
    filters: {
      type,
      categoryId: categoryId ?? '',
      accountId: accountId ?? '',
      month: month ?? 'all',
      q: q ?? ''
    }
  };
};
