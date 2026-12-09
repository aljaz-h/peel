#!/usr/bin/env node
/**
 * Peel database & receipt integrity checker (plain Node ESM — runs inside Docker).
 * Usage:
 *   docker exec peel node scripts/check-integrity.mjs
 *   DATABASE_PATH=./data/peel.db node scripts/check-integrity.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const dbPath = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data/peel.db');
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true });
const issues = [];

try {
  // 1. SQLite B-tree & page integrity
  const integrity = db.pragma('integrity_check');
  const first = Array.isArray(integrity) ? integrity[0] : integrity;
  if (!first || first.integrity_check !== 'ok') {
    issues.push(`SQLite integrity_check failed: ${JSON.stringify(integrity)}`);
  }

  // 2. Foreign key integrity
  const fkErrors = db.pragma('foreign_key_check');
  if (Array.isArray(fkErrors) && fkErrors.length > 0) {
    issues.push(`Foreign key violations (${fkErrors.length}): ${JSON.stringify(fkErrors.slice(0, 5))}`);
  }

  // 3. Split purchase sum invariant: sum(transaction_splits.amount_cents) === ABS(transactions.signed_amount_cents)
  const badSplits = db
    .prepare(
      `SELECT t.id, ABS(t.signed_amount_cents) AS txTotal, SUM(s.amount_cents) AS splitSum
       FROM transactions t
       INNER JOIN transaction_splits s ON s.transaction_id = t.id
       GROUP BY t.id
       HAVING txTotal != splitSum`
    )
    .all();
  if (badSplits.length > 0) {
    issues.push(`Split sum mismatches (${badSplits.length}): ${JSON.stringify(badSplits.slice(0, 5))}`);
  }

  // 4. Transfer pair balance invariant: each transfer_group_id must sum to 0
  const badTransfers = db
    .prepare(
      `SELECT transfer_group_id AS groupId, COUNT(*) AS legs, SUM(signed_amount_cents) AS net
       FROM transactions
       WHERE transfer_group_id IS NOT NULL AND deleted_at IS NULL
       GROUP BY transfer_group_id
       HAVING net != 0 OR legs != 2`
    )
    .all();
  if (badTransfers.length > 0) {
    issues.push(`Unbalanced transfers (${badTransfers.length}): ${JSON.stringify(badTransfers.slice(0, 5))}`);
  }

  // 5. FTS5 row parity with transactions
  const txCount = /** @type {{ c: number }} */ (
    db.prepare('SELECT count(*) AS c FROM transactions').get()
  ).c;
  const ftsCount = /** @type {{ c: number }} */ (
    db.prepare('SELECT count(*) AS c FROM transactions_fts').get()
  ).c;
  if (txCount !== ftsCount) {
    issues.push(`FTS5 parity mismatch: transactions=${txCount}, transactions_fts=${ftsCount}`);
  }

  // 6. Receipt files on disk vs transaction_receipts DB rows
  const receiptsRoot = path.join(path.dirname(dbPath), 'receipts');
  const dbReceipts = /** @type {Array<{ ownerId: string; fileName: string }>} */ (
    db
      .prepare('SELECT owner_id AS ownerId, file_name AS fileName FROM transaction_receipts')
      .all()
  );
  const expectedSet = new Set(dbReceipts.map((r) => `${r.ownerId}/${r.fileName}`));

  for (const r of dbReceipts) {
    const p = path.join(receiptsRoot, r.ownerId, r.fileName);
    if (!fs.existsSync(p)) {
      issues.push(`Missing receipt file on disk: ${r.ownerId}/${r.fileName}`);
    }
  }

  if (fs.existsSync(receiptsRoot)) {
    for (const ownerDir of fs.readdirSync(receiptsRoot)) {
      const fullOwner = path.join(receiptsRoot, ownerDir);
      if (!fs.statSync(fullOwner).isDirectory()) continue;
      for (const file of fs.readdirSync(fullOwner)) {
        if (!expectedSet.has(`${ownerDir}/${file}`)) {
          issues.push(`Orphaned receipt file on disk: ${ownerDir}/${file}`);
        }
      }
    }
  }

  const accountsCount = /** @type {{ c: number }} */ (
    db.prepare('SELECT count(*) AS c FROM accounts').get()
  ).c;
  if (issues.length > 0) {
    console.error('PEEL INTEGRITY CHECK FAILED:');
    for (const i of issues) console.error(' -', i);
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      ok: true,
      dbPath,
      accounts: accountsCount,
      transactions: txCount,
      ftsRows: ftsCount,
      receipts: dbReceipts.length
    })
  );
} finally {
  db.close();
}
