/**
 * Safe client IP resolution for rate limiting.
 *
 * Configured via TRUSTED_PROXY:
 *   - "off", "0", "false", or unset (default): NEVER trust X-Forwarded-For;
 *     always use the direct socket peer address from getClientAddress().
 *   - Positive integer N (e.g. "1", "2"): trust the last N proxy hops appended
 *     to X-Forwarded-For (selecting right-to-left so client-prepended spoofed
 *     IPs cannot bypass rate limits).
 */

export function parseTrustedProxyHops(
  trustedProxyRaw: string | undefined = process.env.TRUSTED_PROXY,
  legacyTrustProxyRaw: string | undefined = process.env.TRUST_PROXY
): number {
  const raw = (trustedProxyRaw ?? '').trim().toLowerCase();
  if (raw !== '') {
    if (raw === 'off' || raw === 'false' || raw === '0' || raw === 'none') {
      return 0;
    }
    if (/^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n > 0 ? Math.min(n, 10) : 0;
    }
    return 0;
  }

  // Backwards compatibility if only legacy TRUST_PROXY=true was set
  if ((legacyTrustProxyRaw ?? '').trim().toLowerCase() === 'true') {
    const xffDepth = Number.parseInt(process.env.XFF_DEPTH ?? '1', 10);
    return Number.isFinite(xffDepth) && xffDepth > 0 ? Math.min(xffDepth, 10) : 1;
  }

  return 0;
}

export function resolveClientIp(
  request: Request,
  getClientAddress: () => string,
  trustedProxyRaw?: string,
  legacyTrustProxyRaw?: string
): string {
  let socketIp = 'unknown';
  try {
    socketIp = getClientAddress() || 'unknown';
  } catch {
    socketIp = 'unknown';
  }

  const hops = parseTrustedProxyHops(trustedProxyRaw, legacyTrustProxyRaw);
  if (hops <= 0) {
    return socketIp;
  }

  const xff = request.headers.get('x-forwarded-for');
  if (!xff) {
    return socketIp;
  }

  const parts = xff
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && p.length <= 64);

  if (parts.length === 0) {
    return socketIp;
  }

  // Pick from the right by trusted hop count so attacker-prepended IPs are ignored
  const idx = Math.max(0, parts.length - hops);
  return parts[idx] ?? socketIp;
}
