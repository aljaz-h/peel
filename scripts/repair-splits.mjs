#!/usr/bin/env node
/**
 * Safe repair tool for split transactions whose parts do not equal ABS(signed_amount_cents)
 * (e.g. from editing a split transaction prior to v0.8.0).
 *
 * Defaults to DRY RUN (makes zero changes). Pass --apply to back up first and repair.
 *
 * Usage:
 *   docker exec peel node scripts/repair-splits.mjs            # dry run
 *   docker exec peel node scripts/repair-splits.mjs --apply    # backup + repair
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const apply = process.argv.includes('--apply');
const dbPath = process.env.DATABASE_PATH || path.resolve(process.cwd(), 'data/peel.db');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

/**
 * @typedef {{ id: string; categoryId: string; amountCents: number }} SplitPartRow
 * @typedef {{ id: string; amountCents: number; keep: boolean }} RepairedPart
 * @typedef {{ id: string; date: string; description: string; txTotal: number; splitSum: number }} MismatchedTxRow
 */

/**
 * Proportionally rebalance positive integer split parts so they sum exactly to targetTotal.
 * Never alters the parent transaction amount (account balances stay unchanged).
 *
 * @param {SplitPartRow[]} parts
 * @param {number} targetTotal
 * @returns {RepairedPart[]}
 */
function rebalanceParts(parts, targetTotal) {
  const currentSum = parts.reduce((acc, p) => acc + p.amountCents, 0);
  if (parts.length === 0 || targetTotal <= 0) return [];

  if (targetTotal < parts.length) {
    // Edge case: target is smaller than number of parts in cents; keep first part with full total
    const first = parts[0];
    return first ? [{ id: first.id, amountCents: targetTotal, keep: true }] : [];
  }

  if (currentSum <= 0) {
    const base = Math.floor(targetTotal / parts.length);
    const rem = targetTotal - base * parts.length;
    return parts.map((p, idx) => ({
      id: p.id,
      amountCents: base + (idx === 0 ? rem : 0),
      keep: true
    }));
  }

  // Proportional integer scaling with at least 1 cent per part; remainder goes to largest part
  const scaled = parts.map((p) => ({
    id: p.id,
    amountCents: Math.max(1, Math.floor((p.amountCents * targetTotal) / currentSum)),
    keep: true
  }));

  let diff = targetTotal - scaled.reduce((acc, p) => acc + p.amountCents, 0);
  if (diff !== 0) {
    // Pick the largest part that can safely absorb diff while remaining >= 1
    let targetIdx = 0;
    for (let i = 1; i < scaled.length; i++) {
      const cur = scaled[i];
      const best = scaled[targetIdx];
      if (cur && best && cur.amountCents > best.amountCents) {
        targetIdx = i;
      }
    }
    const targetPart = scaled[targetIdx];
    if (targetPart && targetPart.amountCents + diff >= 1) {
      targetPart.amountCents += diff;
    } else {
      // Fallback: distribute negative diff across parts > 1
      for (const part of scaled) {
        if (diff >= 0) break;
        const take = Math.min(part.amountCents - 1, -diff);
        part.amountCents -= take;
        diff += take;
      }
    }
  }

  return scaled;
}

async function main() {
  const db = new Database(dbPath, { readonly: !apply });

  try {
    const mismatched = /** @type {MismatchedTxRow[]} */ (
      db
        .prepare(
          `SELECT t.id, t.date, t.description, ABS(t.signed_amount_cents) AS txTotal, SUM(s.amount_cents) AS splitSum
         FROM transactions t
         INNER JOIN transaction_splits s ON s.transaction_id = t.id
         GROUP BY t.id
         HAVING txTotal != splitSum`
        )
        .all()
    );

    if (mismatched.length === 0) {
      console.log(JSON.stringify({ ok: true, mode: apply ? 'apply' : 'dry-run', mismatched: 0 }));
      return;
    }

    const plan = mismatched.map((row) => {
      const parts = /** @type {SplitPartRow[]} */ (
        db
          .prepare(
            `SELECT id, category_id AS categoryId, amount_cents AS amountCents
           FROM transaction_splits
           WHERE transaction_id = ?
           ORDER BY id ASC`
          )
          .all(row.id)
      );
      const proposed = rebalanceParts(parts, row.txTotal);
      return {
        transactionId: row.id,
        date: row.date,
        txTotalCents: row.txTotal,
        oldSplitSumCents: row.splitSum,
        partsBefore: parts.map((p) => ({ id: p.id, amountCents: p.amountCents })),
        partsAfter: proposed.map((p) => ({ id: p.id, amountCents: p.amountCents }))
      };
    });

    if (!apply) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            mode: 'dry-run',
            mismatched: plan.length,
            message: 'Dry run only — no changes made. Re-run with --apply to back up and repair.',
            plan
          },
          null,
          2
        )
      );
      process.exitCode = 1;
      return;
    }

    // Create a consistent SQLite backup before modifying anything
    const backupDir = path.join(path.dirname(dbPath), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(backupDir, `pre-repair-splits-${stamp}.db`);
    await db.backup(backupPath);

    const updateStmt = db.prepare('UPDATE transaction_splits SET amount_cents = ? WHERE id = ?');
    const deleteStmt = db.prepare('DELETE FROM transaction_splits WHERE id = ?');

    const tx = db.transaction(() => {
      for (const item of plan) {
        const keepIds = new Set(item.partsAfter.map((p) => p.id));
        for (const p of item.partsBefore) {
          if (!keepIds.has(p.id)) {
            deleteStmt.run(p.id);
          }
        }
        for (const p of item.partsAfter) {
          updateStmt.run(p.amountCents, p.id);
        }
      }
    });
    tx();

    const remaining = db
      .prepare(
        `SELECT t.id
         FROM transactions t
         INNER JOIN transaction_splits s ON s.transaction_id = t.id
         GROUP BY t.id
         HAVING ABS(t.signed_amount_cents) != SUM(s.amount_cents)`
      )
      .all();

    console.log(
      JSON.stringify({
        ok: remaining.length === 0,
        mode: 'apply',
        repaired: plan.length,
        remainingMismatched: remaining.length,
        backupPath
      })
    );
    if (remaining.length > 0) process.exitCode = 1;
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
