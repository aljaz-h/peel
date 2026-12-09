# Running Peel on Your Own VPS (`v0.8.0`)

This guide covers deploying, updating, verifying, and rolling back **Peel v0.8.0** on a private Linux VPS (Ubuntu / Debian, `linux/amd64`) with Docker, Tailscale HTTPS (`tailscale serve`), safe zero-data-loss updates, database integrity checks, and off-VPS encrypted backups.

> **Golden rule:** Never run `docker compose down -v` on your live VPS. The `-v` flag permanently deletes the `peel_data` volume containing your database, receipts, and backups.

---

## 1. First Install (`v0.8.0`)

### Prerequisites
- A Linux `amd64` VPS (1 vCPU, 1 GB RAM is plenty) with SSH access.
- Docker Engine and the Docker Compose plugin (`docker --version` and `docker compose version`).
- Tailscale installed and signed in on your VPS (`tailscale status`).

### Clone & configure `.env`
```bash
sudo mkdir -p /opt/peel && sudo chown "$USER":"$USER" /opt/peel
git clone https://github.com/aljaz-h/peel.git /opt/peel
cd /opt/peel
cp .env.example .env
chmod 600 .env
```

Generate strong secrets (store a copy of both offline in your password manager — **losing `BACKUP_PASSPHRASE` means losing the ability to decrypt your `.peelenc` backups**):

```bash
# 32-byte hex key for encrypting stored secrets (2FA TOTP, SMTP, webhooks, VAPID)
openssl rand -hex 32

# Strong random passphrase for automatic encrypted backups
openssl rand -base64 32
```

Edit `/opt/peel/.env` (example for **Tailscale Serve**):

```env
PORT=3000
ORIGIN=https://<machine>.<tailnet>.ts.net
SECURE_COOKIES=true
TRUSTED_PROXY=1
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
SECRETS_KEY=<64-hex-char-key>
BACKUP_PASSPHRASE=<strong-passphrase-stored-offline>
```

### Choosing `TRUSTED_PROXY` (Rate Limiting & Client IP)
Peel uses `TRUSTED_PROXY` to decide whether to trust `X-Forwarded-For` when rate limiting logins, passkeys, REST API tokens, MCP, and calendar feeds:

| Setup | `TRUSTED_PROXY` | Why |
| --- | --- | --- |
| **Direct access** (no reverse proxy) | `off` (or `0`) | Default. Ignores `X-Forwarded-For` completely so spoofed headers cannot bypass rate limits. |
| **Tailscale Serve** (`tailscale serve`) | `1` | Tailscale's local reverse proxy terminates TLS on the VPS and appends the real peer IP as the last hop in `X-Forwarded-For`. |
| **Single reverse proxy** (Caddy, Nginx, Traefik) | `1` | Trusts only the rightmost hop added by your proxy; client-prepended IPs are ignored. |
| **Two proxies** (e.g. Cloudflare → Caddy → Peel) | `2` | Trusts the rightmost 2 hops. |

> **Important:** Do **not** set `ADDRESS_HEADER=x-forwarded-for` in `.env` or `docker-compose.yml` when `TRUSTED_PROXY=off` — Peel resolves `X-Forwarded-For` itself using `TRUSTED_PROXY` so spoofed headers are always ignored when proxying is off.

### Bind Docker to localhost only (recommended with Tailscale)
Create `/opt/peel/docker-compose.override.yml` so port `3000` is never exposed to the public internet:

```yaml
services:
  peel:
    ports:
      - "127.0.0.1:3000:3000"
```

### Build and start Peel
```bash
cd /opt/peel
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
```

Expected response: `{"status":"ok","app":"Peel"}`.

---

## 2. Simplest HTTPS Setup for Web Push & Passkeys (`tailscale serve`)

Web Push notifications, PWA installation, and WebAuthn passkeys all require **HTTPS** on a stable **origin**. On a private VPS behind Tailscale, `tailscale serve` gives you automatic Let's Encrypt HTTPS certificates with zero ports open to the public internet:

1. In the **Tailscale Admin Console → DNS**:
   - Enable **MagicDNS**.
   - Enable **HTTPS Certificates**.
2. Note your VPS's exact Tailscale FQDN (run `tailscale status --json | grep DNSName`, e.g. `peel-vps.tail1234.ts.net`).
3. In `/opt/peel/.env`, set:
   ```env
   ORIGIN=https://peel-vps.tail1234.ts.net
   SECURE_COOKIES=true
   TRUSTED_PROXY=1
   ```
   - `ORIGIN` must be the exact `https://<machine>.<tailnet>.ts.net` URL with **no trailing slash** and **no port number**.
   - If you changed `.env`, recreate the container so it picks up the new `ORIGIN`:
     ```bash
     cd /opt/peel && docker compose up -d
     ```
4. Expose localhost port `3000` over Tailscale HTTPS:
   ```bash
   sudo tailscale serve --bg http://127.0.0.1:3000
   tailscale serve status
   ```
5. Open `https://peel-vps.tail1234.ts.net` on your laptop or phone:
   - Complete first-run setup (or restore your backup).
   - In **Settings → Your data**, enable **Automatic encrypted backups** and click **Run encrypted backup now**.
   - On iPhone: open the URL in Safari → **Share → Add to Home Screen**, open Peel from the Home Screen icon, then enable Web Push in **Connections → Push notifications**.

---

## 3. Safe Updates to `v0.8.0` (Backup First, Never `down -v`)

Always take a backup and record your current commit **before** pulling new code:

```bash
cd /opt/peel

# 1. Record current commit in case you need to roll back
git rev-parse HEAD > /tmp/peel-prev-commit.txt
cat /tmp/peel-prev-commit.txt

# 2. Take a fresh encrypted backup from the Peel UI (Settings -> Your data -> Run encrypted backup now)
#    AND take a consistent SQLite snapshot inside the volume:
docker exec peel node -e "
  const Database = require('better-sqlite3');
  const db = new Database('/data/peel.db', { readonly: true });
  db.backup('/data/backups/manual-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db')
    .then(() => { db.close(); console.log('Manual SQLite backup complete'); });
"

# 3. Pull v0.8.0 and rebuild in place (NEVER use down -v)
git pull --ff-only
docker compose up -d --build

# 4. Verify health, DB integrity, and logs
sleep 3
curl -fsS http://127.0.0.1:3000/api/health
docker exec peel node scripts/check-integrity.mjs
docker compose logs --tail 50 peel
```

### If `check-integrity.mjs` reports mismatched split sums
If you edited a split transaction on an earlier version before `v0.8.0`, run the safe split repair tool (dry run first, then `--apply` which takes a SQLite backup before updating):

```bash
# Dry run (read-only — shows exact proposed changes)
docker exec peel node scripts/repair-splits.mjs

# Apply (creates /data/backups/pre-repair-splits-*.db first, never alters account balances)
docker exec peel node scripts/repair-splits.mjs --apply

# Re-verify integrity
docker exec peel node scripts/check-integrity.mjs
```

When a release includes a new Drizzle schema migration, Peel automatically creates a consistent pre-migration snapshot via SQLite's Online Backup API at `/data/backups/pre-migration-<timestamp>-<migration>.db` (keeping the last 5) before applying the migration.

> **Security note:** `pre-migration-*.db`, `pre-repair-splits-*.db`, and `manual-*.db` files are **unencrypted** SQLite databases (just like `/data/peel.db`). Only `.peelenc` files are encrypted. Keep host permissions on Docker volumes restricted to root/admin.

---

## 4. Rollback (Including the Database)

If an update fails or behaves unexpectedly, roll back both the **code** and the **database** cleanly:

```bash
cd /opt/peel

# 1. Stop the running container (keeps the peel_data volume intact!)
docker compose stop peel

# 2. Inspect available SQLite backup copies inside the volume
docker run --rm -v peel_peel_data:/data alpine ls -lh /data/backups/

# 3. Restore the chosen backup copy (replace <BACKUP_FILE> with the exact filename)
#    Removing stale -wal and -shm files is REQUIRED before replacing peel.db.
docker run --rm -v peel_peel_data:/data alpine sh -c '
  set -e
  cp /data/peel.db /data/backups/failed-upgrade-$(date -u +%Y%m%dT%H%M%SZ).db || true
  rm -f /data/peel.db-wal /data/peel.db-shm
  cp /data/backups/<BACKUP_FILE> /data/peel.db
  chown 1001:1001 /data/peel.db
'

# 4. Check out the previous known-good commit and rebuild
PREV=$(cat /tmp/peel-prev-commit.txt)
git checkout "$PREV"
docker compose up -d --build

# 5. Verify health and your balances in the UI
curl -fsS http://127.0.0.1:3000/api/health
```

**Alternative rollback via `.peelenc` encrypted backup:** Roll back the git commit, start Peel, open **Settings → Your data → Import or restore**, select your `.peelenc` file, and enter your `BACKUP_PASSPHRASE`.

> **Receipt photos & `.zip` backups:** Uploaded receipt photos are stored under `/data/receipts/<owner-id>/` inside the `peel_data` Docker volume (EXIF/GPS metadata stripped, orientation preserved). When any receipt exists, plain downloads switch automatically from `.json` to `.zip` (and `.peelenc` encrypts the entire `.zip` archive) so receipts travel with your backups. Older `.json` and `.peelenc` backups continue to restore cleanly.

---

## 5. Copying Backups Off the VPS

Keep at least one copy of your **encrypted** `.peelenc` backups off the VPS (e.g., on your laptop, NAS, or cloud object storage).

### Option A: Pull encrypted backups to your laptop/PC over Tailscale
```bash
# On the VPS, export encrypted backups to a staging folder readable by your SSH user
ssh you@<your-vps> '
  mkdir -p ~/peel-backups-export
  docker run --rm -v peel_peel_data:/data:ro -v "$HOME/peel-backups-export:/out" alpine \
    sh -c "cp -u /data/backups/*.peelenc /out/ 2>/dev/null || true"
'

# Pull to your local machine
rsync -avz --include="*.peelenc" --exclude="*" you@<your-vps>:~/peel-backups-export/ ~/Backups/peel/
```

### Option B: Automated nightly off-site sync with `rclone`
```bash
# Example daily cron at 03:30 UTC
30 3 * * * docker run --rm -v peel_peel_data:/data:ro -v /home/you/peel-enc-sync:/out alpine sh -c 'cp -u /data/backups/*.peelenc /out/ 2>/dev/null || true' && rclone copy /home/you/peel-enc-sync remote:peel-backups --include "*.peelenc"
```

---

## 6. Locked Out of Two-Factor (CLI Recovery)

If you lose both your authenticator device and all one-time recovery codes, disable 2FA directly on your VPS via SSH:

```bash
# Disable TOTP two-factor and clear recovery codes for your username
docker exec peel node scripts/reset-2fa.mjs <your-username>

# Also remove all registered passkeys if needed
docker exec peel node scripts/reset-2fa.mjs <your-username> --clear-passkeys
```

After running this command, log in with your password and set up two-factor authentication again in **Settings → Two-factor & passkeys**.
