import { json } from '@sveltejs/kit';
import { shouldUseSecureCookie } from '#lib/server/auth/session';
import { restoreOwnerBackup } from '#lib/server/backup';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
  const ownerId = locals.user!.id;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON backup file.' }, { status: 400 });
  }

  const handle = getDbHandle();
  try {
    const counts = restoreOwnerBackup(handle, ownerId, body);
    const restoredTheme = (body as { settings?: { theme?: string } })?.settings?.theme;
    if (restoredTheme === 'dark' || restoredTheme === 'light' || restoredTheme === 'system') {
      cookies.set('peel_theme', restoredTheme, {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        secure: shouldUseSecureCookie(url, request.headers),
        maxAge: 60 * 60 * 24 * 365
      });
    }
    return json({ ok: true, restored: counts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid backup file.';
    return json({ error: `Could not restore backup: ${message}` }, { status: 400 });
  }
};
