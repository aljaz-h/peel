import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { getUnreadInboxCount } from '#lib/server/notifications/center';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import { listFavorites } from '#lib/server/queries/favorites';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
  if (!locals.user) {
    return {
      user: null,
      settings: locals.settings,
      accounts: [],
      categories: [],
      favorites: [],
      unreadNotifications: 0,
      today: todayInTimezone(locals.settings.timezone)
    };
  }

  const handle = getDbHandle();
  const ownerId = locals.user.id;
  const accounts = listAccountsWithBalances(handle, ownerId, false);
  const categories = listCategories(handle, ownerId, false).map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind
  }));
  const favorites = listFavorites(handle, ownerId);
  const unreadNotifications = getUnreadInboxCount(handle, ownerId);

  return {
    user: locals.user,
    settings: locals.settings,
    accounts,
    categories,
    favorites,
    unreadNotifications,
    today: todayInTimezone(locals.settings.timezone)
  };
};
