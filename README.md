<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="static/logo-on-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="static/logo-on-light.svg" />
    <img alt="Peel" src="static/logo-on-light.svg" height="44" />
  </picture>
</p>

<p align="center">
  <strong>Calm, private, self-hosted personal finance.</strong><br />
  Know what is safe to spend before payday, what bills are coming up, and whether you can afford a purchase — without ads, cloud sync, or third-party requests.
</p>

<p align="center">
  <a href="CHANGELOG.md"><img alt="Version 0.8.0" src="https://img.shields.io/badge/version-0.8.0-bef25a?style=flat-square&labelColor=1a1c18" /></a>
  <a href="LICENSE"><img alt="License AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-6cc4ff?style=flat-square&labelColor=1a1c18" /></a>
  <img alt="Docker linux/amd64" src="https://img.shields.io/badge/docker-linux%2Famd64-f4f6ef?style=flat-square&labelColor=1a1c18" />
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-SQLite-f4f6ef?style=flat-square&labelColor=1a1c18" />
</p>

---

## Screenshots

All screenshots below use synthetic demo data.

| Home (Dark) | Home (Light) |
| :---: | :---: |
| ![Peel Home screen in dark mode showing Safe to spend, striped forecast chart, upcoming bills, and goals](docs/screenshots/home-dark.png) | ![Peel Home screen in light mode showing Safe to spend, striped forecast chart, upcoming bills, and goals](docs/screenshots/home-light.png) |

| Money & Split Entries | Subscriptions & Bills |
| :---: | :---: |
| ![Peel Money ledger with search, filters, favorites bar, and split purchase](docs/screenshots/money-dark.png) | ![Peel Subscriptions and bills screen with upcoming schedule](docs/screenshots/subs-dark.png) |

| Goals | Stats & Category Limits | Phone View |
| :---: | :---: | :---: |
| ![Peel Goals screen showing savings progress bars](docs/screenshots/goals-dark.png) | ![Peel Stats screen showing monthly spending chart](docs/screenshots/stats-dark.png) | ![Peel mobile Home view in light mode with bottom navigation bar](docs/screenshots/phone-home-light.png) |

<details>
<summary>More light &amp; dark screenshots</summary>

| Money (Light) | Subs (Light) | Goals (Light) | Stats (Light) | Phone (Dark) |
| :---: | :---: | :---: | :---: | :---: |
| ![Money light](docs/screenshots/money-light.png) | ![Subs light](docs/screenshots/subs-light.png) | ![Goals light](docs/screenshots/goals-light.png) | ![Stats light](docs/screenshots/stats-light.png) | ![Phone dark](docs/screenshots/phone-home-dark.png) |

</details>

---

## What Peel Is

Peel is a single-user, self-hosted personal finance app built around one question: **what happens next, and can I afford it?** It runs in a single Docker container backed by SQLite, stores everything in one `/data` volume, and makes zero external network requests unless you turn on an optional connection.

### Features

- **Money**
  - Spendable and non-spendable accounts (checking, cash, savings) with exact integer-cent math — never floating point.
  - Fast ledger with full-text search (SQLite FTS5), cursor pagination, CSV import/export, and Trash with Undo.
  - Split purchases across categories (parts always sum to the exact total; account charged once; stats and limits use the parts).
  - Receipt photos stored locally under `/data/receipts` (owner-only, auto-rotated, GPS/EXIF stripped, included in `.zip` backups).
  - Balance check (log a missing entry or record an undoable adjustment kept out of spending stats), auto-categories, one-tap favorites, and a `Ctrl+K` / `Cmd+K` command bar.
  - Owed and owing tracker with partial payments and due dates.
- **Planning**
  - **Safe to spend** until next payday with an itemized breakdown, plus a 1–12 month balance forecast.
  - **"Can I afford it?"** check (`Yes`, `Tight`, or `Not yet` with the reason; changes no data) and dismissable low-point warnings.
  - Recurring income, bills, and subscriptions with per-rule "track from" dates, price-change tracking, virtual yearly/quarterly bill cushions, and subscription spotting.
  - Savings goals (virtual envelopes or linked savings accounts), monthly category limits (quiet until 80%), and a **What if** scenario planner.
  - Optional (off by default): 3-step Weekly check-in, local on-device Monthly recap PNG export, and guilt-free No-spend streaks.
- **Security**
  - Password auth with `scrypt` hashing, HTTP-only sessions, rate limiting, strict nonce-based CSP, and per-route request body limits.
  - Optional TOTP two-factor authentication (secrets encrypted at rest with `SECRETS_KEY`, local QR code, 8 one-time recovery codes) and WebAuthn passkeys.
  - Server-side CLI tools for 2FA recovery (`scripts/reset-2fa.mjs`) and database integrity (`scripts/check-integrity.mjs`).
- **Connections (all off by default)**
  - Notification Center (`/connections`) with in-app inbox, quiet hours, daily digest, retries, and delivery log.
  - Web Push (PWA), SMTP email, HMAC-signed webhooks (`ntfy`, Discord, generic JSON with SSRF protection), scoped REST API v1 tokens, stateless Streamable HTTP MCP server, private `.ics` calendar feed, and scheduled encrypted backups.
- **Design**
  - Dark and light themes, one-tap amount blur, keyboard-friendly controls, smooth animations with a **Reduce motion** switch in Settings, and offline PWA entry queuing.

---

## Quick Start (Docker, `linux/amd64`)

Requires Docker Engine and the Docker Compose plugin.

```bash
# 1. Clone the repository
git clone https://github.com/aljaz-h/peel.git
cd peel

# 2. Create your .env file
cp .env.example .env
chmod 600 .env

# 3. Generate SECRETS_KEY (64 hex chars) and BACKUP_PASSPHRASE
openssl rand -hex 32
openssl rand -base64 32
```

Open `.env` and paste the two generated values into `SECRETS_KEY` and `BACKUP_PASSPHRASE`. Then build and start Peel:

```bash
# 4. Build and start
docker compose up -d --build

# 5. Check health
curl -fsS http://127.0.0.1:3000/api/health
```

Open `http://localhost:3000` in your browser and create your account (username, password, currency, timezone).

### Environment Variables

| Variable | Required | Default | Purpose |
| --- | :---: | --- | --- |
| `ORIGIN` | Yes (behind proxy) | `http://localhost:3000` | Exact public URL of your Peel instance (no trailing slash). Required for CSRF checks, passkeys, and PWA/push. |
| `SECRETS_KEY` | Yes (for 2FA/connections) | *(empty)* | 64-character hex key (`openssl rand -hex 32`) used to encrypt TOTP secrets, SMTP password, VAPID keys, and webhook secrets at rest. |
| `BACKUP_PASSPHRASE` | Recommended | *(empty)* | Passphrase for automatic encrypted `.peelenc` backups. Store a copy offline in a password manager. |
| `SECURE_COOKIES` | Yes (with HTTPS) | `false` | Set to `true` when served over HTTPS (Tailscale Serve, Caddy, Nginx). Keep `false` only on plain `http://localhost`. |
| `TRUSTED_PROXY` | Recommended | `off` | Number of trusted reverse-proxy hops for rate limiting (`off`/`0` for direct access, `1` for Tailscale Serve or a single proxy, `2` for two proxies). |
| `PORT` | No | `3000` | Host port mapped to container port `3000`. |
| `PROTOCOL_HEADER` | No | `x-forwarded-proto` | Header set by your reverse proxy indicating `https`. |
| `HOST_HEADER` | No | `x-forwarded-host` | Header set by your reverse proxy indicating the public host. |

### What to Back Up
Everything persistent lives inside the single Docker volume `peel_data` mounted at `/data`:
- `/data/peel.db` (SQLite database)
- `/data/receipts/` (uploaded receipt photos)
- `/data/backups/` (encrypted `.peelenc` backups and pre-migration SQLite copies)

Keep an off-server copy of your `.peelenc` backups **and** your offline `BACKUP_PASSPHRASE` and `SECRETS_KEY`.

---

## Installing on Your Phone (PWA)

Peel works as an installable Progressive Web App with offline read caching and queued expense entry. **HTTPS is required** for PWA installation and Web Push.

- **iPhone (Safari):**
  1. Open your HTTPS Peel URL in **Safari**.
  2. Tap the **Share** button → **Add to Home Screen** → **Add**.
  3. Open Peel from the new Home Screen icon (required by iOS before enabling Web Push in **Connections**).
- **Android (Chrome / Brave / Firefox):**
  1. Open your HTTPS Peel URL.
  2. Tap the browser menu → **Install app** (or **Add to Home screen**).

---

## Running on a Server

- **Never run `docker compose down -v`** on a server with real data — `-v` permanently deletes the `peel_data` volume.
- **Recommended (private HTTPS with zero open ports):** bind Docker to `127.0.0.1:3000` and use **Tailscale Serve**:
  ```bash
  sudo tailscale serve --bg http://127.0.0.1:3000
  ```
  Set in `.env`:
  ```env
  ORIGIN=https://<machine>.<tailnet>.ts.net
  SECURE_COOKIES=true
  TRUSTED_PROXY=1
  ```
- **Reverse proxy (Caddy / Nginx / Traefik):** terminate HTTPS in your proxy, forward to `127.0.0.1:3000`, and set `ORIGIN=https://peel.example.com`, `SECURE_COOKIES=true`, and `TRUSTED_PROXY=1` (or `2` if behind two proxies).

See [docs/vps.md](docs/vps.md) for the full VPS setup guide and [docs/deployment.md](docs/deployment.md) for reverse-proxy notes.

---

## Backups and Restore

- **Manual backup:** **Settings → Your data → Download backup**. Downloads a `.json` file (or `.zip` when receipt photos exist), or an encrypted `.peelenc` file when you enter a passphrase.
- **Automatic encrypted backups:** set `BACKUP_PASSPHRASE` in `.env` and enable **Automatic encrypted backups** in **Settings → Your data**. Saved to `/data/backups/peel-auto-YYYY-MM-DD.peelenc` with configurable retention and optional failure alerts.
- **Testing a restore:** spin up a disposable local container, open **Settings → Your data → Import or restore**, select your `.peelenc` / `.zip` / `.json` file, and verify balances and receipts.
- **If you lose `BACKUP_PASSPHRASE`:** `.peelenc` files use `scrypt` + AES-256-GCM and **cannot be recovered** without the passphrase.
- **If you lose or rotate `SECRETS_KEY`:** your financial data and balances stay intact, but encrypted secrets (2FA TOTP, SMTP password, webhook secrets, VAPID keys) can no longer be decrypted. Re-save those settings, or run `docker exec peel node scripts/reset-2fa.mjs <username>` if locked out of 2FA.
- **Note on pre-migration snapshots:** before applying a new schema migration, Peel saves an **unencrypted** SQLite copy to `/data/backups/pre-migration-*.db` (keeping the last 5). Restrict host permissions on Docker volumes accordingly.

---

## Updating and Rolling Back

```bash
# Before updating: record current commit and take a backup
git rev-parse HEAD > /tmp/peel-prev-commit.txt
# (Also click "Run encrypted backup now" in Settings -> Your data)

# Update in place (never use down -v)
git pull --ff-only
docker compose up -d --build

# Verify health and database integrity
curl -fsS http://127.0.0.1:3000/api/health
docker exec peel node scripts/check-integrity.mjs
```

If an update fails, stop the container (`docker compose stop peel`), restore the pre-migration `.db` snapshot (removing stale `-wal`/`-shm` files), check out the previous commit, and rebuild. Full copy-paste rollback steps are in [docs/vps.md](docs/vps.md#4-rollback-including-the-database). Release notes are in [CHANGELOG.md](CHANGELOG.md).

---

## Optional Features

All optional features start **switched off**:

- **Two-factor (TOTP) & Passkeys:** enable in **Settings → Two-factor & passkeys** (requires `SECRETS_KEY`; passkeys require HTTPS + stable `ORIGIN`).
- **Weekly check-in & No-spend streaks:** enable in **Settings → Extras**.
- **Web Push, SMTP email, Webhooks, API tokens, `.ics` calendar feed:** configure in **Connections** (`/connections`, linked from **Settings**). Full guide in [docs/connections.md](docs/connections.md).
- **MCP Server (`/api/mcp`):** off by default; enable in **Connections** and create a scoped token. Supports Claude Desktop and Claude Code.
  > **Privacy warning:** connecting Peel's MCP server to an AI assistant sends your balances, transactions, bills, and goals to that AI provider. Keep it off unless you are comfortable sharing that data with the tool you connect.

---

## Privacy and Security

- **No telemetry or tracking:** zero analytics, zero crash reporting, zero bundled third-party scripts or remote fonts.
- **No outbound requests by default:** Peel only contacts external hosts you explicitly configure (SMTP, Push service, or webhooks).
- **All data stays in `/data`:** one SQLite database (`peel.db`), receipts (`/data/receipts`), backups (`/data/backups`), and redacted local rotating logs (`/data/logs/peel.log`).
- **Vulnerability reporting:** see [SECURITY.md](SECURITY.md).

---

## Development

**Requirements:** Node.js 24+ and npm (plus C++ build tools if `better-sqlite3` compiles from source).

```bash
npm install
cp .env.example .env
npm run dev          # http://localhost:5173
```

### Commands

```bash
npm run check          # svelte-kit sync + strict TypeScript check
npm run test:unit      # Vitest unit & SQLite integration tests
npm run test:e2e       # Playwright end-to-end tests against production build
npm test               # Runs check + test:unit + test:e2e
npm run db:check       # SQLite, FK, split-sum, transfer, FTS5, and receipt check
npm run db:repair-splits        # Dry-run split repair (--apply to back up & fix)
npm run build && npm run seed:500k   # 500,000-row benchmark with latency budgets
```

<details>
<summary>Project structure &amp; tech stack</summary>

- **Stack:** SvelteKit + Svelte 5 (runes), strict TypeScript, Vite 8, `@sveltejs/adapter-node`, SQLite (WAL) via `better-sqlite3` + Drizzle ORM, `bits-ui`, `layerchart`, `@number-flow/svelte`, `svelte-sonner`, `svelte-dnd-action`, `@simplewebauthn/*`, `@modelcontextprotocol/sdk`, `sharp`, Vitest, Playwright.
- **Structure:**
  - `src/lib/domain/` — pure integer-cent money, date, recurrence, forecast, safe-to-spend, and planning logic
  - `src/lib/server/` — SQLite schema/migrations, queries, auth/2FA/passkeys, backups, notifications, webhooks, MCP, HTTP limits
  - `src/lib/components/` — UI primitives (`ui/`) and feature modals/charts (`features/`)
  - `src/routes/` — SvelteKit pages and API endpoints
  - `scripts/` — CLI tools (`check-integrity.mjs`, `repair-splits.mjs`, `reset-2fa.mjs`, `seed-500k.ts`)
  - `docs/` — deployment, VPS, connections, security review, and motion docs ([docs/README.md](docs/README.md))

</details>

---

## Troubleshooting

| Problem | Likely cause & fix |
| --- | --- |
| **Login redirects back to `/login` or cookies don't stick** | `SECURE_COOKIES=true` was set on plain HTTP (`http://localhost`). Set `SECURE_COOKIES=false` for local HTTP, or serve over HTTPS. |
| **403 Cross-site POST form submissions are forbidden** | `ORIGIN` in `.env` does not match the exact URL in your browser (check `https://`, hostname, port, and remove any trailing slash). Restart with `docker compose up -d`. |
| **Passkeys or Web Push fail to register** | Both require HTTPS on a stable `ORIGIN` (e.g. Tailscale Serve). On iPhone, you must first **Add to Home Screen** and open Peel from the icon. |
| **413 Payload Too Large on receipt upload or backup restore** | Your reverse proxy (Nginx `client_max_body_size`, etc.) is capping uploads below Peel's limit (12 MB receipts, 110 MB backups). Raise the proxy limit. |
| **Locked out of 2FA** | Run `docker exec peel node scripts/reset-2fa.mjs <username>` (add `--clear-passkeys` if needed), then log in with your password. |
| **Saved SMTP / webhook / 2FA secret cannot be decrypted** | `SECRETS_KEY` changed or is missing in `.env`. Restore the original 64-hex-char `SECRETS_KEY` and restart, or re-save the credential. |
| **`db:check` reports mismatched split sums (from pre-v0.8.0 edits)** | Run `docker exec peel node scripts/repair-splits.mjs` (dry run), then `--apply` to back up and rebalance split parts without changing account balances. |

---

## Roadmap, Contributing, License & Credits

- **Roadmap:** Multi-currency support (manual exchange rates, original amount + rate stored per entry — design draft in [docs/batch6-currencies-design.md](docs/batch6-currencies-design.md)).
- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md).
- **License:** [GNU AGPL-3.0](LICENSE).
- **Credits:** Self-hosted fonts [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) and [Figtree](https://github.com/erikdkennedy/figtree) via `@fontsource`; icons by [Phosphor Icons](https://phosphoricons.com/); built with SvelteKit, Drizzle ORM, better-sqlite3, Bits UI, LayerChart, NumberFlow, and SimpleWebAuthn.
