import { json } from '@sveltejs/kit';
import { todayInTimezone } from '#lib/domain/dates';
import { authenticateBearerToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request }) => {
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) return json({ error: 'Unauthorized' }, { status: 401 });
  if (!auth.scopeRead) return json({ error: 'Forbidden: read scope required' }, { status: 403 });

  const accounts = listAccountsWithBalances(handle, auth.ownerId, false);
  return json({
    currencyCode: auth.currencyCode,
    today: todayInTimezone(auth.timezone),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balanceCents: a.balanceCents,
      isSpendable: a.isSpendable
    }))
  });
};
