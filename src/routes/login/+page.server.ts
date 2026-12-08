import { fail, redirect } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';
import { checkLoginRateLimit, recordLoginAttempt } from '#lib/server/auth/rate-limit';
import {
  createSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import {
  createPendingTwoFactorChallenge,
  deleteAuthChallenge,
  getPendingTwoFactorChallenge,
  getTwoFactorStatus,
  verifyTwoFactorLoginCode
} from '#lib/server/auth/totp';
import { getDb, getDbHandle } from '#lib/server/db';
import { passkeys, users } from '#lib/server/db/schema';
import { emitNotificationEvent } from '#lib/server/notifications/center';
import type { Actions, PageServerLoad } from './$types';

const PENDING_2FA_COOKIE = 'peel_2fa_pending';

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

export const load: PageServerLoad = ({ cookies }) => {
  const handle = getDbHandle();
  const pendingId = cookies.get(PENDING_2FA_COOKIE);
  const pending = pendingId ? getPendingTwoFactorChallenge(handle, pendingId) : null;
  const passkeyCount = handle.db.select({ c: count() }).from(passkeys).get()?.c ?? 0;

  return {
    requiresTwoFactor: Boolean(pending),
    hasPasskeys: passkeyCount > 0
  };
};

export const actions: Actions = {
  login: async ({ request, cookies, url, getClientAddress }) => {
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

    const handle = getDbHandle();
    const db = handle.db;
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
    const secure = shouldUseSecureCookie(url, request.headers);

    // If TOTP 2FA is enabled, require second factor before creating session
    const twoFactor = getTwoFactorStatus(handle, user.id);
    if (twoFactor.enabled) {
      const pending = createPendingTwoFactorChallenge(handle, user.id, parsed.data.remember);
      cookies.set(PENDING_2FA_COOKIE, pending.id, {
        path: '/login',
        httpOnly: true,
        sameSite: 'lax',
        secure,
        maxAge: 300
      });
      return { requiresTwoFactor: true };
    }

    const session = createSession(db, user.id, parsed.data.remember);
    setSessionCookie(cookies, session.token, session.expiresAt, parsed.data.remember, secure);
    void emitNotificationEvent(getDbHandle(), user.id, {
      eventType: 'new_login',
      title: 'New sign-in to Peel',
      body: `Signed in from ${clientIp}.`,
      url: '/settings#security'
    });
    throw redirect(303, '/');
  },

  verify2fa: async ({ request, cookies, url, getClientAddress }) => {
    const handle = getDbHandle();
    const pendingId = cookies.get(PENDING_2FA_COOKIE);
    const pending = pendingId ? getPendingTwoFactorChallenge(handle, pendingId) : null;
    if (!pending) {
      return fail(400, {
        formError: 'Your verification step expired. Log in with your password again.',
        requiresTwoFactor: false
      });
    }

    const formData = await request.formData();
    const code = String(formData.get('code') ?? '').trim();
    const useRecoveryCode = formData.get('useRecoveryCode') === 'true';

    let clientIp = 'unknown';
    try {
      clientIp = getClientAddress();
    } catch {
      clientIp = 'unknown';
    }

    const res = verifyTwoFactorLoginCode(handle, pending.ownerId, code, clientIp, {
      useRecoveryCode
    });
    if (!res.ok) {
      return fail(res.status, {
        formError: res.error,
        requiresTwoFactor: true,
        useRecoveryCode
      });
    }

    deleteAuthChallenge(handle, pending.id);
    const secure = shouldUseSecureCookie(url, request.headers);
    cookies.delete(PENDING_2FA_COOKIE, { path: '/login', httpOnly: true, sameSite: 'lax', secure });

    const session = createSession(getDb(), pending.ownerId, pending.persistent);
    setSessionCookie(cookies, session.token, session.expiresAt, pending.persistent, secure);
    void emitNotificationEvent(handle, pending.ownerId, {
      eventType: 'new_login',
      title: 'New sign-in to Peel',
      body: `Signed in with 2FA from ${clientIp}.`,
      url: '/settings#security'
    });
    throw redirect(303, '/');
  },

  cancel2fa: async ({ cookies, url, request }) => {
    const pendingId = cookies.get(PENDING_2FA_COOKIE);
    if (pendingId) {
      deleteAuthChallenge(getDbHandle(), pendingId);
    }
    const secure = shouldUseSecureCookie(url, request.headers);
    cookies.delete(PENDING_2FA_COOKIE, { path: '/login', httpOnly: true, sameSite: 'lax', secure });
    return { requiresTwoFactor: false };
  }
};
