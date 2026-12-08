import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
import {
  createSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import { getDbHandle } from '#lib/server/db';
import { createInitialOwner } from '#lib/server/setup';
import type { Actions } from './$types';

const allowedCurrencies = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));

const SetupSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters.')
      .max(32, 'Username must be 32 characters or fewer.')
      .regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dots, underscores, or hyphens.'),
    password: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      .max(256, 'Password is too long.'),
    confirmPassword: z.string(),
    currencyCode: z.string().refine((code) => allowedCurrencies.has(code), 'Invalid currency.'),
    timezone: z.string().trim().min(1).max(100).default('UTC')
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  });

export const actions: Actions = {
  default: async ({ request, cookies, url }) => {
    const formData = await request.formData();
    const raw = {
      username: String(formData.get('username') ?? ''),
      password: String(formData.get('password') ?? ''),
      confirmPassword: String(formData.get('confirmPassword') ?? ''),
      currencyCode: String(formData.get('currencyCode') ?? 'EUR'),
      timezone: String(formData.get('timezone') ?? 'UTC')
    };

    const parsed = SetupSchema.safeParse(raw);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      return fail(400, {
        values: {
          username: raw.username,
          currencyCode: raw.currencyCode
        },
        errors: {
          username: flat.username?.[0] ?? null,
          password: flat.password?.[0] ?? null,
          confirmPassword: flat.confirmPassword?.[0] ?? null,
          currencyCode: flat.currencyCode?.[0] ?? null
        },
        formError: null as string | null
      });
    }

    const handle = getDbHandle();
    try {
      const created = await createInitialOwner(handle, parsed.data);
      const session = createSession(handle.db, created.userId, true);
      const secure = shouldUseSecureCookie(url, request.headers);
      setSessionCookie(cookies, session.token, session.expiresAt, true, secure);
      cookies.set('peel_theme', 'dark', {
        path: '/',
        httpOnly: false,
        sameSite: 'lax',
        secure,
        maxAge: 60 * 60 * 24 * 365
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_INITIALIZED') {
        throw redirect(303, '/login');
      }
      return fail(500, {
        values: { username: raw.username, currencyCode: raw.currencyCode },
        errors: { username: null, password: null, confirmPassword: null, currencyCode: null },
        formError: 'Could not complete setup. Please try again.'
      });
    }

    throw redirect(303, '/');
  }
};
