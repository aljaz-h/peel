import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(), // SHA-256 hash of opaque session token
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    persistent: integer('persistent', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)]
);

export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    attemptedAt: integer('attempted_at').notNull(),
    succeeded: integer('succeeded', { mode: 'boolean' }).notNull().default(false)
  },
  (table) => [index('idx_login_attempts_key_time').on(table.key, table.attemptedAt)]
);

export const userSettings = sqliteTable('user_settings', {
  ownerId: text('owner_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  currencyCode: text('currency_code').notNull().default('EUR'),
  locale: text('locale').notNull().default('en-IE'),
  timezone: text('timezone').notNull().default('UTC'),
  theme: text('theme', { enum: ['dark', 'light', 'system'] })
    .notNull()
    .default('dark'),
  blurAmounts: integer('blur_amounts', { mode: 'boolean' }).notNull().default(false),
  updatedAt: integer('updated_at').notNull()
});

export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['checking', 'card', 'cash', 'savings'] })
      .notNull()
      .default('checking'),
    startingBalanceCents: integer('starting_balance_cents').notNull().default(0),
    isSpendable: integer('is_spendable', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: integer('archived_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [index('idx_accounts_owner_sort').on(table.ownerId, table.sortOrder)]
);

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['expense', 'income'] })
      .notNull()
      .default('expense'),
    icon: text('icon'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: integer('archived_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_categories_owner_kind_sort').on(table.ownerId, table.kind, table.sortOrder)]
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: text('client_id'),
    type: text('type', { enum: ['expense', 'income', 'transfer'] }).notNull(),
    signedAmountCents: integer('signed_amount_cents').notNull(),
    transferGroupId: text('transfer_group_id'),
    date: text('date').notNull(), // YYYY-MM-DD in user timezone
    description: text('description').notNull(),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    importHash: text('import_hash'),
    notes: text('notes'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    check(
      'chk_transactions_amount_sign',
      sql`(type = 'expense' AND signed_amount_cents < 0) OR (type = 'income' AND signed_amount_cents > 0) OR (type = 'transfer' AND signed_amount_cents != 0)`
    ),
    index('idx_tx_owner_date_id').on(table.ownerId, table.deletedAt, table.date, table.id),
    index('idx_tx_owner_account_balance').on(
      table.ownerId,
      table.deletedAt,
      table.accountId,
      table.signedAmountCents
    ),
    index('idx_tx_owner_category_date').on(
      table.ownerId,
      table.deletedAt,
      table.categoryId,
      table.date
    ),
    uniqueIndex('idx_tx_owner_client_id')
      .on(table.ownerId, table.clientId)
      .where(sql`${table.clientId} IS NOT NULL`),
    index('idx_tx_owner_import_hash')
      .on(table.ownerId, table.importHash)
      .where(sql`${table.importHash} IS NOT NULL`)
  ]
);
