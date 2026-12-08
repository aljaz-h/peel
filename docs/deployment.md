# Self-Hosting, HTTPS, Reverse Proxy & Security Setup

## Quick Start (Local Development)

1. Copy `.env.example` to `.env`:
   ```sh
   cp .env.example .env
   ```
2. Generate a 32-byte hex `SECRETS_KEY`:
   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Paste the output into `SECRETS_KEY=` in `.env`.
3. For local HTTP development (`http://localhost:5173` or `http://localhost:3000`):
   - Set `ORIGIN=http://localhost:5173` (or `http://localhost:3000` for Docker / `node build`)
   - Keep `SECURE_COOKIES=false` and `TRUST_PROXY=false`
4. Run locally:
   ```sh
   npm install
   npm run dev
   ```
   Or run via Docker with one command:
   ```sh
   docker compose up -d --build
   ```
   All persistent data (SQLite database, WAL files, and backups) lives in the single `/data` volume (`peel_data`).

---

## HTTPS & Reverse Proxy (Required for Production, PWA Install & Web Push)

PWA installation and Web Push notifications require a secure context (`https://`).
In production, always run Peel behind HTTPS and set:

```env
ORIGIN=https://peel.example.com
SECURE_COOKIES=true
TRUST_PROXY=true
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
ADDRESS_HEADER=x-forwarded-for
XFF_DEPTH=1
```

Why each setting matters:
- **`ORIGIN`**: SvelteKit checks incoming mutating requests (`POST`, `PUT`, `DELETE`) against `ORIGIN` for CSRF protection. If `ORIGIN` does not match the browser URL, form submissions are rejected with `403`.
- **`SECURE_COOKIES=true`**: Marks the session cookie `Secure`, so browsers only ever transmit it over HTTPS. (Peel also detects HTTPS automatically via the request protocol when `TRUST_PROXY=true` and `PROTOCOL_HEADER=x-forwarded-proto`.)
- **`TRUST_PROXY=true` + `ADDRESS_HEADER=x-forwarded-for` + `XFF_DEPTH=1`**: Allows `@sveltejs/adapter-node` and Peel's login rate limiter to see the real client IP instead of the proxy's loopback IP (`127.0.0.1`). Set `XFF_DEPTH` to the exact number of trusted reverse proxies in front of Peel (usually `1`). Never enable `TRUST_PROXY=true` if Peel is exposed directly to the internet without a proxy.

### Option A: Tailscale Serve (Simplest private HTTPS)
With Tailscale installed on your home server and HTTPS enabled in your Tailscale admin console:
```sh
tailscale serve --bg http://127.0.0.1:3000
```
Then set `ORIGIN=https://<your-machine>.<your-tailnet>.ts.net`, `SECURE_COOKIES=true`, `TRUST_PROXY=true` in `.env` and restart with `docker compose up -d`.

### Option B: Caddy Reverse Proxy
```caddyfile
peel.example.com {
    reverse_proxy 127.0.0.1:3000
}
```
Caddy provisions automatic Let's Encrypt TLS certificates and forwards `X-Forwarded-For`, `X-Forwarded-Proto`, and `X-Forwarded-Host` out of the box.

---

## Secrets, Backups & Pre-Migration Copies Warning

- **`SECRETS_KEY`** encrypts stored integration secrets (such as SMTP passwords) at rest using AES-256-GCM. Back it up securely alongside your `.env`.
- **`BACKUP_PASSPHRASE`** (used for automatic encrypted backups) is never recoverable by Peel. **Losing your backup passphrase permanently means losing the ability to decrypt those encrypted backups.** Store it safely offline (for example, in a password manager).
- **Pre-migration SQLite copies are NOT encrypted:** Before applying any pending database migration on startup, Peel creates a consistent point-in-time copy of `peel.db` inside `/data/backups/pre-migration-<timestamp>-<migration>.db` using SQLite's Online Backup API and automatically retains only the 5 most recent copies. Because these are raw, **unencrypted** SQLite database files (matching `peel.db`), ensure your `/data` volume has strict host filesystem permissions and full-disk encryption if needed.
