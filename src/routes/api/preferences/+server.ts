import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { shouldUseSecureCookie } from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const WidgetEntrySchema = z.object({
  id: z.string().min(1).max(40),
  visible: z.boolean(),
  size: z.enum(['sm', 'md', 'lg'])
});

const GridItemSchema = z.object({
  id: z.string().min(1).max(40),
  x: z.number().int().min(0).max(11),
  y: z.number().int().min(0).max(200),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(20),
  visible: z.boolean()
});

const DesktopGridV2Schema = z.object({
  version: z.literal(2),
  cols: z.literal(12),
  mode: z.enum(['auto', 'custom']).optional(),
  items: z.array(GridItemSchema).max(30)
});

const PreferencesSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']).optional(),
  themePreset: z.enum(['peel', 'mono', 'amoled']).optional(),
  accentColor: z.enum(['lime', 'sky', 'amber', 'mint', 'coral']).optional(),
  layoutWidth: z.enum(['narrow', 'comfortable', 'wide', 'full']).optional(),
  blurAmounts: z.boolean().optional(),
  homeLayoutDesktop: z.union([DesktopGridV2Schema, z.array(WidgetEntrySchema).max(30)]).nullable().optional(),
  homeLayoutMobile: z.array(WidgetEntrySchema).max(30).nullable().optional()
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

  const cookieOpts = {
    path: '/',
    httpOnly: false,
    sameSite: 'lax' as const,
    secure: shouldUseSecureCookie(url, request.headers),
    maxAge: 60 * 60 * 24 * 365
  };

  const updates: Partial<typeof userSettings.$inferInsert> = {
    updatedAt: Date.now()
  };

  if (parsed.data.theme !== undefined) {
    updates.theme = parsed.data.theme;
    cookies.set('peel_theme', parsed.data.theme, cookieOpts);
  }

  if (parsed.data.themePreset !== undefined) {
    updates.themePreset = parsed.data.themePreset;
    cookies.set('peel_preset', parsed.data.themePreset, cookieOpts);
  }

  if (parsed.data.accentColor !== undefined) {
    updates.accentColor = parsed.data.accentColor;
    cookies.set('peel_accent', parsed.data.accentColor, cookieOpts);
  }

  if (parsed.data.layoutWidth !== undefined) {
    updates.layoutWidth = parsed.data.layoutWidth;
  }

  if (parsed.data.blurAmounts !== undefined) {
    updates.blurAmounts = parsed.data.blurAmounts;
  }

  if (parsed.data.homeLayoutDesktop !== undefined) {
    updates.homeLayoutDesktop =
      parsed.data.homeLayoutDesktop === null ? null : JSON.stringify(parsed.data.homeLayoutDesktop);
  }

  if (parsed.data.homeLayoutMobile !== undefined) {
    updates.homeLayoutMobile =
      parsed.data.homeLayoutMobile === null ? null : JSON.stringify(parsed.data.homeLayoutMobile);
  }

  const db = getDb();
  db.update(userSettings)
    .set(updates)
    .where(eq(userSettings.ownerId, locals.user.id))
    .run();

  return json({
    ok: true,
    theme: parsed.data.theme ?? locals.settings.theme,
    themePreset: parsed.data.themePreset ?? locals.settings.themePreset,
    accentColor: parsed.data.accentColor ?? locals.settings.accentColor,
    layoutWidth: parsed.data.layoutWidth ?? locals.settings.layoutWidth,
    blurAmounts: parsed.data.blurAmounts ?? locals.settings.blurAmounts
  });
};
