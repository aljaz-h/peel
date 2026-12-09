import { json } from '@sveltejs/kit';
import { shouldUseSecureCookie } from '#lib/server/auth/session';
import { restoreBackupFromBytes } from '#lib/server/backup/zip';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
  const ownerId = locals.user!.id;
  const contentLen = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (Number.isFinite(contentLen) && contentLen > 105 * 1024 * 1024) {
    return json({ error: 'Backup file exceeds maximum allowed size (100 MB).' }, { status: 413 });
  }
  const contentType = request.headers.get('content-type') ?? '';
  let rawBytes: Buffer;

  try {
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        return json({ error: 'Please select a .json or .zip backup file.' }, { status: 400 });
      }
      rawBytes = Buffer.from(await file.arrayBuffer());
    } else {
      rawBytes = Buffer.from(await request.arrayBuffer());
    }
  } catch {
    return json({ error: 'Could not read backup file.' }, { status: 400 });
  }

  const handle = getDbHandle();
  try {
    const { restored, restoredTheme, restoredReceipts } = restoreBackupFromBytes(
      handle,
      ownerId,
      rawBytes
    );
    if (restoredTheme === 'dark' || restoredTheme === 'light' || restoredTheme === 'system') {
      cookies.set('peel_theme', restoredTheme, {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        secure: shouldUseSecureCookie(url, request.headers),
        maxAge: 60 * 60 * 24 * 365
      });
    }
    return json({ ok: true, restored, restoredReceipts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid backup file.';
    return json({ error: `Could not restore backup: ${message}` }, { status: 400 });
  }
};
