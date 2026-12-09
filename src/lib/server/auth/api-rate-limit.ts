/**
 * Lightweight in-memory sliding-window IP rate limiter for token-authenticated
 * APIs (/api/v1/*, /api/mcp, /api/calendar/*) and passkey login verification.
 */
interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export function checkSlidingRateLimit(
  key: string,
  options: { maxRequests: number; windowMs: number; now?: number }
): { allowed: boolean; retryAfterSec: number; remaining: number } {
  const now = options.now ?? Date.now();
  const cutoff = now - options.windowMs;
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= options.maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  bucket.timestamps.push(now);

  // Periodic map cap to prevent unbounded memory growth under IP spray
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) {
      if (b.timestamps.length === 0 || b.timestamps[b.timestamps.length - 1]! <= cutoff) {
        buckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, options.maxRequests - bucket.timestamps.length)
  };
}

export function resetRateLimitBuckets(): void {
  buckets.clear();
}
