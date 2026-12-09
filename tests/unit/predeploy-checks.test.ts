import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkLoginRateLimit, recordLoginAttempt } from '#lib/server/auth/rate-limit';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import { users } from '#lib/server/db/schema';
import {
  BACKUP_UPLOAD_MAX_BYTES,
  CSV_IMPORT_MAX_BYTES,
  DEFAULT_MAX_BODY_BYTES,
  RECEIPT_UPLOAD_MAX_BYTES,
  checkBodySizeLimit,
  resolveMaxBodyBytes
} from '#lib/server/http/body-limit';
import { parseTrustedProxyHops, resolveClientIp } from '#lib/server/http/client-ip';
import { createAccount, listAccountsWithBalances } from '#lib/server/queries/accounts';
import { createCategory } from '#lib/server/queries/categories';
import { createTransaction } from '#lib/server/queries/transactions';

const tempDirs: string[] = [];

function makeTempDb(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `peel-predeploy-${name}-`));
  tempDirs.push(dir);
  const dbPath = path.join(dir, 'peel.db');
  const handle = createDatabase(dbPath);
  const ownerId = 'owner-predeploy-1';
  const now = Date.now();
  handle.db
    .insert(users)
    .values({
      id: ownerId,
      username: 'alex',
      passwordHash: 'scrypt-dummy-hash',
      createdAt: now,
      updatedAt: now
    })
    .run();
  return { dir, dbPath, handle, ownerId };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on Windows
    }
  }
});

describe('Pre-deploy checks: body limits, TRUSTED_PROXY, batch-7 backup db:check & split repair', () => {
  it('enforces 64 KB cap on all unauthenticated routes (rejects 100 MB POST /login early) and per-route upload caps when authenticated', () => {
    const hundredMb = 100 * 1024 * 1024;

    // 100 MB POST to /login, /setup, passkey, bad-token API, and unauthenticated backup restore -> rejected early
    for (const pathname of [
      '/login',
      '/setup',
      '/api/auth/passkey/login-verify',
      '/api/v1/transactions',
      '/api/mcp',
      '/api/backup/restore',
      '/api/receipts'
    ]) {
      const req = new Request(`http://localhost:3000${pathname}`, {
        method: 'POST',
        headers: { 'content-length': String(hundredMb) }
      });
      const res = checkBodySizeLimit(req, pathname, false);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.maxBytes).toBe(DEFAULT_MAX_BODY_BYTES);
        expect(res.contentLength).toBe(hundredMb);
      }
    }

    // Authenticated upload routes get their exact higher caps; normal authenticated routes stay at 64 KB
    expect(resolveMaxBodyBytes('/api/receipts', true)).toBe(RECEIPT_UPLOAD_MAX_BYTES);
    expect(resolveMaxBodyBytes('/api/import/csv', true)).toBe(CSV_IMPORT_MAX_BYTES);
    expect(resolveMaxBodyBytes('/api/backup/restore', true)).toBe(BACKUP_UPLOAD_MAX_BYTES);
    expect(resolveMaxBodyBytes('/api/backup/encrypted', true)).toBe(BACKUP_UPLOAD_MAX_BYTES);
    expect(resolveMaxBodyBytes('/api/transactions', true)).toBe(DEFAULT_MAX_BODY_BYTES);
    expect(resolveMaxBodyBytes('/settings', true)).toBe(DEFAULT_MAX_BODY_BYTES);
  });

  it('prevents X-Forwarded-For spoofing from bypassing login rate limits when TRUSTED_PROXY is off, and picks right-most hop when enabled', () => {
    const { handle } = makeTempDb('ratelimit');
    try {
      expect(parseTrustedProxyHops('off')).toBe(0);
      expect(parseTrustedProxyHops('0')).toBe(0);
      expect(parseTrustedProxyHops('')).toBe(0);
      expect(parseTrustedProxyHops('1')).toBe(1);
      expect(parseTrustedProxyHops('2')).toBe(2);

      // With TRUSTED_PROXY=off, rotating spoofed X-Forwarded-For headers MUST NOT bypass login rate limiting
      for (let i = 1; i <= 5; i++) {
        const req = new Request('http://localhost:3000/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': `203.0.113.${i}` }
        });
        const ip = resolveClientIp(req, () => '198.51.100.42', 'off', 'false');
        expect(ip).toBe('198.51.100.42');
        expect(checkLoginRateLimit(handle.db, ip, 'alex').allowed).toBe(true);
        recordLoginAttempt(handle.db, ip, 'alex', false);
      }

      // 6th attempt with yet another spoofed X-Forwarded-For is blocked!
      const req6 = new Request('http://localhost:3000/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '192.0.2.99' }
      });
      const ip6 = resolveClientIp(req6, () => '198.51.100.42', 'off', 'false');
      expect(ip6).toBe('198.51.100.42');
      expect(checkLoginRateLimit(handle.db, ip6, 'alex').allowed).toBe(false);

      // With TRUSTED_PROXY=1 (e.g. Tailscale Serve / Caddy), attacker-prepended IP on the left is ignored
      const proxiedReq = new Request('http://localhost:3000/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '1.2.3.4, 100.64.0.7' }
      });
      expect(resolveClientIp(proxiedReq, () => '127.0.0.1', '1', 'false')).toBe('100.64.0.7');

      // With TRUSTED_PROXY=2 (e.g. Cloudflare -> Caddy), selects 2nd from right
      const twoHopReq = new Request('http://localhost:3000/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.9, 10.0.0.5' }
      });
      expect(resolveClientIp(twoHopReq, () => '127.0.0.1', '2', 'false')).toBe('198.51.100.9');
    } finally {
      handle.sqlite.close();
    }
  });

  it('passes db:check on a restored batch-7 backup with splits, detects corrupted splits, and safely repairs them with dry-run + backup', () => {
    const src = makeTempDb('b7-src');
    const dst = makeTempDb('b7-dst');

    try {
      const acctId = createAccount(src.handle, src.ownerId, {
        name: 'Checking',
        type: 'checking',
        startingBalanceCents: 100_000,
        isSpendable: true
      });
      const catFoodId = createCategory(src.handle, src.ownerId, { name: 'Food', kind: 'expense' });
      const catHomeId = createCategory(src.handle, src.ownerId, { name: 'Home', kind: 'expense' });

      createTransaction(src.handle, src.ownerId, {
        type: 'expense',
        amountCents: 5000,
        date: '2026-12-01',
        description: 'Supermarket split',
        accountId: acctId,
        categoryId: null,
        splits: [
          { categoryId: catFoodId, amountCents: 3500 },
          { categoryId: catHomeId, amountCents: 1500 }
        ]
      });

      const backup = exportOwnerBackup(src.handle, src.ownerId);
      restoreOwnerBackup(dst.handle, dst.ownerId, backup);
      dst.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)');

      // 1. db:check passes cleanly on the restored batch-7 backup with splits
      const checkOut = execFileSync(process.execPath, ['scripts/check-integrity.mjs'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_PATH: dst.dbPath },
        encoding: 'utf8'
      });
      expect(JSON.parse(checkOut).ok).toBe(true);

      // 2. Simulate a pre-v0.8.0 corrupted split edit (tx changed to €60.00 while splits still sum to €50.00)
      dst.handle.sqlite
        .prepare("UPDATE transactions SET signed_amount_cents = -6000 WHERE description = 'Supermarket split'")
        .run();
      dst.handle.sqlite.pragma('wal_checkpoint(TRUNCATE)');

      const balanceBefore = listAccountsWithBalances(dst.handle, dst.ownerId)[0]!.balanceCents;

      // db:check must now fail with non-zero exit code
      let checkFailed = false;
      try {
        execFileSync(process.execPath, ['scripts/check-integrity.mjs'], {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_PATH: dst.dbPath },
          encoding: 'utf8',
          stdio: 'pipe'
        });
      } catch {
        checkFailed = true;
      }
      expect(checkFailed).toBe(true);

      // 3. Dry run reports mismatch and makes ZERO changes
      let dryOut = '';
      try {
        execFileSync(process.execPath, ['scripts/repair-splits.mjs'], {
          cwd: process.cwd(),
          env: { ...process.env, DATABASE_PATH: dst.dbPath },
          encoding: 'utf8',
          stdio: 'pipe'
        });
      } catch (err) {
        dryOut = String((err as { stdout?: string }).stdout ?? '');
      }
      const dryJson = JSON.parse(dryOut);
      expect(dryJson.mode).toBe('dry-run');
      expect(dryJson.mismatched).toBe(1);
      expect(dryJson.plan[0].partsAfter.reduce((a: number, p: { amountCents: number }) => a + p.amountCents, 0)).toBe(6000);

      // 4. --apply backs up first, repairs split parts to sum to 6000, leaves account balance unchanged
      const applyOut = execFileSync(process.execPath, ['scripts/repair-splits.mjs', '--apply'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_PATH: dst.dbPath },
        encoding: 'utf8'
      });
      const applyJson = JSON.parse(applyOut);
      expect(applyJson.ok).toBe(true);
      expect(applyJson.repaired).toBe(1);
      expect(fs.existsSync(applyJson.backupPath)).toBe(true);

      // Account balance MUST be untouched
      const balanceAfter = listAccountsWithBalances(dst.handle, dst.ownerId)[0]!.balanceCents;
      expect(balanceAfter).toBe(balanceBefore);

      // db:check now passes again!
      const checkAfter = execFileSync(process.execPath, ['scripts/check-integrity.mjs'], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_PATH: dst.dbPath },
        encoding: 'utf8'
      });
      expect(JSON.parse(checkAfter).ok).toBe(true);
    } finally {
      src.handle.sqlite.close();
      dst.handle.sqlite.close();
    }
  });
});
