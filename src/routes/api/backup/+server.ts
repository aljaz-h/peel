import { todayInTimezone } from '#lib/domain/dates';
import { exportOwnerBackup } from '#lib/server/backup';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const handle = getDbHandle();
  const payload = exportOwnerBackup(handle, ownerId);

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="peel-backup-${today}.json"`,
      'cache-control': 'no-store'
    }
  });
};
