import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { count } from 'drizzle-orm';
import { SESSION_COOKIE_NAME } from '#lib/config';
import {
  isAccentColor,
  isLayoutWidth,
  isThemeMode,
  isThemePreset,
  resolveColorSchemeMeta,
  resolveThemeColorHex,
  type AccentColor,
  type LayoutWidth,
  type ThemeMode,
  type ThemePreset
} from '#lib/domain/appearance';
import { checkSlidingRateLimit } from '#lib/server/auth/api-rate-limit';
import {
  clearSessionCookie,
  setSessionCookie,
  shouldUseSecureCookie,
  validateSessionToken
} from '#lib/server/auth/session';
import { closeCachedDbSafely, getDb, getDbHandle } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import { checkBodySizeLimit } from '#lib/server/http/body-limit';
import { resolveClientIp } from '#lib/server/http/client-ip';
import { writeLocalLog } from '#lib/server/logger';
import { startMaintenanceScheduler, stopMaintenanceScheduler } from '#lib/server/notifications';

startMaintenanceScheduler(getDbHandle);

// H6: Graceful shutdown on SIGTERM / SIGINT (flush WAL + close SQLite cleanly)
let shutdownRegistered = false;
if (!shutdownRegistered && !process.env.VITEST) {
  shutdownRegistered = true;
  const onSignal = (signal: string) => {
    writeLocalLog('info', 'Graceful shutdown initiated', { signal });
    stopMaintenanceScheduler();
    closeCachedDbSafely();
    process.exit(0);
  };
  process.once('SIGTERM', () => onSignal('SIGTERM'));
  process.once('SIGINT', () => onSignal('SIGINT'));
}

const THEME_COOKIE = 'peel_theme';
const PRESET_COOKIE = 'peel_preset';
const ACCENT_COOKIE = 'peel_accent';
const WIDTH_COOKIE = 'peel_width';

function hasAnyUser(): boolean {
  const db = getDb();
  const row = db.select({ total: count() }).from(users).get();
  return (row?.total ?? 0) > 0;
}

function resolveThemeCookie(raw: string | undefined): ThemeMode {
  return isThemeMode(raw) ? raw : 'dark';
}

function resolvePresetCookie(raw: string | undefined): ThemePreset {
  return isThemePreset(raw) ? raw : 'peel';
}

function resolveAccentCookie(raw: string | undefined): AccentColor {
  return isAccentColor(raw) ? raw : 'lime';
}

function resolveWidthCookie(raw: string | undefined): LayoutWidth | null {
  return isLayoutWidth(raw) ? raw : null;
}

export const handle: Handle = async ({ event, resolve }) => {
  const db = getDb();
  const secure = shouldUseSecureCookie(event.url, event.request.headers);

  // Default locals (from cookies for zero-flash SSR even before login)
  const deviceWidthCookie = resolveWidthCookie(event.cookies.get(WIDTH_COOKIE));
  event.locals.user = null;
  event.locals.sessionId = null;
  event.locals.settings = {
    currencyCode: 'EUR',
    locale: 'en-IE',
    timezone: 'UTC',
    theme: resolveThemeCookie(event.cookies.get(THEME_COOKIE)),
    themePreset: resolvePresetCookie(event.cookies.get(PRESET_COOKIE)),
    accentColor: resolveAccentCookie(event.cookies.get(ACCENT_COOKIE)),
    layoutWidth: deviceWidthCookie ?? 'narrow',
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

  // Enforce per-route request body size caps BEFORE reading any body or running form actions.
  // Unauthenticated routes (/login, /setup, passkey, bad-token API calls) are capped at 64 KB.
  const bodyCheck = checkBodySizeLimit(event.request, pathname, Boolean(event.locals.user));
  if (!bodyCheck.ok) {
    return new Response(
      JSON.stringify({
        error: `Request body is too large (limit ${Math.round(bodyCheck.maxBytes / 1024)} KB).`
      }),
      {
        status: 413,
        headers: {
          'content-type': 'application/json',
          'x-content-type-options': 'nosniff'
        }
      }
    );
  }

  const isHealth = pathname === '/api/health';
  const isPublicPasskeyApi =
    pathname === '/api/auth/passkey/login-options' ||
    pathname === '/api/auth/passkey/login-verify';
  const isTokenAuthenticatedApi =
    pathname.startsWith('/api/v1/') ||
    pathname === '/api/mcp' ||
    pathname.startsWith('/api/calendar/');

  // H7: Rate limit token-authenticated APIs, calendar feeds, and passkey login verify
  if (isTokenAuthenticatedApi || pathname === '/api/auth/passkey/login-verify') {
    const clientIp = resolveClientIp(event.request, () => event.getClientAddress());
    const isPasskey = pathname === '/api/auth/passkey/login-verify';
    const rl = checkSlidingRateLimit(
      isPasskey ? `passkey:${clientIp}` : `api:${clientIp}`,
      isPasskey
        ? { maxRequests: 15, windowMs: 15 * 60 * 1000 }
        : { maxRequests: 120, windowMs: 60 * 1000 }
    );
    if (!rl.allowed) {
      return new Response(
        JSON.stringify({ error: 'Too many requests. Please slow down and try again shortly.' }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json',
            'retry-after': String(rl.retryAfterSec)
          }
        }
      );
    }
  }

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
  const preset = event.locals.settings.themePreset;
  const accent = event.locals.settings.accentColor;
  const effectiveWidth = deviceWidthCookie ?? event.locals.settings.layoutWidth;
  event.locals.themeResolved = theme;

  const colorScheme = resolveColorSchemeMeta(preset, theme);
  const themeColor = resolveThemeColorHex(preset, theme);

  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html
        .replace('%peel.theme%', theme)
        .replace('%peel.preset%', preset)
        .replace('%peel.accent%', accent)
        .replace('%peel.width%', effectiveWidth)
        .replace('%peel.colorScheme%', colorScheme)
        .replace('%peel.themeColor%', themeColor)
  });

  // Security headers (same-origin avoids stripping Origin on non-JS POST forms while leaking nothing cross-origin)
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Preserve SvelteKit's nonce-based CSP on HTML pages (configured in vite.config.ts);
  // set a locked-down CSP on API/non-HTML responses that don't carry one.
  if (!response.headers.has('Content-Security-Policy')) {
    response.headers.set(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    );
  }

  // Prevent browser HTTP disk cache from retaining authenticated financial pages or API responses after logout
  if (event.locals.user && !isHealth) {
    response.headers.set('Cache-Control', 'private, no-store');
  }

  return response;
};
