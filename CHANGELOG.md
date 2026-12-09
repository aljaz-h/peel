# Changelog

All notable changes to Peel are documented here.

## v0.9.0 — Batch 9: Customization (`batch-9`)
- **Themes**: Added `appearance = theme x mode` (`Peel` dark/light, `Mono` pure black & white with non-color signifiers, `AMOLED` true `#000` dark with thin card borders), curated accent colour picker (skipped in Mono), zero-flash SSR cookie rendering, WCAG AA contrast verification across all combinations, and live theme previews in Settings.
- **Layout width**: Added `Narrow` (default), `Comfortable`, `Wide`, and `Full` desktop layout modes with optional per-device override, smooth width transition, and wide layouts for Home, Money (Details toggle + selected-entry side panel), Subs (Details toggle), Stats, and Goals.
- **Customizable Home**: Added `Customize` edit mode with drag/keyboard reorder (`svelte-dnd-action`), show/hide (with Safe to spend always on), `S`/`M`/`L` sizing, separate desktop and phone layouts, confirmable reset to default, and a 15-widget modular architecture. Included all new appearance and Home layout settings in backup and restore.

## v0.8.0 — Batch 8: Hardening
- **Security**: Added strict `Content-Security-Policy` (`frame-ancestors 'none'`), eliminated the sole `{@html}` directive (QR renders as `data:image/svg+xml` `<img>`), added sliding-window IP rate limiting on `/api/v1/*`, `/api/mcp`, `/api/calendar/*`, and `/api/auth/passkey/login-verify`, added pre-read size limits on upload/import endpoints, and graceful error handling for wrong/rotated `SECRETS_KEY`.
- **Money & Data Integrity**: Fixed split-transaction editing so `sum(splits) === abs(signed_amount_cents)` is always preserved (and stale splits are cleared when switching back to single category); permanent delete & empty trash now unlink receipt files on disk; added `scripts/check-integrity.mjs` (`npm run db:check`).
- **Crashes & Operations**: Added friendly `src/routes/+error.svelte`, idempotent `SIGTERM`/`SIGINT` graceful SQLite WAL checkpoint & close, local rotating redacted logger (`/data/logs/peel.log`), startup catch-up maintenance tick, `BODY_SIZE_LIMIT=125829120` in Docker, pinned `linux/amd64` `node:24-slim` digest, removed unused `@internationalized/date`, removed all explicit `any` types, and enforced 500k latency budgets in `scripts/seed-500k.ts`.

## v0.7.0 — Batch 7: Connections (`batch-7`)
- Added Notification Center (`/connections`) with in-app inbox, 10-event × 4-channel matrix, quiet hours, daily digest, restart-safe dedupe, retries, and delivery log.
- Extended PWA Web Push (per-device naming, test, remove, 410 cleanup, lock-screen privacy hiding amounts/names by default, app badge, manifest shortcuts, iPhone setup guide).
- Added SMTP `"Send test email"` with readable errors, HMAC-signed webhooks (`generic`, `ntfy`, `discord`) with strict SSRF & redirect protection, scoped REST API v1 tokens, stateless Streamable HTTP MCP server (`@modelcontextprotocol/sdk`), private revocable `.ics` calendar feed, and scheduled backup failure alerts.

## v0.5.0 — Batch 5: Check-ins & fun (`batch-5`)
- Added opt-in 3-step Weekly check-in, local on-device Monthly recap PNG export (amounts hidden by default), and opt-in guilt-free No-spend streaks.

## v0.4.0 — Batch 4: Richer entries (`batch-4`)
- Added split purchases, owner-only EXIF-stripped/auto-rotated receipt photos under `/data/receipts`, `.zip` backups (with zip-slip & size guards and legacy `.json`/`.peelenc` compatibility), and Owed & owing with partial payments and Safe-to-spend integration.

## v0.3.0 — Batch 3: Security (`batch-3`)
- Added optional TOTP 2FA (encrypted with `SECRETS_KEY`, local SVG QR, 8 one-time recovery codes, rate-limited), WebAuthn passkeys, password-gated management, and `scripts/reset-2fa.mjs` CLI recovery.

## v0.2.0 — Batch 2: Smarter planning (`batch-2`)
- Added "Can I afford it?", dismissable Low point warning, yearly/quarterly bill cushions, subscription spotting, category limits (quiet until 80%), and `docs/vps.md`.

## v0.1.0 — Core & Batch 1 (`batch-1`)
- Safe to spend, 1–12 month forecast, accounts, categories, recurring bills with `track_from_date`, goals, what-if, stats, CSV import/export, offline PWA queue, encrypted backups, Balance check, auto-categories, favorites, and `Ctrl+K` / `Cmd+K` Command bar.
