import { json } from '@sveltejs/kit';
import { todayInTimezone } from '#lib/domain/dates';
import { authenticateBearerToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import { listEnrichedRecurringRules } from '#lib/server/queries/recurring';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ request }) => {
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) return json({ error: 'Unauthorized' }, { status: 401 });
  if (!auth.scopeRead) return json({ error: 'Forbidden: read scope required' }, { status: 403 });

  const today = todayInTimezone(auth.timezone);
  const rules = listEnrichedRecurringRules(handle, auth.ownerId, today);
  return json({
    currencyCode: auth.currencyCode,
    today,
    bills: rules
  });
};
