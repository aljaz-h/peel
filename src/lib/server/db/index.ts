import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { getEnv } from '../env';
import * as schema from './schema';

export type PeelDb = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: PeelDb;
}

const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'drizzle');

/**
 * Ensures owner-scoped FTS5 virtual table and sync triggers exist.
 * Kept idempotent and executed right after Drizzle migrations.
 */
export function ensureFtsSetup(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS transactions_fts USING fts5(
      tx_id UNINDEXED,
      owner_id UNINDEXED,
      description,
      notes,
      tokenize = 'unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS trg_tx_fts_insert
    AFTER INSERT ON transactions
    WHEN NEW.deleted_at IS NULL
    BEGIN
      INSERT INTO transactions_fts (tx_id, owner_id, description, notes)
      VALUES (NEW.id, NEW.owner_id, NEW.description, COALESCE(NEW.notes, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS trg_tx_fts_delete
    AFTER DELETE ON transactions
    BEGIN
      DELETE FROM transactions_fts WHERE tx_id = OLD.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_tx_fts_update
    AFTER UPDATE ON transactions
    BEGIN
      DELETE FROM transactions_fts WHERE tx_id = OLD.id;
      INSERT INTO transactions_fts (tx_id, owner_id, description, notes)
      SELECT NEW.id, NEW.owner_id, NEW.description, COALESCE(NEW.notes, '')
      WHERE NEW.deleted_at IS NULL;
    END;
  `);
}

export function createDatabase(databasePath: string): DatabaseHandle {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const sqlite = new Database(databasePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('temp_store = MEMORY');

  const db = drizzle(sqlite, { schema });

  if (fs.existsSync(MIGRATIONS_FOLDER)) {
    migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  }
  ensureFtsSetup(sqlite);

  return { sqlite, db };
}

let cachedHandle: DatabaseHandle | null = null;
let cachedPath: string | null = null;

export function getDbHandle(): DatabaseHandle {
  const { databasePath } = getEnv();
  if (!cachedHandle || cachedPath !== databasePath) {
    if (cachedHandle) {
      cachedHandle.sqlite.close();
    }
    cachedHandle = createDatabase(databasePath);
    cachedPath = databasePath;
  }
  return cachedHandle;
}

export function getDb(): PeelDb {
  return getDbHandle().db;
}

export function closeDb(): void {
  if (cachedHandle) {
    cachedHandle.sqlite.close();
    cachedHandle = null;
    cachedPath = null;
  }
}
