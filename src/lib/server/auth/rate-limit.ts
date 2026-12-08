import { createHash, randomUUID } from 'node:crypto';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { PeelDb } from '../db';
import { loginAttempts } from '../db/schema';

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_PER_USER_IP = 5;
const MAX_PER_IP = 20;

function hashKey(prefix: string, raw: string): string {
  return `${prefix}:${createHash('sha256').update(raw.toLowerCase()).digest('hex').slice(0, 32)}`;
}

export interface RateLimitStatus {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkLoginRateLimit(
  db: PeelDb,
  ip: string,
  username: string,
  now = Date.now()
): RateLimitStatus {
  const cutoff = now - WINDOW_MS;
  const userIpKey = hashKey('uip', `${ip}:${username.trim()}`);
  const ipKey = hashKey('ip', ip);

  // Prune stale attempts occasionally
  db.delete(loginAttempts).where(lt(loginAttempts.attemptedAt, cutoff)).run();

  const userIpRow = db
    .select({
      count: sql<number>`count(*)`,
      oldest: sql<number | null>`min(${loginAttempts.attemptedAt})`
    })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.key, userIpKey),
        eq(loginAttempts.succeeded, false),
        gte(loginAttempts.attemptedAt, cutoff)
      )
    )
    .get();

  if ((userIpRow?.count ?? 0) >= MAX_PER_USER_IP) {
    const oldest = userIpRow?.oldest ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000))
    };
  }

  const ipRow = db
    .select({
      count: sql<number>`count(*)`,
      oldest: sql<number | null>`min(${loginAttempts.attemptedAt})`
    })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.key, ipKey),
        eq(loginAttempts.succeeded, false),
        gte(loginAttempts.attemptedAt, cutoff)
      )
    )
    .get();

  if ((ipRow?.count ?? 0) >= MAX_PER_IP) {
    const oldest = ipRow?.oldest ?? now;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000))
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordLoginAttempt(
  db: PeelDb,
  ip: string,
  username: string,
  succeeded: boolean,
  now = Date.now()
): void {
  const userIpKey = hashKey('uip', `${ip}:${username.trim()}`);
  const ipKey = hashKey('ip', ip);

  if (succeeded) {
    // Clear failed attempts for this user+IP after successful login
    db.delete(loginAttempts)
      .where(and(eq(loginAttempts.key, userIpKey), eq(loginAttempts.succeeded, false)))
      .run();
    return;
  }

  db.insert(loginAttempts)
    .values([
      { id: randomUUID(), key: userIpKey, attemptedAt: now, succeeded: false },
      { id: randomUUID(), key: ipKey, attemptedAt: now, succeeded: false }
    ])
    .run();
}
