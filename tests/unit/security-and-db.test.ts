import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkLoginRateLimit, recordLoginAttempt } from '#lib/server/auth/rate-limit';
import { hashPassword, validatePasswordStrength, verifyPassword } from '#lib/server/auth/password';
import {
  createSession,
  deleteAllUserSessions,
  hashSessionToken,
  validateSessionToken
} from '#lib/server/auth/session';
import { decryptSecret, encryptSecret } from '#lib/server/crypto';
import { createDatabase } from '#lib/server/db';
import { accounts, categories, transactions, users, userSettings } from '#lib/server/db/schema';
import { createInitialOwner } from '#lib/server/setup';

describe('database schema, constraints, FTS5, crypto, and auth', () => {
  it('applies versioned migrations, enforces CHECK constraints, and scopes FTS5 search by owner', () => {
    const { db, sqlite } = createDatabase(':memory:');
    const now = Date.now();
    const u1 = randomUUID();
    const u2 = randomUUID();
    const a1 = randomUUID();
    const a2 = randomUUID();

    db.insert(users)
      .values([
        { id: u1, username: 'alice', passwordHash: 'hash1', createdAt: now, updatedAt: now },
        { id: u2, username: 'bob', passwordHash: 'hash2', createdAt: now, updatedAt: now }
      ])
      .run();

    db.insert(accounts)
      .values([
        {
          id: a1,
          ownerId: u1,
          name: 'Card',
          type: 'card',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now
        },
        {
          id: a2,
          ownerId: u2,
          name: 'Card',
          type: 'card',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now
        }
      ])
      .run();

    // CHECK constraint must reject positive expense
    expect(() =>
      db
        .insert(transactions)
        .values({
          id: randomUUID(),
          ownerId: u1,
          type: 'expense',
          signedAmountCents: 1250,
          date: '2026-12-08',
          description: 'Invalid positive expense',
          accountId: a1,
          createdAt: now,
          updatedAt: now
        })
        .run()
    ).toThrow();

    // CHECK constraint must reject negative income
    expect(() =>
      db
        .insert(transactions)
        .values({
          id: randomUUID(),
          ownerId: u1,
          type: 'income',
          signedAmountCents: -100,
          date: '2026-12-08',
          description: 'Invalid negative income',
          accountId: a1,
          createdAt: now,
          updatedAt: now
        })
        .run()
    ).toThrow();

    // Valid inserts for two distinct owners
    db.insert(transactions)
      .values([
        {
          id: randomUUID(),
          ownerId: u1,
          type: 'expense',
          signedAmountCents: -1250,
          date: '2026-12-08',
          description: 'Secret coffee shop',
          accountId: a1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId: u2,
          type: 'expense',
          signedAmountCents: -900,
          date: '2026-12-08',
          description: 'Secret coffee beans',
          accountId: a2,
          createdAt: now,
          updatedAt: now
        }
      ])
      .run();

    // Owner-scoped FTS5 search must only return u1's record
    const results = sqlite
      .prepare(
        `SELECT t.id, t.owner_id, t.description
         FROM transactions_fts f
         JOIN transactions t ON t.id = f.tx_id
         WHERE transactions_fts MATCH ? AND t.owner_id = ? AND t.deleted_at IS NULL`
      )
      .all('coffee*', u1) as Array<{ id: string; owner_id: string; description: string }>;

    expect(results).toHaveLength(1);
    expect(results[0]?.owner_id).toBe(u1);
    expect(results[0]?.description).toBe('Secret coffee shop');

    sqlite.close();
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const ciphertext = encryptSecret('smtp-super-secret', key);
    expect(ciphertext).not.toContain('smtp-super-secret');
    expect(decryptSecret(ciphertext, key)).toBe('smtp-super-secret');

    const tampered = ciphertext.slice(0, -2) + 'AA';
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('hashes passwords with Argon2id and validates minimum length', async () => {
    expect(validatePasswordStrength('short')).not.toBeNull();
    expect(validatePasswordStrength('twelve-chars!')).toBeNull();

    const digest = await hashPassword('correct-horse-battery-staple');
    expect(digest.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(digest, 'correct-horse-battery-staple')).toBe(true);
    expect(await verifyPassword(digest, 'wrong-password-attempt')).toBe(false);
  });

  it('manages opaque hashed sessions and sliding renewal', () => {
    const { db, sqlite } = createDatabase(':memory:');
    const now = 1_700_000_000_000;
    const uid = randomUUID();

    db.insert(users)
      .values({ id: uid, username: 'owner', passwordHash: 'h', createdAt: now, updatedAt: now })
      .run();
    db.insert(userSettings)
      .values({ ownerId: uid, updatedAt: now })
      .run();

    const created = createSession(db, uid, false, now);
    expect(created.sessionId).toBe(hashSessionToken(created.token));
    expect(created.sessionId).not.toBe(created.token);

    const validated = validateSessionToken(db, created.token, now + 1000);
    expect(validated?.user.username).toBe('owner');
    expect(validated?.renewedExpiresAt).toBeNull();

    // Past halfway -> renews
    const renewed = validateSessionToken(db, created.token, now + 1000 * 60 * 60 * 14);
    expect(renewed?.renewedExpiresAt).not.toBeNull();

    deleteAllUserSessions(db, uid);
    expect(validateSessionToken(db, created.token, now + 1000 * 60 * 60 * 14)).toBeNull();

    sqlite.close();
  });

  it('rate limits repeated failed logins and resets on success', () => {
    const { db, sqlite } = createDatabase(':memory:');
    const now = 1_700_000_000_000;

    for (let i = 0; i < 5; i++) {
      expect(checkLoginRateLimit(db, '127.0.0.1', 'owner', now + i * 1000).allowed).toBe(true);
      recordLoginAttempt(db, '127.0.0.1', 'owner', false, now + i * 1000);
    }

    const blocked = checkLoginRateLimit(db, '127.0.0.1', 'owner', now + 6000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After successful login (e.g. after window), user+IP counter resets
    recordLoginAttempt(db, '127.0.0.1', 'owner', true, now + 20 * 60 * 1000);
    expect(checkLoginRateLimit(db, '127.0.0.1', 'owner', now + 20 * 60 * 1000 + 1000).allowed).toBe(
      true
    );

    sqlite.close();
  });

  it('creates initial owner once with seeded accounts/categories and rejects duplicate setup', async () => {
    const handle = createDatabase(':memory:');
    const created = await createInitialOwner(handle, {
      username: 'owner',
      password: 'strong-initial-password',
      currencyCode: 'EUR',
      timezone: 'Europe/Berlin'
    });
    expect(created.username).toBe('owner');

    const seededAccounts = handle.db.select().from(accounts).all();
    const seededCategories = handle.db.select().from(categories).all();
    expect(seededAccounts.map((a) => a.name)).toEqual(['Bank', 'Card', 'Cash']);
    expect(seededCategories.length).toBeGreaterThanOrEqual(6);

    await expect(
      createInitialOwner(handle, {
        username: 'second',
        password: 'another-strong-password',
        currencyCode: 'USD',
        timezone: 'UTC'
      })
    ).rejects.toThrow('ALREADY_INITIALIZED');

    handle.sqlite.close();
  });
});
