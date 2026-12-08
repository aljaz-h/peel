import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseHandle } from '../db';
import { apiTokens, userSettings } from '../db/schema';

export interface ApiTokenView {
  id: string;
  name: string;
  tokenPrefix: string;
  scopeRead: boolean;
  scopeWrite: boolean;
  expiresAt: number | null;
  revokedAt: number | null;
  lastUsedAt: number | null;
  createdAt: number;
}

export interface AuthenticatedApiToken {
  tokenId: string;
  ownerId: string;
  tokenName: string;
  scopeRead: boolean;
  scopeWrite: boolean;
  mcpEnabled: boolean;
  timezone: string;
  currencyCode: string;
  locale: string;
}

export function hashApiToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function createApiToken(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    name: string;
    scopeRead?: boolean;
    scopeWrite?: boolean;
    expiresInDays?: number | null;
  }
): { id: string; rawToken: string; tokenPrefix: string; expiresAt: number | null } {
  const name = input.name.trim();
  if (!name) throw new Error('Token name is required.');

  const rawSecret = randomBytes(24).toString('base64url');
  const rawToken = `peel_live_${rawSecret}`;
  const tokenPrefix = rawToken.slice(0, 14);
  const tokenHash = hashApiToken(rawToken);
  const now = Date.now();
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? now + Math.min(3650, Math.floor(input.expiresInDays)) * 86_400_000
      : null;

  const id = randomUUID();
  handle.db
    .insert(apiTokens)
    .values({
      id,
      ownerId,
      name,
      tokenPrefix,
      tokenHash,
      scopeRead: input.scopeRead ?? true,
      scopeWrite: input.scopeWrite ?? false,
      expiresAt,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: now
    })
    .run();

  return { id, rawToken, tokenPrefix, expiresAt };
}

export function listApiTokens(handle: DatabaseHandle, ownerId: string): ApiTokenView[] {
  return handle.db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      tokenPrefix: apiTokens.tokenPrefix,
      scopeRead: apiTokens.scopeRead,
      scopeWrite: apiTokens.scopeWrite,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
      lastUsedAt: apiTokens.lastUsedAt,
      createdAt: apiTokens.createdAt
    })
    .from(apiTokens)
    .where(eq(apiTokens.ownerId, ownerId))
    .orderBy(desc(apiTokens.createdAt))
    .all();
}

export function revokeApiToken(handle: DatabaseHandle, ownerId: string, tokenId: string): boolean {
  const res = handle.db
    .update(apiTokens)
    .set({ revokedAt: Date.now() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export function authenticateBearerToken(
  handle: DatabaseHandle,
  authHeader: string | null
): AuthenticatedApiToken | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const raw = authHeader.slice('Bearer '.length).trim();
  if (!raw || raw.length < 16) return null;

  const hash = hashApiToken(raw);
  const row = handle.db
    .select()
    .from(apiTokens)
    .where(eq(apiTokens.tokenHash, hash))
    .get();
  if (!row) return null;
  if (row.revokedAt !== null) return null;
  if (row.expiresAt !== null && row.expiresAt <= Date.now()) return null;

  const settings = handle.db
    .select({
      mcpEnabled: userSettings.mcpEnabled,
      timezone: userSettings.timezone,
      currencyCode: userSettings.currencyCode,
      locale: userSettings.locale
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, row.ownerId))
    .get();

  handle.db
    .update(apiTokens)
    .set({ lastUsedAt: Date.now() })
    .where(eq(apiTokens.id, row.id))
    .run();

  return {
    tokenId: row.id,
    ownerId: row.ownerId,
    tokenName: row.name,
    scopeRead: row.scopeRead,
    scopeWrite: row.scopeWrite,
    mcpEnabled: settings?.mcpEnabled ?? false,
    timezone: settings?.timezone ?? 'UTC',
    currencyCode: settings?.currencyCode ?? 'EUR',
    locale: settings?.locale ?? 'en-IE'
  };
}
