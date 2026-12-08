#!/usr/bin/env node
/**
 * Server-side 2FA recovery CLI for Peel.
 *
 * Disables TOTP two-factor authentication, removes recovery codes, and clears
 * pending 2FA login challenges for a user. Pass `--clear-passkeys` to also
 * remove all registered passkeys for that user.
 *
 * Usage (inside Docker):
 *   docker exec peel node scripts/reset-2fa.mjs <username> [--clear-passkeys]
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const args = process.argv.slice(2);
const clearPasskeys = args.includes('--clear-passkeys');
const username = args.find((a) => !a.startsWith('--'))?.trim();

if (!username) {
  console.error('Usage: node scripts/reset-2fa.mjs <username> [--clear-passkeys]');
  process.exit(1);
}

const dbPath = path.resolve(process.env.DATABASE_PATH || '/data/peel.db');
if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

try {
  /** @type {{ id: string; username: string } | undefined} */
  const user = /** @type {any} */ (
    db.prepare('SELECT id, username FROM users WHERE username = ?').get(username)
  );
  if (!user) {
    console.error(`User "${username}" not found.`);
    process.exit(1);
  }

  const run = db.transaction(() => {
    const tfa = db.prepare('DELETE FROM user_two_factor WHERE owner_id = ?').run(user.id).changes;
    const codes = db.prepare('DELETE FROM recovery_codes WHERE owner_id = ?').run(user.id).changes;
    const challenges = db
      .prepare('DELETE FROM auth_challenges WHERE owner_id = ?')
      .run(user.id).changes;
    const passkeysRemoved = clearPasskeys
      ? db.prepare('DELETE FROM passkeys WHERE owner_id = ?').run(user.id).changes
      : 0;
    return { tfa, codes, challenges, passkeysRemoved };
  });

  const res = run();
  console.log(
    `2FA reset complete for "${user.username}" (totpRemoved=${res.tfa}, recoveryCodesRemoved=${res.codes}, challengesCleared=${res.challenges}, passkeysRemoved=${res.passkeysRemoved}).`
  );
} finally {
  db.close();
}
