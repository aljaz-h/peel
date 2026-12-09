import fs from 'node:fs';
import path from 'node:path';
import { getEnv } from './env';

export type LogLevel = 'info' | 'warn' | 'error';

const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB per file
const MAX_ROTATED_FILES = 3;

const SENSITIVE_KEY_RE =
  /(password|passphrase|secret|token|authorization|cookie|p256dh|auth|totp|key|amount|balance)/i;

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_RE.test(key)) return '[REDACTED]';
  if (typeof value === 'string') {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/peel_live_[A-Za-z0-9_-]+/g, 'peel_live_[REDACTED]')
      .slice(0, 400);
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  return value;
}

export function formatRedactedLogLine(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>
): string {
  const safeMeta: Record<string, unknown> = {};
  if (meta) {
    for (const [k, v] of Object.entries(meta)) {
      safeMeta[k] = redactValue(k, v);
    }
  }
  return JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg: String(redactValue('msg', message)),
    ...(Object.keys(safeMeta).length > 0 ? { meta: safeMeta } : {})
  });
}

function getLogFilePath(databasePathOverride?: string): string | null {
  const dbPath = databasePathOverride ?? getEnv().databasePath;
  if (!dbPath || dbPath === ':memory:') return null;
  return path.join(path.dirname(dbPath), 'logs', 'peel.log');
}

export function rotateLogIfNeeded(logPath: string, maxBytes = MAX_LOG_BYTES): void {
  try {
    if (!fs.existsSync(logPath)) return;
    const stat = fs.statSync(logPath);
    if (stat.size < maxBytes) return;

    for (let i = MAX_ROTATED_FILES; i >= 1; i--) {
      const src = i === 1 ? logPath : `${logPath}.${i - 1}`;
      const dst = `${logPath}.${i}`;
      if (fs.existsSync(src)) {
        if (i === MAX_ROTATED_FILES && fs.existsSync(dst)) {
          fs.rmSync(dst, { force: true });
        }
        fs.renameSync(src, dst);
      }
    }
  } catch {
    // Logging must never crash the server
  }
}

export function writeLocalLog(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
  options?: { databasePathOverride?: string; maxBytes?: number }
): void {
  const line = formatRedactedLogLine(level, message, meta);
  const logPath = getLogFilePath(options?.databasePathOverride);
  if (logPath) {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      rotateLogIfNeeded(logPath, options?.maxBytes ?? MAX_LOG_BYTES);
      fs.appendFileSync(logPath, `${line}\n`, 'utf8');
    } catch {
      // Never throw on disk-full or permission errors during logging
    }
  }
}
