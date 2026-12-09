# Agent Instructions for Peel

Peel is a self-hosted personal finance web app (SvelteKit, Svelte 5, strict TypeScript, SQLite WAL + Drizzle ORM).

## Core Rules
- **Mobile rules are mandatory:** Read and follow [docs/mobile-rules.md](docs/mobile-rules.md) on every screen, component, and feature change. The automated Playwright suite (`tests/e2e/z-mobile-rules.spec.ts`) enforces these rules in `npm run test:e2e`.
- **Money arithmetic:** Always use integer cents. Never use floating-point math for balances, splits, forecasts, or cushions.
- **Database & migrations:** Every table is owner-scoped (`owner_id`), versioned with a Drizzle migration, and included in backup/restore. Older backups must continue to restore.
- **Privacy & offline:** Zero third-party requests unless explicitly configured by the user (Connections). Respect the "Blur amounts" setting everywhere.
- **Themes & motion:** Use CSS tokens from `src/lib/styles/tokens.css` (no hardcoded colours). Support Peel (dark/light), Mono (dark/light, non-colour signifiers), and AMOLED. Respect Reduce motion and keep transitions in `transform`/`opacity`.
- **Verification:** Run `npm run check`, `npm run test:unit`, and `npm run test:e2e` before finishing changes.
