import { json } from '@sveltejs/kit';
import { APP_NAME } from '#lib/config';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
  const { sqlite } = getDbHandle();
  sqlite.prepare('SELECT 1').get();
  return json({ status: 'ok', app: APP_NAME });
};
