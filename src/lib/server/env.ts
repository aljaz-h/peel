import path from 'node:path';
import { parseTrustedProxyHops } from './http/client-ip';

export interface AppEnv {
  databasePath: string;
  secureCookies: boolean;
  trustProxy: boolean;
  trustedProxyHops: number;
  secretsKeyHex: string | null;
  origin: string | null;
  nodeEnv: string;
}

export function getEnv(): AppEnv {
  const databasePath = path.resolve(process.env.DATABASE_PATH ?? './data/peel.db');
  const secureCookies = process.env.SECURE_COOKIES === 'true';
  const trustedProxyHops = parseTrustedProxyHops(process.env.TRUSTED_PROXY, process.env.TRUST_PROXY);
  const trustProxy = trustedProxyHops > 0;
  const rawSecretsKey = (process.env.SECRETS_KEY ?? '').trim();
  const secretsKeyHex = /^[0-9a-fA-F]{64}$/.test(rawSecretsKey) ? rawSecretsKey : null;
  const origin = process.env.ORIGIN?.trim() || null;
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  return {
    databasePath,
    secureCookies,
    trustProxy,
    trustedProxyHops,
    secretsKeyHex,
    origin,
    nodeEnv
  };
}
