import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawn } from 'node:child_process';
import { createSession } from '../src/lib/server/auth/session';
import { createDatabase, ensureFtsSetup } from '../src/lib/server/db';
import { listAccountsWithBalances } from '../src/lib/server/queries/accounts';
import { listCategories } from '../src/lib/server/queries/categories';
import { createGoal, recordGoalContribution } from '../src/lib/server/queries/goals';
import { createRecurringRule } from '../src/lib/server/queries/recurring';
import {
  getMonthSummary,
  getQuickEntrySuggestions,
  listAvailableMonths,
  listTransactionsPage
} from '../src/lib/server/queries/transactions';
import { createInitialOwner } from '../src/lib/server/setup';

const TOTAL_ROWS = Number.parseInt(process.env.SEED_COUNT ?? '500000', 10);
const DB_PATH = path.resolve(process.env.DATABASE_PATH ?? './data/bench-500k.db');
const BENCH_HTTP = process.env.BENCH_HTTP !== 'false';

const DESCRIPTIONS = [
  'Groceries',
  'Lunch',
  'Coffee',
  'Bus pass',
  'Train ticket',
  'Cinema',
  'Bookstore',
  'Pharmacy',
  'Electricity bill',
  'Internet bill',
  'Gym membership',
  'Supermarket run',
  'Bakery',
  'Hardware store',
  'Dinner with friends',
  'Streaming service',
  'Cloud storage',
  'Phone plan',
  'Haircut',
  'Bicycle repair'
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function makeDate(dayIndex: number): string {
  // Spread across 2017-01-01 to 2026-12-08 (~3630 days)
  const baseUtc = Date.UTC(2017, 0, 1);
  const dt = new Date(baseUtc + (dayIndex % 3630) * 86_400_000);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

async function run() {
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${DB_PATH}${suffix}`;
    if (fs.existsSync(target)) fs.rmSync(target, { force: true });
  }

  console.log(`Seeding ${TOTAL_ROWS.toLocaleString()} transactions into ${DB_PATH}...`);
  const handle = createDatabase(DB_PATH);
  const { userId } = await createInitialOwner(handle, {
    username: 'bench',
    password: 'bench-password-1234',
    currencyCode: 'EUR',
    timezone: 'UTC'
  });

  const accts = listAccountsWithBalances(handle, userId);
  const cats = listCategories(handle, userId);
  const expenseCats = cats.filter((c) => c.kind === 'expense');
  const incomeCat = cats.find((c) => c.kind === 'income')!;

  const t0 = performance.now();

  // Pause FTS triggers for bulk load, then rebuild FTS5 in one pass
  handle.sqlite.exec(`
    DROP TRIGGER IF EXISTS trg_tx_fts_insert;
    DROP TRIGGER IF EXISTS trg_tx_fts_update;
    DROP TRIGGER IF EXISTS trg_tx_fts_delete;
  `);

  const insertStmt = handle.sqlite.prepare(`
    INSERT INTO transactions (
      id, owner_id, client_id, type, signed_amount_cents, transfer_group_id,
      date, description, category_id, account_id, import_hash, notes,
      deleted_at, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
  `);

  const BATCH_SIZE = 25_000;
  const now = Date.now();
  const insertBatch = handle.sqlite.transaction((start: number, count: number) => {
    for (let i = start; i < start + count; i++) {
      const isIncome = i % 25 === 0;
      const type = isIncome ? 'income' : 'expense';
      const cents = isIncome ? 145_000 + (i % 5) * 10_000 : -((i % 9500) + 150);
      const date = makeDate(i);
      const desc = isIncome ? 'Paycheck' : DESCRIPTIONS[i % DESCRIPTIONS.length]!;
      const catId = isIncome ? incomeCat.id : expenseCats[i % expenseCats.length]!.id;
      const acctId = accts[i % accts.length]!.id;
      insertStmt.run(
        `tx-${String(i).padStart(7, '0')}-${randomUUID().slice(0, 8)}`,
        userId,
        type,
        cents,
        date,
        desc,
        catId,
        acctId,
        now,
        now
      );
    }
  });

  for (let offset = 0; offset < TOTAL_ROWS; offset += BATCH_SIZE) {
    insertBatch(offset, Math.min(BATCH_SIZE, TOTAL_ROWS - offset));
  }

  const tInsert = performance.now();
  console.log(`Inserted ${TOTAL_ROWS.toLocaleString()} rows in ${((tInsert - t0) / 1000).toFixed(2)}s`);

  // Bulk populate FTS5 and restore sync triggers
  handle.sqlite.exec(`
    INSERT INTO transactions_fts (tx_id, owner_id, description, notes)
    SELECT id, owner_id, description, COALESCE(notes, '')
    FROM transactions
    WHERE deleted_at IS NULL;
  `);
  ensureFtsSetup(handle.sqlite);

  // Seed realistic recurring rules (main payday + subscriptions) & goals so Home/Subs/Goals/What-if/Stats all run real work
  const bankAcct = accts[0]!;
  const cardAcct = accts[1] ?? bankAcct;
  createRecurringRule(handle, userId, {
    name: 'Paycheck',
    kind: 'income',
    isMainPayday: true,
    amountCents: 245_000,
    frequency: 'monthly',
    anchorDate: '2026-12-20',
    accountId: bankAcct.id,
    categoryId: incomeCat.id,
    status: 'active'
  });
  createRecurringRule(handle, userId, {
    name: 'Music',
    kind: 'subscription',
    amountCents: 1099,
    frequency: 'monthly',
    anchorDate: '2026-12-09',
    accountId: cardAcct.id,
    categoryId: expenseCats[0]!.id,
    status: 'active'
  });
  createRecurringRule(handle, userId, {
    name: 'Gym',
    kind: 'subscription',
    amountCents: 2900,
    frequency: 'monthly',
    anchorDate: '2026-12-15',
    accountId: cardAcct.id,
    categoryId: expenseCats[1]?.id ?? expenseCats[0]!.id,
    status: 'active'
  });
  const g1 = createGoal(handle, userId, {
    name: 'Summer trip',
    accountId: bankAcct.id,
    targetCents: 120_000,
    monthlyContributionCents: 9_400
  });
  recordGoalContribution(handle, userId, {
    goalId: g1,
    signedAmountCents: 45_000,
    date: '2026-12-01'
  });

  handle.sqlite.exec('ANALYZE;');

  const tFts = performance.now();
  console.log(`Built FTS5 index + ANALYZE in ${((tFts - tInsert) / 1000).toFixed(2)}s`);

  // --- Query benchmarks ---
  function measure<T>(label: string, fn: () => T): T {
    const s = performance.now();
    const res = fn();
    const ms = performance.now() - s;
    console.log(`  [SQL] ${label.padEnd(42)} ${ms.toFixed(2)} ms`);
    return res;
  }

  console.log('\nSQL Query Latency (500,000 rows):');
  const acctsWithBal = measure('listAccountsWithBalances (covering idx)', () =>
    listAccountsWithBalances(handle, userId)
  );
  const spendable = acctsWithBal
    .filter((a) => a.isSpendable)
    .reduce((sum, a) => sum + a.balanceCents, 0);
  measure('getMonthSummary (2026-12, reused bal)', () =>
    getMonthSummary(handle, userId, '2026-12', spendable)
  );
  measure('listAvailableMonths (2x B-tree seek)', () =>
    listAvailableMonths(handle, userId, '2026-12')
  );
  const p1 = measure('listTransactionsPage (page 1, 2026-12)', () =>
    listTransactionsPage(handle, userId, { month: '2026-12', limit: 30 })
  );
  measure('listTransactionsPage (cursor page 2)', () =>
    listTransactionsPage(handle, userId, { month: '2026-12', cursor: p1.nextCursor, limit: 30 })
  );
  measure('listTransactionsPage (FTS5 "groceries")', () =>
    listTransactionsPage(handle, userId, { q: 'groceries', limit: 30 })
  );
  measure('getQuickEntrySuggestions (bounded 500)', () => getQuickEntrySuggestions(handle, userId));

  // Create a session token for HTTP benchmarking against compiled node build
  const session = createSession(handle.db, userId, true);
  handle.sqlite.close();

  if (!BENCH_HTTP || !fs.existsSync(path.resolve('build/index.js'))) {
    console.log('\nSkipping HTTP benchmark (run `npm run build` first to include HTTP timing).');
    return;
  }

  const port = 4179;
  const server = spawn(process.execPath, ['build/index.js'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: `http://127.0.0.1:${port}`,
      DATABASE_PATH: DB_PATH,
      SECURE_COOKIES: 'false'
    },
    stdio: 'ignore'
  });

  try {
    // Wait for healthcheck
    const baseUrl = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(`${baseUrl}/api/health`);
        if (res.ok) break;
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    const headers = { cookie: `peel_session=${session.token}` };

    const budgetFailures: string[] = [];

    async function benchHttp(label: string, urlPath: string, budgetMs?: number) {
      // Warm once, then average 3 requests
      await fetch(`${baseUrl}${urlPath}`, { headers });
      const times: number[] = [];
      let status = 0;
      for (let i = 0; i < 3; i++) {
        const s = performance.now();
        const res = await fetch(`${baseUrl}${urlPath}`, { headers });
        await res.text();
        status = res.status;
        times.push(performance.now() - s);
      }
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const max = Math.max(...times);
      const budgetTag = budgetMs ? ` (budget <= ${budgetMs} ms)` : '';
      console.log(
        `  [HTTP ${status}] ${label.padEnd(36)} avg=${avg.toFixed(1)} ms  max=${max.toFixed(1)} ms${budgetTag}`
      );
      if (status !== 200) {
        budgetFailures.push(`${label}: expected HTTP 200, got ${status}`);
      }
      if (budgetMs && avg > budgetMs) {
        budgetFailures.push(`${label}: avg ${avg.toFixed(1)} ms exceeded budget ${budgetMs} ms`);
      }
    }

    console.log('\nProduction Server HTTP Latency (500,000 rows, node build):');
    await benchHttp('GET / (Home + Safe to spend + Forecast)', '/', 250);
    await benchHttp('GET /money (Current month SSR)', '/money', 250);
    await benchHttp('GET /money?month=all (All time SSR)', '/money?month=all', 400);
    await benchHttp('GET /money?q=groceries (FTS5 SSR)', '/money?q=groceries', 350);
    await benchHttp('GET /subs (Subscriptions SSR)', '/subs', 250);
    await benchHttp('GET /goals (Goals SSR)', '/goals', 250);
    await benchHttp('GET /stats (Stats SQL aggregates SSR)', '/stats', 300);
    await benchHttp('GET /what-if (What-if SSR)', '/what-if', 250);
    await benchHttp('GET /api/transactions?limit=30', '/api/transactions?limit=30', 50);
    await benchHttp('GET /settings (Accounts & cats SSR)', '/settings', 250);

    const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    console.log(`\nProcess RSS memory: ${rssMb} MB`);
    if (budgetFailures.length > 0) {
      console.error('\nPERFORMANCE BUDGET FAILURES:\n - ' + budgetFailures.join('\n - '));
      process.exitCode = 1;
    }
  } finally {
    server.kill();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
