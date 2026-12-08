import { todayInTimezone } from '#lib/domain/dates';
import { buildBackupArchive } from '#lib/server/backup/zip';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const handle = getDbHandle();
  const archive = buildBackupArchive(handle, ownerId);

  return new Response(new Uint8Array(archive.bytes), {
    status: 200,
    headers: {
      'content-type': archive.contentType,
      'content-disposition': `attachment; filename="peel-backup-${today}.${archive.extension}"`,
      'cache-control': 'no-store'
    }
  });
};
