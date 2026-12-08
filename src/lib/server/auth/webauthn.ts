import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { and, desc, eq, lt } from 'drizzle-orm';
import type { DatabaseHandle } from '../db';
import { authChallenges, passkeys } from '../db/schema';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export function resolveWebAuthnRp(requestUrl: URL): {
  rpName: string;
  rpID: string;
  expectedOrigin: string;
} {
  const rawOrigin = (process.env.ORIGIN ?? '').trim();
  const originUrl = rawOrigin ? new URL(rawOrigin) : requestUrl;
  return {
    rpName: 'Peel',
    rpID: originUrl.hostname,
    expectedOrigin: originUrl.origin
  };
}

export interface PasskeyRecord {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: number;
  lastUsedAt: number | null;
}

export function listUserPasskeys(handle: DatabaseHandle, ownerId: string): PasskeyRecord[] {
  return handle.db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      deviceType: passkeys.deviceType,
      backedUp: passkeys.backedUp,
      createdAt: passkeys.createdAt,
      lastUsedAt: passkeys.lastUsedAt
    })
    .from(passkeys)
    .where(eq(passkeys.ownerId, ownerId))
    .orderBy(desc(passkeys.createdAt))
    .all();
}

export async function createPasskeyRegistrationOptions(
  handle: DatabaseHandle,
  ownerId: string,
  username: string,
  requestUrl: URL
) {
  const { rpName, rpID } = resolveWebAuthnRp(requestUrl);
  const existing = handle.db
    .select({ id: passkeys.id, transports: passkeys.transports })
    .from(passkeys)
    .where(eq(passkeys.ownerId, ownerId))
    .all();

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: username,
    userID: new TextEncoder().encode(ownerId),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({
      id: p.id,
      transports: p.transports
        ? (JSON.parse(p.transports) as AuthenticatorTransport[])
        : undefined
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred'
    }
  });

  const now = Date.now();
  handle.db.delete(authChallenges).where(lt(authChallenges.expiresAt, now)).run();
  const challengeId = randomUUID();
  handle.db
    .insert(authChallenges)
    .values({
      id: challengeId,
      ownerId,
      kind: 'webauthn_reg',
      challenge: options.challenge,
      persistent: false,
      expiresAt: now + CHALLENGE_TTL_MS,
      createdAt: now
    })
    .run();

  return { challengeId, options };
}

export async function finishPasskeyRegistration(
  handle: DatabaseHandle,
  ownerId: string,
  challengeId: string,
  name: string,
  response: RegistrationResponseJSON,
  requestUrl: URL
): Promise<{ ok: true; passkeyId: string } | { ok: false; error: string }> {
  const now = Date.now();
  const row = handle.db
    .select()
    .from(authChallenges)
    .where(
      and(
        eq(authChallenges.id, challengeId),
        eq(authChallenges.ownerId, ownerId),
        eq(authChallenges.kind, 'webauthn_reg')
      )
    )
    .get();

  if (!row || now >= row.expiresAt) {
    if (row) handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();
    return { ok: false, error: 'Passkey registration challenge expired. Please try again.' };
  }
  handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();

  const { rpID, expectedOrigin } = resolveWebAuthnRp(requestUrl);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin,
      expectedRPID: rpID
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Passkey verification failed.'
    };
  }

  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false, error: 'Passkey could not be verified.' };
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const pubKeyBase64Url = Buffer.from(credential.publicKey).toString('base64url');
  const transports = response.response.transports
    ? JSON.stringify(response.response.transports)
    : null;

  handle.db
    .insert(passkeys)
    .values({
      id: credential.id,
      ownerId,
      name: name.trim() || 'Passkey',
      publicKey: pubKeyBase64Url,
      counter: credential.counter,
      transports,
      backedUp: credentialBackedUp,
      deviceType: credentialDeviceType,
      createdAt: now,
      lastUsedAt: null
    })
    .run();

  return { ok: true, passkeyId: credential.id };
}

export function deletePasskey(
  handle: DatabaseHandle,
  ownerId: string,
  passkeyId: string
): boolean {
  const res = handle.db
    .delete(passkeys)
    .where(and(eq(passkeys.id, passkeyId), eq(passkeys.ownerId, ownerId)))
    .run();
  return res.changes > 0;
}

export async function createPasskeyLoginOptions(handle: DatabaseHandle, requestUrl: URL) {
  const { rpID } = resolveWebAuthnRp(requestUrl);
  const allKeys = handle.db
    .select({ id: passkeys.id, transports: passkeys.transports })
    .from(passkeys)
    .all();

  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
    allowCredentials: allKeys.map((k) => ({
      id: k.id,
      transports: k.transports
        ? (JSON.parse(k.transports) as AuthenticatorTransport[])
        : undefined
    }))
  });

  const now = Date.now();
  handle.db.delete(authChallenges).where(lt(authChallenges.expiresAt, now)).run();
  const challengeId = randomUUID();
  handle.db
    .insert(authChallenges)
    .values({
      id: challengeId,
      ownerId: null,
      kind: 'webauthn_auth',
      challenge: options.challenge,
      persistent: false,
      expiresAt: now + CHALLENGE_TTL_MS,
      createdAt: now
    })
    .run();

  return { challengeId, options };
}

export async function finishPasskeyLogin(
  handle: DatabaseHandle,
  challengeId: string,
  response: AuthenticationResponseJSON,
  requestUrl: URL
): Promise<{ ok: true; ownerId: string } | { ok: false; error: string }> {
  const now = Date.now();
  const row = handle.db
    .select()
    .from(authChallenges)
    .where(and(eq(authChallenges.id, challengeId), eq(authChallenges.kind, 'webauthn_auth')))
    .get();

  if (!row || now >= row.expiresAt) {
    if (row) handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();
    return { ok: false, error: 'Passkey login challenge expired. Try again.' };
  }
  handle.db.delete(authChallenges).where(eq(authChallenges.id, challengeId)).run();

  const keyRow = handle.db
    .select()
    .from(passkeys)
    .where(eq(passkeys.id, response.id))
    .get();
  if (!keyRow) {
    return { ok: false, error: 'Unknown passkey.' };
  }

  const { rpID, expectedOrigin } = resolveWebAuthnRp(requestUrl);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      credential: {
        id: keyRow.id,
        publicKey: new Uint8Array(Buffer.from(keyRow.publicKey, 'base64url')),
        counter: keyRow.counter,
        transports: keyRow.transports
          ? (JSON.parse(keyRow.transports) as AuthenticatorTransport[])
          : undefined
      }
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Passkey authentication failed.'
    };
  }

  if (!verification.verified) {
    return { ok: false, error: 'Passkey authentication failed.' };
  }

  handle.db
    .update(passkeys)
    .set({
      counter: verification.authenticationInfo.newCounter,
      lastUsedAt: now
    })
    .where(eq(passkeys.id, keyRow.id))
    .run();

  return { ok: true, ownerId: keyRow.ownerId };
}
