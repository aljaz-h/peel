import path from 'node:path';

export interface AppEnv {
  databasePath: string;
  secureCookies: boolean;
  trustProxy: boolean;
  secretsKeyHex: string | null;
  origin: string | null;
  nodeEnv: string;
}

export function getEnv(): AppEnv {
  const databasePath = path.resolve(process.env.DATABASE_PATH ?? './data/peel.db');
  const secureCookies = process.env.SECURE_COOKIES === 'true';
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const rawSecretsKey = (process.env.SECRETS_KEY ?? '').trim();
  const secretsKeyHex = /^[0-9a-fA-F]{64}$/.test(rawSecretsKey) ? rawSecretsKey : null;
  const origin = process.env.ORIGIN?.trim() || null;
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  return {
    databasePath,
    secureCookies,
    trustProxy,
    secretsKeyHex,
    origin,
    nodeEnv
  };
}
