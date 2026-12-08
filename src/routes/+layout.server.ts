import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
  if (!locals.user) {
    return {
      user: null,
      settings: locals.settings,
      accounts: [],
      categories: [],
      today: todayInTimezone(locals.settings.timezone)
    };
  }

  const handle = getDbHandle();
  const ownerId = locals.user.id;
  const accounts = listAccountsWithBalances(handle, ownerId, false).map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    isSpendable: a.isSpendable,
    balanceCents: a.balanceCents
  }));
  const categories = listCategories(handle, ownerId, false).map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind
  }));

  return {
    user: locals.user,
    settings: locals.settings,
    accounts,
    categories,
    today: todayInTimezone(locals.settings.timezone)
  };
};
