/** Fixed-window, per-IP limiter. In-memory, so it is per server process. */
const WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; reset: number }>();

export function rateLimited(ip: string, limit: number): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || entry.reset < now) {
    hits.set(ip, { count: 1, reset: now + WINDOW_MS });
    if (hits.size > 10_000) {
      for (const [key, value] of hits) if (value.reset < now) hits.delete(key);
    }
    return false;
  }
  entry.count++;
  return entry.count > limit;
}
