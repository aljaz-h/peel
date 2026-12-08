import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getCurrencyOption, MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';
import {
  clearSessionCookie,
  createSession,
  deleteAllUserSessions,
  deleteSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import { users, userSettings } from '#lib/server/db/schema';
import type { Actions } from './$types';

const allowedCurrencies = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));

const LooksSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']),
  currencyCode: z.string().refine((code) => allowedCurrencies.has(code), 'Invalid currency.'),
  blurAmounts: z.boolean()
});

const PasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
    .max(256, 'Password is too long.')
});

export const actions: Actions = {
  saveLooks: async ({ request, locals, cookies, url }) => {
    const ownerId = locals.user!.id;
    const formData = await request.formData();

    const parsed = LooksSchema.safeParse({
      theme: String(formData.get('theme') ?? 'dark'),
      currencyCode: String(formData.get('currencyCode') ?? 'EUR'),
      blurAmounts: formData.get('blurAmounts') === 'true'
    });

    if (!parsed.success) {
      return fail(400, { looksError: 'Please check your settings.' });
    }

    const currency = getCurrencyOption(parsed.data.currencyCode);
    const db = getDb();
    db.update(userSettings)
      .set({
        theme: parsed.data.theme,
        currencyCode: currency.code,
        locale: currency.locale,
        blurAmounts: parsed.data.blurAmounts,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, ownerId))
      .run();

    cookies.set('peel_theme', parsed.data.theme, {
      path: '/',
      httpOnly: false,
      sameSite: 'lax',
      secure: shouldUseSecureCookie(url, request.headers),
      maxAge: 60 * 60 * 24 * 365
    });

    return { looksSaved: true };
  },

  changePassword: async ({ request, locals, cookies, url }) => {
    const ownerId = locals.user!.id;
    const formData = await request.formData();

    const parsed = PasswordSchema.safeParse({
      currentPassword: String(formData.get('currentPassword') ?? ''),
      newPassword: String(formData.get('newPassword') ?? '')
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      return fail(400, {
        passwordErrors: {
          currentPassword: flat.currentPassword?.[0] ?? null,
          newPassword: flat.newPassword?.[0] ?? null
        }
      });
    }

    const db = getDb();
    const user = db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, ownerId))
      .get();

    if (!user || !(await verifyPassword(user.passwordHash, parsed.data.currentPassword))) {
      return fail(400, {
        passwordErrors: {
          currentPassword: 'Current password is incorrect.',
          newPassword: null
        }
      });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    db.update(users)
      .set({ passwordHash: newHash, updatedAt: Date.now() })
      .where(eq(users.id, ownerId))
      .run();

    // Invalidate all existing sessions and issue a fresh one
    deleteAllUserSessions(db, ownerId);
    const session = createSession(db, ownerId, true);
    const secure = shouldUseSecureCookie(url, request.headers);
    setSessionCookie(cookies, session.token, session.expiresAt, true, secure);

    return { passwordChanged: true };
  },

  logout: async ({ locals, cookies, url, request }) => {
    const db = getDb();
    if (locals.sessionId) {
      deleteSession(db, locals.sessionId);
    }
    const secure = shouldUseSecureCookie(url, request.headers);
    clearSessionCookie(cookies, secure);
    throw redirect(303, '/login');
  }
};
