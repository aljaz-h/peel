import { createHmac, randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { decryptSecret, encryptSecret } from '../crypto';
import type { DatabaseHandle } from '../db';
import { webhooks } from '../db/schema';
import { getEnv } from '../env';
import { safeOutboundFetch, validateOutboundUrl } from './ssrf';

export type WebhookPreset = 'generic' | 'ntfy' | 'discord';

export interface WebhookView {
  id: string;
  name: string;
  preset: WebhookPreset;
  url: string;
  hasSecret: boolean;
  allowPrivateNetwork: boolean;
  enabled: boolean;
  createdAt: number;
}

export function signWebhookPayload(secret: string, timestampSec: number, rawBody: string): string {
  const mac = createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return `sha256=${mac}`;
}

export function formatWebhookBody(
  preset: WebhookPreset,
  payload: { eventType: string; title: string; body: string; url: string; timestampIso: string }
): { contentType: string; body: string; extraHeaders: Record<string, string> } {
  if (preset === 'ntfy') {
    return {
      contentType: 'text/plain; charset=utf-8',
      body: payload.body,
      extraHeaders: {
        Title: payload.title,
        Tags: 'money_with_wings'
      }
    };
  }
  if (preset === 'discord') {
    return {
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        embeds: [
          {
            title: payload.title,
            description: payload.body,
            color: 0xc9f560,
            timestamp: payload.timestampIso
          }
        ]
      }),
      extraHeaders: {}
    };
  }
  return {
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify({
      app: 'Peel',
      event: payload.eventType,
      title: payload.title,
      body: payload.body,
      url: payload.url,
      timestamp: payload.timestampIso
    }),
    extraHeaders: {}
  };
}

export function listWebhooks(handle: DatabaseHandle, ownerId: string): WebhookView[] {
  return handle.db
    .select()
    .from(webhooks)
    .where(eq(webhooks.ownerId, ownerId))
    .orderBy(desc(webhooks.createdAt))
    .all()
    .map((w) => ({
      id: w.id,
      name: w.name,
      preset: w.preset,
      url: w.url,
      hasSecret: Boolean(w.secretEnc),
      allowPrivateNetwork: w.allowPrivateNetwork,
      enabled: w.enabled,
      createdAt: w.createdAt
    }));
}

export async function createWebhook(
  handle: DatabaseHandle,
  ownerId: string,
  input: {
    name: string;
    preset: WebhookPreset;
    url: string;
    secret?: string | null;
    allowPrivateNetwork?: boolean;
    enabled?: boolean;
  }
): Promise<string> {
  const allowPrivate = Boolean(input.allowPrivateNetwork);
  await validateOutboundUrl(input.url.trim(), { allowPrivateNetwork: allowPrivate });

  let secretEnc: string | null = null;
  if (input.secret && input.secret.trim()) {
    if (!getEnv().secretsKeyHex) {
      throw new Error('Configure SECRETS_KEY in .env to save encrypted webhook secrets.');
    }
    secretEnc = encryptSecret(input.secret.trim());
  }

  const id = randomUUID();
  const now = Date.now();
  handle.db
    .insert(webhooks)
    .values({
      id,
      ownerId,
      name: input.name.trim(),
      preset: input.preset,
      url: input.url.trim(),
      secretEnc,
      allowPrivateNetwork: allowPrivate,
      enabled: Boolean(input.enabled),
      createdAt: now,
      updatedAt: now
    })
    .run();
  return id;
}

export function toggleWebhookEnabled(
  handle: DatabaseHandle,
  ownerId: string,
  webhookId: string,
  enabled: boolean
): boolean {
  const res = handle.db
    .update(webhooks)
    .set({ enabled, updatedAt: Date.now() })
    .where(and(eq(webhooks.id, webhookId), eq(webhooks.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export function deleteWebhook(handle: DatabaseHandle, ownerId: string, webhookId: string): boolean {
  const res = handle.db
    .delete(webhooks)
    .where(and(eq(webhooks.id, webhookId), eq(webhooks.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export async function deliverSingleWebhook(
  webhook: {
    id: string;
    name: string;
    preset: WebhookPreset;
    url: string;
    secretEnc: string | null;
    allowPrivateNetwork: boolean;
  },
  payload: { eventType: string; title: string; body: string; url: string },
  options?: { maxAttempts?: number; retryDelayMs?: number }
): Promise<{ ok: boolean; attempts: number; httpStatus: number | null; error: string | null }> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const retryDelayMs = options?.retryDelayMs ?? 400;
  const timestampSec = Math.floor(Date.now() / 1000);
  const formatted = formatWebhookBody(webhook.preset, {
    ...payload,
    timestampIso: new Date(timestampSec * 1000).toISOString()
  });

  const headers: Record<string, string> = {
    'content-type': formatted.contentType,
    'user-agent': 'Peel-Webhook/1.0',
    'x-peel-event': payload.eventType,
    'x-peel-timestamp': String(timestampSec),
    ...formatted.extraHeaders
  };

  if (webhook.secretEnc) {
    if (!getEnv().secretsKeyHex) {
      return {
        ok: false,
        attempts: 0,
        httpStatus: null,
        error: 'SECRETS_KEY is not configured — cannot decrypt webhook signing secret.'
      };
    }
    try {
      const secret = decryptSecret(webhook.secretEnc);
      headers['x-peel-signature'] = signWebhookPayload(secret, timestampSec, formatted.body);
    } catch {
      return {
        ok: false,
        attempts: 0,
        httpStatus: null,
        error:
          'Could not decrypt webhook signing secret — check SECRETS_KEY or re-save this webhook.'
      };
    }
  }

  let lastStatus: number | null = null;
  let lastError: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await safeOutboundFetch(
        webhook.url,
        { method: 'POST', headers, body: formatted.body },
        { allowPrivateNetwork: webhook.allowPrivateNetwork }
      );
      lastStatus = res.status;
      if (res.ok) {
        return { ok: true, attempts: attempt, httpStatus: res.status, error: null };
      }
      lastError = `HTTP ${res.status}`;
      // Do not retry client 4xx errors (except 429)
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return { ok: false, attempts: attempt, httpStatus: res.status, error: lastError };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error';
      // SSRF / URL validation errors should not be retried
      if (lastError.includes('Blocked URL') || lastError.includes('Private network')) {
        return { ok: false, attempts: attempt, httpStatus: null, error: lastError };
      }
    }

    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, retryDelayMs * attempt));
    }
  }

  return { ok: false, attempts: maxAttempts, httpStatus: lastStatus, error: lastError };
}
