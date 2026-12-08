# Peel — Self-Hosted Personal Finance

Peel is a private, self-hosted personal finance web app designed around one calm question: **"what happens next, and can I afford it?"**

- **Zero third-party requests**: Self-hosted fonts (Bricolage Grotesque & Figtree), bundled icons/charts, no telemetry, no analytics, no ads.
- **Exact money & date math**: Integer cents everywhere (never floating point), `YYYY-MM-DD` calendar dates in your timezone, 31st-of-month clamping and leap-year handling.
- **Safe to spend & forecast**: `Safe to spend = spendable balances − reserved spendable goal savings − unpaid bills due before next payday (plus overdue) − virtual bill cushions − money you owe due before payday − remaining planned goal contributions`. Tap Safe to spend for the full itemized breakdown, and inspect a 1–12 month striped forecast timeline.
- **Effortless daily flow**: Balance check (missing entry or undoable +/- adjustments kept out of stats), auto-categories, one-tap favorites, and a `Ctrl+K` / `Cmd+K` command bar with preview + Undo.
- **Smarter planning**: "Can I afford it?" (`Yes` / `Tight` / `Not yet`), dismissable Low point warnings, yearly/quarterly virtual bill cushions, subscription spotting, and monthly category limits (quiet until 80%).
- **Security**: Optional TOTP two-factor authentication (secrets encrypted at rest with `SECRETS_KEY`, local SVG QR, 8 one-time recovery codes, rate-limited), passkeys (WebAuthn, requires HTTPS + stable `ORIGIN`), and a server-side CLI recovery command (`node scripts/reset-2fa.mjs <username>`).
- **Richer entries**: Split purchases across categories (parts sum to exact total; account charged once; stats & limits use the parts), owner-only receipt photos under `/data/receipts` (auto-rotated via EXIF and stripped of GPS/camera metadata; iOS Safari auto-converts HEIC to JPEG on upload), `.zip` backups when receipts exist (older `.json` and `.peelenc` still restore), and Owed & owing tracking with partial payments and due dates.
- **Check-ins & fun (opt-in, Home stays calm)**: Optional 3-step Weekly check-in, local on-device Monthly recap PNG export (amounts hidden by default), and optional guilt-free No-spend streaks (bills & transfers never break a streak).
- **Fast at scale**: SQLite WAL mode with Drizzle ORM, covering balance index, keyset cursor pagination, and owner-scoped FTS5 search — tested with 500,000 transactions under 300 ms.
- **PWA & offline-ready**: Installable on desktop and phones, offline read cache, and IndexedDB queued expense entry with client-generated UUIDs for idempotent sync.

---

## Quick Start with Docker (One Command)

```sh
cp .env.example .env
# Generate a 32-byte hex key for SECRETS_KEY:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# Paste into .env, set ORIGIN, then run:
docker compose up -d --build
```

Open `http://localhost:3000` (or your HTTPS domain) to complete first-run setup. All persistent data (`peel.db`, WAL files, `/data/receipts`, and backups) lives in the single mounted `/data` volume (`peel_data`). See [docs/vps.md](docs/vps.md) for VPS deployment, safe upgrades, rollback, and 2FA CLI recovery.

---

## HTTPS, Reverse Proxy & Security Settings

**HTTPS is required for PWA install and Web Push notifications.**

See [docs/deployment.md](docs/deployment.md) for full details. In production behind a reverse proxy (Tailscale Serve, Caddy, Nginx, Traefik), configure `.env`:

```env
ORIGIN=https://peel.example.com
SECURE_COOKIES=true
TRUST_PROXY=true
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
ADDRESS_HEADER=x-forwarded-for
XFF_DEPTH=1
SECRETS_KEY=<64-hex-char-key>
BACKUP_PASSPHRASE=<strong-passphrase-stored-offline>
```

### Simple Private HTTPS with Tailscale Serve

```sh
tailscale serve --bg http://127.0.0.1:3000
```

Set `ORIGIN=https://<machine>.<tailnet>.ts.net`, `SECURE_COOKIES=true`, and `TRUST_PROXY=true`, then restart with `docker compose up -d`.

### Backup Passphrase & Pre-Migration Copies Warning

- Automatic encrypted backups (`/data/backups/peel-auto-YYYY-MM-DD.peelenc`) use `scrypt` + `AES-256-GCM` with `BACKUP_PASSPHRASE`. **Peel cannot recover your passphrase — losing `BACKUP_PASSPHRASE` means permanently losing the ability to decrypt those backups.** Store it safely offline in a password manager.
- **Pre-migration safety copies (`/data/backups/pre-migration-*.db`) are NOT encrypted.** Before running a new schema migration, Peel creates a consistent copy of `peel.db` using SQLite's Online Backup API and keeps only the last 5 copies. Protect your `/data` volume permissions accordingly.

---

## Local Development & Testing

```sh
npm install
cp .env.example .env
npm run dev          # http://localhost:5173 (keep SECURE_COOKIES=false locally)
```

### Verification Commands

```sh
npm run check        # svelte-kit sync + svelte-check (strict TypeScript)
npm run test:unit    # Vitest unit tests (money, dates, recurrence, safe-to-spend, goals, what-if, CSV, crypto)
npm run test:e2e     # Playwright end-to-end tests against compiled node build
npm test             # Runs check + test:unit + test:e2e
npm run build && npm run seed:500k   # Seeds 500,000 rows & reports SQL + HTTP latency
```
