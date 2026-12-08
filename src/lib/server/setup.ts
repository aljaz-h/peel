import { randomUUID } from 'node:crypto';
import { count } from 'drizzle-orm';
import { getCurrencyOption } from '#lib/config';
import { hashPassword } from './auth/password';
import type { DatabaseHandle } from './db';
import { accounts, categories, users, userSettings } from './db/schema';

export interface SetupOwnerInput {
  username: string;
  password: string;
  currencyCode: string;
  timezone: string;
}

export async function createInitialOwner(
  handle: DatabaseHandle,
  input: SetupOwnerInput
): Promise<{ userId: string; username: string }> {
  const passwordHash = await hashPassword(input.password);
  const currency = getCurrencyOption(input.currencyCode);

  let validTz = 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: input.timezone });
    validTz = input.timezone;
  } catch {
    validTz = 'UTC';
  }

  const normalizedUsername = input.username.trim();
  const userId = randomUUID();
  const now = Date.now();

  const runTx = handle.sqlite.transaction(() => {
    const existing = handle.db.select({ total: count() }).from(users).get();
    if ((existing?.total ?? 0) > 0) {
      throw new Error('ALREADY_INITIALIZED');
    }

    handle.db
      .insert(users)
      .values({
        id: userId,
        username: normalizedUsername,
        passwordHash,
        createdAt: now,
        updatedAt: now
      })
      .run();

    handle.db
      .insert(userSettings)
      .values({
        ownerId: userId,
        currencyCode: currency.code,
        locale: currency.locale,
        timezone: validTz,
        theme: 'dark',
        blurAmounts: false,
        updatedAt: now
      })
      .run();

    // Seed sensible default accounts
    handle.db
      .insert(accounts)
      .values([
        {
          id: randomUUID(),
          ownerId: userId,
          name: 'Bank',
          type: 'checking',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId: userId,
          name: 'Card',
          type: 'card',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId: userId,
          name: 'Cash',
          type: 'cash',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 2,
          createdAt: now,
          updatedAt: now
        }
      ])
      .run();

    // Seed sensible default categories
    handle.db
      .insert(categories)
      .values([
        { id: randomUUID(), ownerId: userId, name: 'Food', kind: 'expense', sortOrder: 0, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Transport', kind: 'expense', sortOrder: 1, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Fun', kind: 'expense', sortOrder: 2, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Shopping', kind: 'expense', sortOrder: 3, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Bills', kind: 'expense', sortOrder: 4, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Other', kind: 'expense', sortOrder: 5, createdAt: now },
        { id: randomUUID(), ownerId: userId, name: 'Income', kind: 'income', sortOrder: 0, createdAt: now }
      ])
      .run();
  });

  runTx();
  return { userId, username: normalizedUsername };
}
