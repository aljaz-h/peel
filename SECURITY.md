# Security Policy

## Reporting a Vulnerability

If you discover a security issue in Peel, please **do not** open a public GitHub issue.

Instead, report it privately using **GitHub Security Advisories** (**Security → Advisories → Report a vulnerability** in this repository).

Please include:
- A short description of the issue and its impact.
- Steps to reproduce (or a minimal proof of concept).
- The Peel version (`Settings` footer or `package.json`) and deployment setup (Docker, Tailscale, reverse proxy).

You can expect an acknowledgement within a few days and a coordinated fix before public disclosure.

## Security Model & Guarantees

- **Single-user / owner-scoped**: Every table and API route checks session or scoped token ownership.
- **No telemetry**: Peel makes zero outbound network requests unless you explicitly configure SMTP, Web Push, or webhooks.
- **Encrypted secrets at rest**: TOTP secrets, SMTP passwords, VAPID private keys, and webhook signing secrets are encrypted with AES-256-GCM using `SECRETS_KEY`.
- **Encrypted backups**: `.peelenc` backups use `scrypt` + AES-256-GCM with your `BACKUP_PASSPHRASE`. Note that automatic pre-migration SQLite copies (`pre-migration-*.db`) are unencrypted snapshots of `peel.db` stored inside `/data/backups`, so protect your Docker volume permissions accordingly.
- **Hardened HTTP**: Nonce-based Content-Security-Policy (`frame-ancestors 'none'`), per-route request body limits (64 KB on all unauthenticated routes), and sliding-window IP rate limiting controlled by `TRUSTED_PROXY`.
- **Non-root container**: The Docker image runs as non-root user `peel` (`uid 1001`) on a digest-pinned `node:24-slim` (`linux/amd64`) base image.

## Supported Versions

Only the latest release (`v0.8.x`) receives security fixes.
