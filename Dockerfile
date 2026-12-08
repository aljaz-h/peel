# syntax=docker/dockerfile:1

FROM node:24-slim AS builder
WORKDIR /app

# Native build tools for better-sqlite3 when prebuilt binaries are unavailable
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm ci && npm rebuild better-sqlite3

COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATABASE_PATH=/data/peel.db

# Create non-root user and persistent data volume directory
RUN groupadd --system --gid 1001 peel \
 && useradd --system --uid 1001 --gid peel peel \
 && mkdir -p /data/backups \
 && chown -R peel:peel /data

COPY --from=builder --chown=peel:peel /app/build ./build
COPY --from=builder --chown=peel:peel /app/drizzle ./drizzle
COPY --from=builder --chown=peel:peel /app/scripts/reset-2fa.mjs ./scripts/reset-2fa.mjs
COPY --from=builder --chown=peel:peel /app/node_modules ./node_modules
COPY --from=builder --chown=peel:peel /app/package.json ./package.json

USER peel
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "build"]
