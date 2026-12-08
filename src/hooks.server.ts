import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { count } from 'drizzle-orm';
import { SESSION_COOKIE_NAME } from '#lib/config';
import {
  clearSessionCookie,
  setSessionCookie,
  shouldUseSecureCookie,
  validateSessionToken
} from '#lib/server/auth/session';
import { getDb, getDbHandle } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import { startMaintenanceScheduler } from '#lib/server/notifications';

startMaintenanceScheduler(getDbHandle);

const THEME_COOKIE = 'peel_theme';

function hasAnyUser(): boolean {
  const db = getDb();
  const row = db.select({ total: count() }).from(users).get();
  return (row?.total ?? 0) > 0;
}

function resolveThemeCookie(raw: string | undefined): 'dark' | 'light' | 'system' {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'dark';
}

export const handle: Handle = async ({ event, resolve }) => {
  const db = getDb();
  const secure = shouldUseSecureCookie(event.url, event.request.headers);

  // Default locals
  event.locals.user = null;
  event.locals.sessionId = null;
  event.locals.settings = {
    currencyCode: 'EUR',
    locale: 'en-IE',
    timezone: 'UTC',
    theme: resolveThemeCookie(event.cookies.get(THEME_COOKIE)),
    blurAmounts: false
  };

  const sessionToken = event.cookies.get(SESSION_COOKIE_NAME);
  if (sessionToken) {
    const validated = validateSessionToken(db, sessionToken);
    if (validated) {
      event.locals.user = validated.user;
      event.locals.sessionId = validated.sessionId;
      event.locals.settings = validated.settings;

      if (validated.renewedExpiresAt !== null) {
        setSessionCookie(
          event.cookies,
          sessionToken,
          validated.renewedExpiresAt,
          validated.persistent,
          secure
        );
      }
    } else {
      clearSessionCookie(event.cookies, secure);
    }
  }

  const pathname = event.url.pathname;
  const isHealth = pathname === '/api/health';
  const isPublicPasskeyApi =
    pathname === '/api/auth/passkey/login-options' ||
    pathname === '/api/auth/passkey/login-verify';
  const isTokenAuthenticatedApi =
    pathname.startsWith('/api/v1/') ||
    pathname === '/api/mcp' ||
    pathname.startsWith('/api/calendar/');

  if (!isHealth) {
    const initialized = hasAnyUser();

    if (!initialized) {
      if (pathname !== '/setup') {
        throw redirect(303, '/setup');
      }
    } else if (pathname === '/setup') {
      throw redirect(303, event.locals.user ? '/' : '/login');
    } else if (
      !event.locals.user &&
      pathname !== '/login' &&
      !isPublicPasskeyApi &&
      !isTokenAuthenticatedApi
    ) {
      if (pathname.startsWith('/api/')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' }
        });
      }
      throw redirect(303, '/login');
    } else if (event.locals.user && pathname === '/login') {
      throw redirect(303, '/');
    }
  }

  const theme = event.locals.settings.theme;
  event.locals.themeResolved = theme;

  const colorScheme = theme === 'system' ? 'light dark' : theme;
  const themeColor = theme === 'light' ? '#F3F3EA' : '#0F100E';

  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html
        .replace('%peel.theme%', theme)
        .replace('%peel.colorScheme%', colorScheme)
        .replace('%peel.themeColor%', themeColor)
  });

  // Security headers (same-origin avoids stripping Origin on non-JS POST forms while leaking nothing cross-origin)
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Prevent browser HTTP disk cache from retaining authenticated financial pages or API responses after logout
  if (event.locals.user && !isHealth) {
    response.headers.set('Cache-Control', 'private, no-store');
  }

  return response;
};
