import { createHash, randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { SESSION_COOKIE_NAME, SESSION_PERSISTENT_MS, SESSION_SHORT_MS } from '#lib/config';
import type { PeelDb } from '../db';
import { sessions, users, userSettings } from '../db/schema';
import { getEnv } from '../env';

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function shouldUseSecureCookie(requestUrl: URL, headers: Headers): boolean {
  const env = getEnv();
  if (env.secureCookies) return true;
  if (requestUrl.protocol === 'https:') return true;
  if (env.trustProxy && headers.get('x-forwarded-proto') === 'https') return true;
  return false;
}

export function createSession(
  db: PeelDb,
  userId: string,
  persistent: boolean,
  now = Date.now()
): { token: string; sessionId: string; expiresAt: number } {
  const token = generateSessionToken();
  const sessionId = hashSessionToken(token);
  const ttl = persistent ? SESSION_PERSISTENT_MS : SESSION_SHORT_MS;
  const expiresAt = now + ttl;

  db.insert(sessions)
    .values({
      id: sessionId,
      userId,
      expiresAt,
      persistent,
      createdAt: now
    })
    .run();

  return { token, sessionId, expiresAt };
}

export function setSessionCookie(
  cookies: Cookies,
  token: string,
  expiresAt: number,
  persistent: boolean,
  secure: boolean
): void {
  cookies.set(SESSION_COOKIE_NAME, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    ...(persistent ? { expires: new Date(expiresAt) } : {})
  });
}

export function clearSessionCookie(cookies: Cookies, secure: boolean): void {
  cookies.delete(SESSION_COOKIE_NAME, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure
  });
}

export interface ValidatedSession {
  sessionId: string;
  user: { id: string; username: string };
  settings: {
    currencyCode: string;
    locale: string;
    timezone: string;
    theme: 'dark' | 'light' | 'system';
    themePreset: 'peel' | 'mono' | 'amoled';
    accentColor: 'lime' | 'sky' | 'amber' | 'mint' | 'coral';
    layoutWidth: 'narrow' | 'comfortable' | 'wide' | 'full';
    blurAmounts: boolean;
  };
  renewedExpiresAt: number | null;
  persistent: boolean;
}

export function validateSessionToken(
  db: PeelDb,
  token: string,
  now = Date.now()
): ValidatedSession | null {
  const sessionId = hashSessionToken(token);
  const row = db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      persistent: sessions.persistent,
      userId: users.id,
      username: users.username,
      currencyCode: userSettings.currencyCode,
      locale: userSettings.locale,
      timezone: userSettings.timezone,
      theme: userSettings.theme,
      themePreset: userSettings.themePreset,
      accentColor: userSettings.accentColor,
      layoutWidth: userSettings.layoutWidth,
      blurAmounts: userSettings.blurAmounts
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .leftJoin(userSettings, eq(userSettings.ownerId, users.id))
    .where(eq(sessions.id, sessionId))
    .get();

  if (!row) return null;

  if (now >= row.expiresAt) {
    db.delete(sessions).where(eq(sessions.id, sessionId)).run();
    return null;
  }

  // Sliding renewal when past halfway through TTL
  const ttl = row.persistent ? SESSION_PERSISTENT_MS : SESSION_SHORT_MS;
  let renewedExpiresAt: number | null = null;
  if (row.expiresAt - now < ttl / 2) {
    const nextExpiresAt = now + ttl;
    renewedExpiresAt = nextExpiresAt;
    db.update(sessions)
      .set({ expiresAt: nextExpiresAt })
      .where(eq(sessions.id, sessionId))
      .run();
  }

  return {
    sessionId: row.sessionId,
    user: { id: row.userId, username: row.username },
    settings: {
      currencyCode: row.currencyCode ?? 'EUR',
      locale: row.locale ?? 'en-IE',
      timezone: row.timezone ?? 'UTC',
      theme: row.theme ?? 'dark',
      themePreset: row.themePreset ?? 'peel',
      accentColor: row.accentColor ?? 'lime',
      layoutWidth: row.layoutWidth ?? 'narrow',
      blurAmounts: row.blurAmounts ?? false
    },
    renewedExpiresAt,
    persistent: row.persistent
  };
}

export function deleteSession(db: PeelDb, sessionId: string): void {
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

export function deleteAllUserSessions(db: PeelDb, userId: string): void {
  db.delete(sessions).where(eq(sessions.userId, userId)).run();
}
