import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import {
  createDatabase,
  createPreMigrationBackup,
  ensureFtsSetup,
  PRE_MIGRATION_BACKUP_RETENTION
} from '#lib/server/db';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { listTransactionsPage } from '#lib/server/queries/transactions';

function buildPopulatedPre0003Db(dbPath: string) {
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const journal = JSON.parse(
    fs.readFileSync(path.join(drizzleDir, 'meta', '_journal.json'), 'utf8')
  ) as { entries: Array<{ idx: number; when: number; tag: string }> };

  // Apply ONLY migrations 0000, 0001, 0002 (pre-0003 state)
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    );
  `);

  for (const entry of journal.entries.filter((e) => e.idx <= 2)) {
    const sqlText = fs.readFileSync(path.join(drizzleDir, `${entry.tag}.sql`), 'utf8');
    for (const stmt of sqlText.split('--> statement-breakpoint')) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
    sqlite
      .prepare('INSERT INTO "__drizzle_migrations" ("hash", "created_at") VALUES (?, ?)')
      .run(`test-${entry.tag}`, entry.when);
  }
  ensureFtsSetup(sqlite);

  const now = Date.parse('2026-12-08T12:00:00Z');
  sqlite
    .prepare('INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('u1', 'owner', 'hash', now, now);
  sqlite.prepare('INSERT INTO user_settings (owner_id, updated_at) VALUES (?, ?)').run('u1', now);
  sqlite
    .prepare(
      'INSERT INTO accounts (id, owner_id, name, type, starting_balance_cents, is_spendable, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run('a-bank', 'u1', 'Bank', 'checking', 100_000, 1, 0, now, now);
  sqlite
    .prepare(
      'INSERT INTO accounts (id, owner_id, name, type, starting_balance_cents, is_spendable, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run('a-sav', 'u1', 'Savings', 'savings', 50_000, 0, 1, now, now);
  sqlite
    .prepare(
      'INSERT INTO categories (id, owner_id, name, kind, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run('c-food', 'u1', 'Food', 'expense', 0, now);

  // Recurring rule + paid linked transaction + client_id transaction + transfer linked to goal_contributions FK!
  sqlite
    .prepare(
      `INSERT INTO recurring_rules (
         id, owner_id, name, kind, is_main_payday, amount_cents, frequency,
         anchor_date, track_from_date, account_id, status, auto_post, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run('r-gym', 'u1', 'Gym', 'subscription', 0, 2_900, 'monthly', '2026-12-15', '2026-12-01', 'a-bank', 'active', 0, now, now);

  sqlite
    .prepare(
      `INSERT INTO transactions (
         id, owner_id, client_id, type, signed_amount_cents, date, description,
         category_id, account_id, recurring_rule_id, recurring_due_date, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run('tx-gym', 'u1', 'cid-gym', 'expense', -2_900, '2026-12-15', 'Gym', 'c-food', 'a-bank', 'r-gym', '2026-12-15', now, now);

  sqlite
    .prepare(
      `INSERT INTO transactions (
         id, owner_id, client_id, type, signed_amount_cents, transfer_group_id, date, description,
         account_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run('tx-xfer-out', 'u1', 'cid-xfer', 'transfer', -10_000, 'tg-1', '2026-12-05', 'Goal transfer', 'a-bank', now, now);
  sqlite
    .prepare(
      `INSERT INTO transactions (
         id, owner_id, type, signed_amount_cents, transfer_group_id, date, description,
         account_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run('tx-xfer-in', 'u1', 'transfer', 10_000, 'tg-1', '2026-12-05', 'Goal transfer', 'a-sav', now, now);

  sqlite
    .prepare(
      `INSERT INTO goals (id, owner_id, name, account_id, target_cents, saved_cents, monthly_contribution_cents, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run('g1', 'u1', 'Trip', 'a-sav', 50_000, 10_000, 5_000, 0, now, now);
  sqlite
    .prepare(
      `INSERT INTO goal_contributions (id, owner_id, goal_id, amount_cents, linked_transaction_id, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('gc1', 'u1', 'g1', 10_000, 'tx-xfer-in', '2026-12-05', now);

  sqlite.close();
}

describe('migration 0003 (transactions rebuild + favorites + pre-migration SQLite backup)', () => {
  it('backs up DB with SQLite backup API, rebuilds transactions preserving rows/balances/FTS5/indexes/FKs, and allows +/- adjustments', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-mig0003-'));
    const dbPath = path.join(tmpDir, 'peel.db');

    try {
      buildPopulatedPre0003Db(dbPath);

      // Run createDatabase() -> should create pre-migration backup via SQLite backup API and apply 0003
      const handle = createDatabase(dbPath);

      // 1. Pre-migration backup exists and is a valid readable pre-0003 SQLite DB
      const backupDir = path.join(tmpDir, 'backups');
      const backups = fs
        .readdirSync(backupDir)
        .filter((f) => f.startsWith('pre-migration-') && f.endsWith('.db'));
      expect(backups).toHaveLength(1);
      const backupDb = new Database(path.join(backupDir, backups[0]!), { readonly: true });
      const backupTxCount = (
        backupDb.prepare('SELECT COUNT(*) AS c FROM transactions').get() as { c: number }
      ).c;
      expect(backupTxCount).toBe(3);
      backupDb.close();

      // Test retention keeps only last PRE_MIGRATION_BACKUP_RETENTION copies
      for (let i = 0; i < PRE_MIGRATION_BACKUP_RETENTION + 2; i++) {
        createPreMigrationBackup(dbPath, `test_${i}`, PRE_MIGRATION_BACKUP_RETENTION);
      }
      const afterPrune = fs
        .readdirSync(backupDir)
        .filter((f) => f.startsWith('pre-migration-') && f.endsWith('.db'));
      expect(afterPrune).toHaveLength(PRE_MIGRATION_BACKUP_RETENTION);

      // 2. Row counts, balances, goal_contributions FK, and FTS5 search match identically!
      const txCount = (
        handle.sqlite.prepare('SELECT COUNT(*) AS c FROM transactions').get() as { c: number }
      ).c;
      expect(txCount).toBe(3);

      const accts = listAccountsWithBalances(handle, 'u1');
      expect(accts.find((a) => a.id === 'a-bank')?.balanceCents).toBe(87_100); // 1000 - 29 - 100
      expect(accts.find((a) => a.id === 'a-sav')?.balanceCents).toBe(60_000); // 500 + 100

      const gc = handle.sqlite
        .prepare('SELECT linked_transaction_id FROM goal_contributions WHERE id = ?')
        .get('gc1') as { linked_transaction_id: string | null };
      expect(gc.linked_transaction_id).toBe('tx-xfer-in');

      expect(listTransactionsPage(handle, 'u1', { q: 'gym' }).items).toHaveLength(1);

      // 3. Verify ALL 7 indexes and ALL 3 FTS triggers were recreated
      const indexes = (
        handle.sqlite
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'transactions'`)
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
      for (const expectedIdx of [
        'idx_tx_owner_date_id',
        'idx_tx_owner_account_balance',
        'idx_tx_owner_category_date',
        'idx_tx_owner_desc_cat',
        'idx_tx_owner_client_id',
        'idx_tx_owner_recurring_occ',
        'idx_tx_owner_import_hash'
      ]) {
        expect(indexes).toContain(expectedIdx);
      }

      const triggers = (
        handle.sqlite
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'transactions'`)
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
      expect(triggers).toEqual(
        expect.arrayContaining(['trg_tx_fts_insert', 'trg_tx_fts_update', 'trg_tx_fts_delete'])
      );

      // 4. Constraints work: duplicate client_id & duplicate recurring occurrence rejected
      const now = Date.now();
      expect(() =>
        handle.sqlite
          .prepare(
            `INSERT INTO transactions (id, owner_id, client_id, type, signed_amount_cents, date, description, account_id, created_at, updated_at)
             VALUES ('dup-cid', 'u1', 'cid-gym', 'expense', -100, '2026-12-08', 'Dup', 'a-bank', ?, ?)`
          )
          .run(now, now)
      ).toThrow();

      expect(() =>
        handle.sqlite
          .prepare(
            `INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, account_id, recurring_rule_id, recurring_due_date, created_at, updated_at)
             VALUES ('dup-bill', 'u1', 'expense', -2900, '2026-12-15', 'Dup bill', 'a-bank', 'r-gym', '2026-12-15', ?, ?)`
          )
          .run(now, now)
      ).toThrow();

      // 5. Adjustments allow BOTH positive and negative amounts, reject 0, and sync FTS5
      handle.sqlite
        .prepare(
          `INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, account_id, created_at, updated_at)
           VALUES ('adj-neg', 'u1', 'adjustment', -1250, '2026-12-08', 'Balance adjustment down', 'a-bank', ?, ?)`
        )
        .run(now, now);
      handle.sqlite
        .prepare(
          `INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, account_id, created_at, updated_at)
           VALUES ('adj-pos', 'u1', 'adjustment', 2500, '2026-12-08', 'Balance adjustment up', 'a-bank', ?, ?)`
        )
        .run(now, now);
      expect(() =>
        handle.sqlite
          .prepare(
            `INSERT INTO transactions (id, owner_id, type, signed_amount_cents, date, description, account_id, created_at, updated_at)
             VALUES ('adj-zero', 'u1', 'adjustment', 0, '2026-12-08', 'Invalid zero', 'a-bank', ?, ?)`
          )
          .run(now, now)
      ).toThrow();

      expect(listAccountsWithBalances(handle, 'u1').find((a) => a.id === 'a-bank')?.balanceCents).toBe(
        87_100 - 1_250 + 2_500
      );
      expect(listTransactionsPage(handle, 'u1', { q: 'adjustment' }).items).toHaveLength(2);

      handle.sqlite.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('keeps the old database completely intact and usable if a migration fails mid-way', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'peel-migfail-'));
    const dbPath = path.join(tmpDir, 'peel.db');
    const badMigDir = path.join(tmpDir, 'bad-drizzle');

    try {
      buildPopulatedPre0003Db(dbPath);
      fs.cpSync(path.resolve(process.cwd(), 'drizzle'), badMigDir, { recursive: true });
      // Inject a failing SQL statement mid-migration in 0003
      const mig3Path = path.join(badMigDir, '0003_bored_dragon_lord.sql');
      fs.appendFileSync(mig3Path, '--> statement-breakpoint\nSELECT * FROM non_existent_table_boom;');

      expect(() => createDatabase(dbPath, { migrationsFolder: badMigDir })).toThrow();

      // Old database must still open cleanly with all 3 original transactions intact (rolled back!)
      const checkDb = new Database(dbPath, { readonly: true });
      const count = (checkDb.prepare('SELECT COUNT(*) AS c FROM transactions').get() as { c: number }).c;
      expect(count).toBe(3);
      const favTable = checkDb
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'favorites'`)
        .get();
      expect(favTable).toBeUndefined();
      checkDb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
