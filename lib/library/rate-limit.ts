/**
 * Simple in-memory per-IP rate limiter for public, cached library GET routes.
 * Approximate across serverless instances; no IP addresses are persisted.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 60;
const MAX_BUCKETS = 5000;

const buckets = new Map<string, { count: number; resetAt: number }>();

export function checkLibraryRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  // Keep memory bounded if many distinct IPs arrive.
  if (buckets.size >= MAX_BUCKETS) {
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
    // Still full of live entries: drop the oldest ones (a Map keeps insertion order).
    for (const key of buckets.keys()) {
      if (buckets.size < MAX_BUCKETS) break;
      buckets.delete(key);
    }
  }

  const key = ip || "unknown";
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.delete(key);
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= MAX_REQUESTS) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}
