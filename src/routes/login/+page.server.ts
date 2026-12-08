import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';
import { checkLoginRateLimit, recordLoginAttempt } from '#lib/server/auth/rate-limit';
import {
  createSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import { getDb } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import type { Actions } from './$types';

const LoginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username.'),
  password: z.string().min(1, 'Enter your password.'),
  remember: z.boolean()
});

// Precomputed dummy hash to equalize timing when username does not exist
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword('peel-dummy-timing-equalization-password');
  }
  return dummyHashPromise;
}

export const actions: Actions = {
  default: async ({ request, cookies, url, getClientAddress }) => {
    const formData = await request.formData();
    const raw = {
      username: String(formData.get('username') ?? ''),
      password: String(formData.get('password') ?? ''),
      remember: formData.get('remember') === 'true'
    };

    const parsed = LoginSchema.safeParse(raw);
    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      return fail(400, {
        username: raw.username,
        remember: raw.remember,
        errors: {
          username: flat.username?.[0] ?? null,
          password: flat.password?.[0] ?? null
        },
        formError: null as string | null
      });
    }

    const db = getDb();
    let clientIp = 'unknown';
    try {
      clientIp = getClientAddress();
    } catch {
      clientIp = 'unknown';
    }

    const limit = checkLoginRateLimit(db, clientIp, parsed.data.username);
    if (!limit.allowed) {
      const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
      return fail(429, {
        username: parsed.data.username,
        remember: parsed.data.remember,
        errors: { username: null, password: null },
        formError: `Too many login attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
      });
    }

    const user = db
      .select({
        id: users.id,
        username: users.username,
        passwordHash: users.passwordHash
      })
      .from(users)
      .where(eq(users.username, parsed.data.username))
      .get();

    const hashToCheck = user ? user.passwordHash : await getDummyHash();
    const valid = await verifyPassword(hashToCheck, parsed.data.password);

    if (!user || !valid) {
      recordLoginAttempt(db, clientIp, parsed.data.username, false);
      return fail(401, {
        username: parsed.data.username,
        remember: parsed.data.remember,
        errors: { username: null, password: null },
        formError: 'Wrong username or password.'
      });
    }

    recordLoginAttempt(db, clientIp, parsed.data.username, true);
    const session = createSession(db, user.id, parsed.data.remember);
    const secure = shouldUseSecureCookie(url, request.headers);
    setSessionCookie(cookies, session.token, session.expiresAt, parsed.data.remember, secure);

    throw redirect(303, '/');
  }
};
