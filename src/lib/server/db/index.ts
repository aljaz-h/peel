import { execFileSync } from 'node:child_process';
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
export const PRE_MIGRATION_BACKUP_RETENTION = 5;

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

/**
 * Checks whether an existing SQLite database has pending Drizzle migrations.
 * Returns the latest pending migration tag, or null if up to date / fresh empty DB.
 */
export function getPendingMigrationTag(
  sqlite: Database.Database,
  migrationsFolder: string = MIGRATIONS_FOLDER
): string | null {
  const journalPath = path.join(migrationsFolder, 'meta', '_journal.json');
  if (!fs.existsSync(journalPath)) return null;

  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries?: JournalEntry[];
  };
  const entries = journal.entries ?? [];
  if (entries.length === 0) return null;

  // Brand-new empty DB (no user tables yet) does not need a pre-migration backup
  const existingTable = sqlite
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1`
    )
    .get() as { name: string } | undefined;
  if (!existingTable) return null;

  const hasMigrationsTable = sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'`)
    .get();
  if (!hasMigrationsTable) {
    return entries[entries.length - 1]!.tag;
  }

  const lastApplied = sqlite
    .prepare(`SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1`)
    .get() as { created_at: number } | undefined;

  const lastWhen = lastApplied ? Number(lastApplied.created_at) : -1;
  const pending = entries.filter((e) => e.when > lastWhen);
  return pending.length > 0 ? pending[pending.length - 1]!.tag : null;
}

/**
 * Creates a consistent snapshot of `srcPath` at `destPath` using SQLite's native
 * Online Backup API (`better-sqlite3` `db.backup()`), safe even in WAL mode.
 *
 * NOTE: Pre-migration copies are unencrypted SQLite database files kept locally
 * under `<dbDir>/backups/` for quick rollback if a schema upgrade fails.
 */
export function createSqliteBackupSync(srcPath: string, destPath: string): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const script = `
    const Database = require('better-sqlite3');
    const src = new Database(process.env.PEEL_BACKUP_SRC, { readonly: true });
    src.backup(process.env.PEEL_BACKUP_DEST)
      .then(() => { src.close(); })
      .catch((err) => { try { src.close(); } catch {} console.error(err); process.exit(1); });
  `;
  execFileSync(process.execPath, ['-e', script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PEEL_BACKUP_SRC: srcPath,
      PEEL_BACKUP_DEST: destPath
    },
    stdio: 'pipe'
  });
}

export function createPreMigrationBackup(
  databasePath: string,
  tag: string,
  keepCount: number = PRE_MIGRATION_BACKUP_RETENTION
): string {
  const backupDir = path.join(path.dirname(databasePath), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `pre-migration-${stamp}-${safeTag}.db`;
  const destPath = path.join(backupDir, fileName);

  createSqliteBackupSync(databasePath, destPath);

  // Prune older pre-migration copies beyond retention limit
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('pre-migration-') && f.endsWith('.db'))
    .sort()
    .reverse();

  for (const old of files.slice(Math.max(1, keepCount))) {
    fs.rmSync(path.join(backupDir, old), { force: true });
  }

  return destPath;
}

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

export function createDatabase(
  databasePath: string,
  options?: { migrationsFolder?: string }
): DatabaseHandle {
  const migrationsFolder = options?.migrationsFolder ?? MIGRATIONS_FOLDER;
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

  try {
    if (fs.existsSync(migrationsFolder)) {
      const pendingTag = getPendingMigrationTag(sqlite, migrationsFolder);
      if (pendingTag && databasePath !== ':memory:' && fs.existsSync(databasePath)) {
        createPreMigrationBackup(databasePath, pendingTag);
      }

      // Disable foreign keys outside Drizzle's BEGIN..COMMIT so SQLite table rebuilds
      // (e.g. migration 0003 updating CHECK constraints on transactions) succeed when
      // child tables reference transactions(id), then immediately re-enable and verify FKs.
      sqlite.pragma('foreign_keys = OFF');
      try {
        migrate(db, { migrationsFolder });
      } finally {
        sqlite.pragma('foreign_keys = ON');
      }

      const fkErrors = sqlite.pragma('foreign_key_check') as unknown[];
      if (fkErrors.length > 0) {
        throw new Error(`Foreign key integrity check failed after migration: ${JSON.stringify(fkErrors)}`);
      }
    }
    ensureFtsSetup(sqlite);
  } catch (err) {
    try {
      sqlite.close();
    } catch {
      // ignore close errors
    }
    throw err;
  }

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

export function closeCachedDbSafely(): void {
  if (!cachedHandle) return;
  try {
    cachedHandle.sqlite.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore checkpoint errors if readonly/closing
  }
  try {
    cachedHandle.sqlite.close();
  } catch {
    // ignore close errors
  }
  cachedHandle = null;
  cachedPath = null;
}

export function closeDb(): void {
  if (cachedHandle) {
    cachedHandle.sqlite.close();
    cachedHandle = null;
    cachedPath = null;
  }
}
