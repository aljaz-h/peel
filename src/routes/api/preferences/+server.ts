import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { shouldUseSecureCookie } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const PreferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  blurAmounts: z.boolean().optional()
});

export const POST: RequestHandler = async ({ request, locals, cookies, url }) => {
  if (!locals.user) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = PreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: 'Invalid preferences payload' }, { status: 400 });
  }

  const updates: Partial<typeof userSettings.$inferInsert> = {
    updatedAt: Date.now()
  };

  if (parsed.data.theme !== undefined) {
    updates.theme = parsed.data.theme;
    cookies.set('peel_theme', parsed.data.theme, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      secure: shouldUseSecureCookie(url, request.headers),
      maxAge: 60 * 60 * 24 * 365
    });
  }

  if (parsed.data.blurAmounts !== undefined) {
    updates.blurAmounts = parsed.data.blurAmounts;
  }

  const db = getDb();
  db.update(userSettings)
    .set(updates)
    .where(eq(userSettings.ownerId, locals.user.id))
    .run();

  return json({
    ok: true,
    theme: parsed.data.theme ?? locals.settings.theme,
    blurAmounts: parsed.data.blurAmounts ?? locals.settings.blurAmounts
  });
};
