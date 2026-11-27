// In-memory sliding-window rate limiter (one server process, so memory is enough).
// Same as khwan/server/src/limits.ts.

export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private max: number,
    private windowMs: number,
  ) {
    // Drop idle keys so the map cannot grow without bound.
    setInterval(() => {
      const cutoff = Date.now() - this.windowMs;
      for (const [k, v] of this.hits) if (!v.length || v[v.length - 1] < cutoff) this.hits.delete(k);
    }, Math.max(60_000, windowMs)).unref();
  }

  /** Records a hit; returns false (and records nothing) when the key is over its limit. */
  take(key: string, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }

  /** Seconds until the key can try again (0 if allowed now). */
  retryAfter(key: string, now = Date.now()): number {
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    return list.length < this.max ? 0 : Math.ceil((list[0] + this.windowMs - now) / 1000);
  }
}

export const LIMITS = {
  /** Wrong /pair codes per Telegram chat, per 10 minutes. Codes are 6 digits; pairing grants trading actions. */
  pairFailsPerChat: new RateLimiter(5, 10 * 60_000),
};

export const BODY_LIMIT_BYTES = 16 * 1024;
