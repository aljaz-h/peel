# Contributing to Peel

Thanks for helping make Peel better. Peel is designed to stay calm, fast, private, and self-hosted.

## Principles
- **Keep Home calm**: Only surface things on Home if they need action today. Optional features start off.
- **Integer cents only**: Never use floating-point math for money. Write unit tests for money logic first.
- **No external requests**: All fonts, icons, and charts are bundled. Outbound requests happen only for user-configured connections (SMTP, Web Push, webhooks).
- **Owner-scoped & restorable**: Every new database table is owner-scoped, has a versioned Drizzle migration, and is included in backup/restore without breaking older backups.

## Local Setup
```bash
git clone https://github.com/aljaz-h/peel.git
cd peel
npm install
cp .env.example .env
npm run dev
```

## Before Opening a Pull Request
Run the full check suite locally:
```bash
npm run check       # svelte-kit sync + strict TypeScript check
npm run test:unit   # Vitest unit & DB integration tests
npm run test:e2e    # Playwright end-to-end tests against production build
```

Keep pull requests small and focused on one change. For larger features, open an issue first to discuss the design.
