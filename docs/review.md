# Peel Code & Security Review (Batch 8 — Complete)

Independent, skeptical audit of the codebase across security, money correctness, crash resilience, speed, code quality, usability, and operations.

> **Status (Step 2 complete):** All **Critical (C1–C2)**, **High (H1–H7)**, **Low (L1–L2)**, and **Medium (M1–M4, M6–M7)** findings below have been fixed and verified with unit, E2E, 500k budget, and Docker crash-recovery tests. Only optional large-file refactoring (`M5` Svelte file splitting) remains deferred to avoid risky broad UI churn.

---

## Critical Findings

### C1. Editing a split transaction corrupts split-sum integrity
- **File**: `src/lib/server/queries/transactions.ts` (`updateTransaction`, lines 645–693)
- **How to reproduce**:
  1. Create a €50.00 split expense (€35.00 Food + €15.00 Shopping).
  2. Edit the expense in `/money` and change its amount to €60.00 (or change its category).
  3. Account balance reflects `-€60.00`, while `transaction_splits` still holds €35.00 + €15.00 = €50.00. `/stats` and monthly category limits now disagree with the account ledger by €10.00.
- **Proposed fix**: Inside a SQLite transaction in `updateTransaction`, if `splits` are provided, validate `validateSplitParts(amountCents, splits)` and replace `transaction_splits` (setting parent `category_id = null`); if editing a previously split transaction without `splits` (single-category edit), delete its stale `transaction_splits` rows atomically. Add split editing support or explicit clear warning in `AddExpenseModal.svelte` + a unit test asserting `sum(splits) === abs(signed_amount_cents)`.

### C2. Missing `Content-Security-Policy` (CSP) header
- **File**: `src/hooks.server.ts` (lines 110–118)
- **How to reproduce**: Run `curl -I http://localhost:3000/login` — `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` are present, but `Content-Security-Policy` is absent.
- **Proposed fix**: Add a strict `Content-Security-Policy` header in `src/hooks.server.ts` (`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`) — or SvelteKit's built-in nonce/hash CSP in `svelte.config.js` — and verify zero CSP violations across all routes in Playwright.

---

## High Findings

### H1. Weekly Check-in "Mark paid" calls non-existent `/api/recurring/[id]/pay` (404)
- **File**: `src/lib/components/features/WeeklyCheckinModal.svelte` (line 26)
- **How to reproduce**: Enable Weekly Check-in, have an unpaid bill due today or earlier, open Weekly Check-in Step 1, and click **Mark paid**. Network request goes to `POST /api/recurring/<id>/pay` → **404 Not Found** (actual endpoint is `POST /api/recurring/<id>/mark-paid`).
- **Proposed fix**: Change the fetch URL to `/api/recurring/${ruleId}/mark-paid` and add an E2E test clicking **Mark paid** inside the Weekly Check-in modal.

### H2. `@sveltejs/adapter-node` default `BODY_SIZE_LIMIT` (512 KB) breaks receipt uploads and `.zip` backup restores in production Docker
- **Files**: `Dockerfile`, `docker-compose.yml`, `src/routes/api/backup/restore/+server.ts`, `src/routes/api/backup/encrypted/+server.ts`, `src/routes/api/receipts/+server.ts`
- **How to reproduce**: Upload a 2 MB JPEG receipt photo or restore a 2 MB `.zip` backup against the production Docker container (`node build`). Adapter-node rejects the request with **HTTP 413 Payload Too Large** before the route handler even runs.
- **Proposed fix**: Set `BODY_SIZE_LIMIT=125829120` (120 MB) in `Dockerfile` and `docker-compose.yml`, and enforce per-route size caps before reading the full body (`Content-Length` check + byte limit: 12 MB for `/api/receipts`, 105 MB for `/api/backup/restore` & `/api/backup/encrypted`, 15 MB for `/api/import/csv`).

### H3. Wrong or rotated `SECRETS_KEY` causes unhandled 500 errors
- **Files**: `src/lib/server/connections/webhooks.ts` (line 161), `src/lib/server/auth/totp.ts`, `src/lib/server/notifications/center.ts` (line 591)
- **How to reproduce**: Encrypt a TOTP secret, SMTP password, or webhook secret with `SECRETS_KEY=A`, restart Peel with `SECRETS_KEY=B`, and attempt 2FA login, test email, or test webhook. `decryptSecret()` throws an uncaught AES-GCM auth error instead of a clear recovery message.
- **Proposed fix**: Catch decryption failures gracefully at every call site, log a redacted warning, and return a clear, actionable message (e.g. `"Saved secret could not be decrypted — check that SECRETS_KEY matches the key used when it was saved, or re-save the secret."`). Add unit tests for wrong `SECRETS_KEY` across TOTP, SMTP, VAPID, and webhooks.

### H4. Permanent delete and Empty Trash leave orphaned receipt files on disk
- **File**: `src/lib/server/queries/transactions.ts` (`permanentDeleteTransaction`, `emptyTrash`, lines 800–833)
- **How to reproduce**: Attach a receipt photo to a transaction, move it to Trash, then permanently delete it or click Empty Trash. `transaction_receipts` rows cascade-delete in SQLite, but `/data/receipts/<ownerId>/<uuid>.jpg` remains on disk forever.
- **Proposed fix**: Query matching `transaction_receipts.file_name` rows before deleting the transactions and unlink those files via `deleteReceiptFile()` after the DB transaction commits. Add a unit test verifying disk cleanup.

### H5. Missing friendly error screen (`src/routes/+error.svelte`)
- **File**: `src/routes/+error.svelte` (missing)
- **How to reproduce**: Navigate to `/does-not-exist` while logged in. SvelteKit renders its unstyled default error text instead of a calm Peel screen.
- **Proposed fix**: Add `src/routes/+error.svelte` using Peel's tokens (dark/light) with a calm message, status code, and "Back to Home" button (never exposing stack traces or internal errors).

### H6. No graceful shutdown (`SIGTERM`/`SIGINT`) for SQLite WAL checkpoint & close
- **Files**: `src/lib/server/db/index.ts`, `src/hooks.server.ts`
- **How to reproduce**: Run `docker compose stop peel` while WAL writes are pending; Node exits without running `PRAGMA wal_checkpoint(TRUNCATE)` or `sqlite.close()`.
- **Proposed fix**: Register idempotent `SIGTERM` and `SIGINT` handlers that stop the maintenance interval, run `PRAGMA wal_checkpoint(TRUNCATE)`, and cleanly close the SQLite handle before exiting.

### H7. Missing rate limiting on token-authenticated & passkey endpoints
- **Files**: `src/routes/api/v1/*`, `src/routes/api/mcp/+server.ts`, `src/routes/api/calendar/[token]/+server.ts`, `src/routes/api/auth/passkey/login-verify/+server.ts`
- **How to reproduce**: Send 100 rapid invalid Bearer tokens to `/api/v1/balances` or `/api/mcp`, or rapid invalid tokens to `/api/calendar/<guess>.ics` — all return 401/404 with no throttling.
- **Proposed fix**: Add a lightweight in-memory sliding-window rate limiter (per IP, e.g. 60 req/min on `/api/v1/*`, `/api/mcp`, `/api/calendar/*`; 10 failed attempts/15 min on passkey verify) returning `429 Too Many Requests` with `Retry-After`.

---

## Medium Findings

### M1. Unpinned Docker base image & missing explicit `amd64` platform
- **Files**: `Dockerfile` (lines 3, 15), `docker-compose.yml`
- **How to reproduce**: `Dockerfile` uses floating `FROM node:24-slim` without a SHA-256 digest or `--platform=linux/amd64`.
- **Proposed fix**: Pin `node:24-slim` by explicit `linux/amd64` digest in `Dockerfile` and set `platform: linux/amd64` in `docker-compose.yml`.

### M2. No database integrity check command
- **Files**: `scripts/check-integrity.mjs` (missing), `package.json`, `Dockerfile`
- **How to reproduce**: No CLI exists to verify `PRAGMA integrity_check`, foreign key consistency (`PRAGMA foreign_key_check`), split sum invariants (`sum(splits) = abs(signed_amount_cents)`), transfer pair balance (`sum = 0` per `transfer_group_id`), FTS5 row parity, and orphaned receipt files on disk.
- **Proposed fix**: Add plain-Node `scripts/check-integrity.mjs` (copied into Docker runner image and registered as `npm run db:check`), returning exit code `0` when healthy and non-zero with exact details on any anomaly.

### M3. No local rotating structured logger (with secret redaction)
- **Files**: `src/lib/server/logger.ts` (missing)
- **How to reproduce**: Background errors (maintenance pass, SMTP failures, backup failures) are either silently caught or lack structured local logs.
- **Proposed fix**: Add a tiny zero-dependency local rotating logger writing JSON lines to `<dbDir>/logs/peel.log` (rotating at e.g. 5 MB, keeping last 3 files) with automatic redaction of passwords, tokens, `SECRETS_KEY`, and financial amounts.

### M4. Unused production dependency (`@internationalized/date`) & dev-only `npm audit` warning
- **File**: `package.json` (line 32)
- **How to reproduce**: `@internationalized/date` is in `dependencies` but has 0 imports in `src/`. `npm audit` shows 4 moderate vulnerabilities in dev-only `drizzle-kit → @esbuild-kit/* → esbuild <=0.24.2` (`npm audit --omit=dev` has **0 vulnerabilities**).
- **Proposed fix**: Remove `@internationalized/date` from `package.json`. Document that the `drizzle-kit` dev dependency is pruned before the production Docker image is built.

### M5. Oversized files & `any` types in type declarations
- **Files**:
  - `src/routes/settings/+page.svelte` (1,512 lines)
  - `src/routes/subs/+page.svelte` (1,280 lines)
  - `src/lib/server/backup/index.ts` (1,194 lines)
  - `src/lib/components/features/AddExpenseModal.svelte` (1,067 lines)
  - `src/lib/components/features/ConnectionsSettingsCard.svelte` (1,029 lines)
  - `src/lib/types/d3-scale.d.ts` (5 explicit `any` return types)
- **Proposed fix**: Replace `any` in `d3-scale.d.ts` with proper `ScaleBand` fluent return types (`this`), and split the largest Svelte/TS files cleanly into focused subcomponents/modules in small safe commits.

### M6. Scheduled jobs recovery & daily digest flush
- **File**: `src/lib/server/notifications/index.ts` (`startMaintenanceScheduler`)
- **How to reproduce**: Scheduler waits 30 minutes after container startup before running its first maintenance pass; if the container restarts at 08:00, due bills/backups wait up to 30 minutes, and `queued_digest` email rows are recorded but not yet flushed into a daily summary email.
- **Proposed fix**: Run an initial non-blocking maintenance pass ~10 seconds after startup (dedupe guarantees zero duplicates after restarts!) and add a daily digest flush when `dailyDigestEnabled` is on and local hour >= `dailyDigestHour`.

### M7. No automated performance budget assertions
- **File**: `scripts/seed-500k.ts`
- **How to reproduce**: `npm run seed:500k` prints latencies but exits 0 even if a regression makes `GET /` take 2 seconds.
- **Proposed fix**: Add explicit budget thresholds (e.g. `GET / < 250ms`, `GET /money < 250ms`, `GET /api/transactions < 50ms`, `listTransactionsPage < 10ms`) that fail the benchmark with a non-zero exit code if exceeded, and measure client JS bundle size + RSS memory.

---

## Low Findings

### L1. Only remaining `{@html}` directive in codebase
- **File**: `src/lib/components/features/SecuritySettingsCard.svelte` (line 337: `{@html setupQrSvg}`)
- **How to reproduce**: Inspect `SecuritySettingsCard.svelte:337`. While `setupQrSvg` is generated locally by `qrcode.toString`, removing `{@html}` eliminates the last raw HTML injection point in the entire app.
- **Proposed fix**: Render the SVG via `<img src="data:image/svg+xml;charset=utf-8,{encodeURIComponent(setupQrSvg)}" alt="Two-factor QR code" />`.

### L2. No visible app version number or `CHANGELOG.md`
- **Files**: `package.json` (`0.1.0`), `src/routes/settings/+page.svelte`, `CHANGELOG.md` (missing)
- **Proposed fix**: Display the app version (`v0.1.0` / `v1.0.0`) cleanly in Settings footer and add `CHANGELOG.md` summarizing releases through Batch 8.

### L3. Confirm behavior-changing items before fixing
Before applying Step 2 fixes, please confirm if you want any changes on these two behavior-touching items:
1. **Editing a split transaction (C1)**: When editing an existing split expense in the UI, should Peel **load and let you edit the split parts directly** (recommended), or clear splits if you switch back to single-category? *(We can support editing split parts directly AND clearing splits only if you toggle "Use single category".)*
2. **CSP header (C2)**: Strict `Content-Security-Policy` with `frame-ancestors 'none'` prevents embedding Peel inside an `<iframe>` (e.g. Homarr/Homepage dashboard iframes). Is `frame-ancestors 'none'` desired (recommended for finance security)?
