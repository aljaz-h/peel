import {
  buildOwnerIcsFeed,
  findOwnerByCalendarToken
} from '#lib/server/connections/calendar-feed';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params }) => {
  const rawToken = params.token.replace(/\.ics$/i, '');
  const handle = getDbHandle();
  const owner = findOwnerByCalendarToken(handle, rawToken);
  if (!owner) {
    return new Response('Not found', { status: 404 });
  }

  const ics = buildOwnerIcsFeed(handle, owner);
  return new Response(ics, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="peel-bills.ics"',
      'cache-control': 'private, max-age=300'
    }
  });
};
