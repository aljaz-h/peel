# Running Peel on Your Own VPS

This guide covers running your live Peel instance on a private Linux VPS (Ubuntu / Debian) with Docker, Tailscale HTTPS, safe zero-data-loss updates, full database rollback, and off-VPS encrypted backups.

> **Golden rule:** Never run `docker compose down -v` on your live VPS. The `-v` flag permanently deletes the `peel_data` volume containing your database and backups.

---

## 1. First Install

### Prerequisites
- A Linux VPS (1 vCPU, 1 GB RAM is plenty) with SSH access.
- Docker Engine and the Docker Compose plugin installed (`docker --version` and `docker compose version`).
- Tailscale installed and signed in on your VPS (`tailscale status`).

### Clone & configure `.env`
```bash
sudo mkdir -p /opt/peel && sudo chown "$USER":"$USER" /opt/peel
git clone <your-peel-repo-url> /opt/peel
cd /opt/peel
cp .env.example .env
chmod 600 .env
```

Generate strong secrets (keep a copy of both offline in your password manager — **losing `BACKUP_PASSPHRASE` means losing the ability to decrypt your `.peelenc` backups**):

```bash
# 32-byte hex key for encrypting stored secrets (SMTP password, etc.)
openssl rand -hex 32

# Strong random passphrase for automatic encrypted backups
openssl rand -base64 32
```

Edit `/opt/peel/.env`:

```env
PORT=3000
ORIGIN=https://<your-vps>.<your-tailnet>.ts.net
SECURE_COOKIES=true
TRUST_PROXY=true
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
ADDRESS_HEADER=x-forwarded-for
XFF_DEPTH=1
SECRETS_KEY=<64-hex-char-key>
BACKUP_PASSPHRASE=<strong-passphrase-stored-offline>
```

### Bind Docker to localhost only (recommended with Tailscale)
Create a `docker-compose.override.yml` on the VPS so port 3000 is never exposed to the public internet:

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

## 2. Tailscale HTTPS

With HTTPS enabled in your Tailscale admin console (MagicDNS + HTTPS Certificates):

```bash
sudo tailscale serve --bg http://127.0.0.1:3000
tailscale serve status
```

1. Open `https://<your-vps>.<your-tailnet>.ts.net` on your laptop or phone.
2. Complete first-run setup (username + password, currency, timezone).
3. In **Settings → Your data**, enable **Automatic encrypted backups** and click **Run encrypted backup now** to verify `/data/backups/peel-auto-*.peelenc` is created.
4. Confirm `ORIGIN` in `.env` matches your exact `https://...ts.net` URL (no trailing slash) so CSRF checks, `Secure` cookies, PWA install, and Web Push work cleanly.

---

## 3. Safe Updates (Backup First, Never `down -v`)

Always take a backup and record your current commit **before** pulling new code:

```bash
cd /opt/peel

# 1. Record current commit in case you need to roll back
git rev-parse HEAD > /tmp/peel-prev-commit.txt
cat /tmp/peel-prev-commit.txt

# 2. Take a fresh encrypted backup from the Peel UI (Settings -> Your data -> Run encrypted backup now)
#    AND/OR make an immediate consistent SQLite snapshot inside the volume:
docker exec peel node -e "
  const Database = require('better-sqlite3');
  const db = new Database('/data/peel.db', { readonly: true });
  db.backup('/data/backups/manual-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db')
    .then(() => { db.close(); console.log('Manual SQLite backup complete'); });
"

# 3. Pull updates and rebuild in place (NEVER use down -v)
git pull --ff-only
docker compose up -d --build

# 4. Verify health, DB integrity, and logs
sleep 3
curl -fsS http://127.0.0.1:3000/api/health
docker exec peel node scripts/check-integrity.mjs
docker compose logs --tail 50 peel
```

When a release includes a new Drizzle schema migration, Peel automatically creates a consistent pre-migration snapshot via SQLite's Online Backup API at `/data/backups/pre-migration-<timestamp>-<migration>.db` (keeping the last 5) before applying the migration.

> **Security note:** `pre-migration-*.db` and `manual-*.db` files are **unencrypted** SQLite databases (just like `/data/peel.db`). Only `.peelenc` files are encrypted. Keep host permissions on Docker volumes restricted to root/admin.

---

## 4. Rollback (Including the Database)

If an update fails or behaves unexpectedly, roll back both the **code** and the **database** cleanly:

```bash
cd /opt/peel

# 1. Stop the running container (keeps the peel_data volume intact!)
docker compose stop peel

# 2. Inspect available pre-migration SQLite copies inside the volume
docker run --rm -v peel_peel_data:/data alpine ls -lh /data/backups/

# 3. Restore the chosen pre-migration copy (replace <BACKUP_FILE> with the exact filename)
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

**Alternative rollback via `.peelenc` encrypted backup:** If you prefer restoring from an encrypted backup file, roll back the git commit, start Peel, open **Settings → Your data → Import or restore**, select your `.peelenc` file, and enter your `BACKUP_PASSPHRASE`.

> **Receipt photos & `.zip` backups:** Uploaded receipt photos are stored under `/data/receipts/<owner-id>/` inside the same `peel_data` Docker volume (EXIF/GPS metadata stripped, orientation preserved). When any receipt exists, plain downloads switch automatically from `.json` to `.zip` (and `.peelenc` encrypts the entire `.zip` archive) so receipts travel with your backups. Older `.json` and `.peelenc` backups continue to restore cleanly.

---

## 5. Copying Backups Off the VPS

Keep at least one copy of your **encrypted** `.peelenc` backups off the VPS (e.g., on your laptop, NAS, or cloud object storage).

### Option A: Pull encrypted backups to your laptop/PC over Tailscale
Run on your own machine (only copies encrypted `.peelenc` files, skipping unencrypted `pre-migration-*.db` snapshots):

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
Install `rclone` on the VPS and schedule a cron job (as a user with Docker access) that copies only `*.peelenc` files to encrypted cloud storage (e.g., Backblaze B2, S3, or Hetzner Storage Box):

```bash
# Example daily cron at 03:30 UTC
30 3 * * * docker run --rm -v peel_peel_data:/data:ro -v /home/you/peel-enc-sync:/out alpine sh -c 'cp -u /data/backups/*.peelenc /out/ 2>/dev/null || true' && rclone copy /home/you/peel-enc-sync remote:peel-backups --include "*.peelenc"
```

### Periodic Restore Drill
Once every few months, test restoring your latest `.peelenc` file into a disposable local test container to confirm both the file and your offline `BACKUP_PASSPHRASE` work.

---

## 6. Locked Out of Two-Factor (CLI Recovery)

If you lose both your authenticator device and all one-time recovery codes, you can disable two-factor authentication directly on your VPS via SSH:

```bash
# Disable TOTP two-factor and clear recovery codes for your username
docker exec peel node scripts/reset-2fa.mjs <your-username>

# Also remove all registered passkeys if needed
docker exec peel node scripts/reset-2fa.mjs <your-username> --clear-passkeys
```

After running this command, log in with your password and set up two-factor authentication again in **Settings → Two-factor & passkeys**.

