import { json } from '@sveltejs/kit';
import { todayInTimezone } from '#lib/domain/dates';
import { authenticateBearerToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request }) => {
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) return json({ error: 'Unauthorized' }, { status: 401 });
  if (!auth.scopeRead) return json({ error: 'Forbidden: read scope required' }, { status: 403 });

  const today = todayInTimezone(auth.timezone);
  const ov = getOwnerFinancialOverview(handle, auth.ownerId, today, { horizonMonths: 1 });
  return json({
    currencyCode: auth.currencyCode,
    today,
    ...ov.safeToSpend
  });
};
