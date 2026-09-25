/**
 * Sliding-window limiter kept in memory (one relay process). Generous enough
 * for several purchases in a row, strict enough to stop loops, replays and
 * token guessing.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly now: () => number) {}

  /** Records one hit and says whether it is within `limit` per `windowMs`. */
  allow(key: string, limit: number, windowMs: number): boolean {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((x) => x > t - windowMs);
    if (recent.length >= limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(t);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.sweep(t);
    return true;
  }

  private sweep(t: number): void {
    for (const [key, list] of this.hits) if (list.every((x) => x < t - 86_400_000)) this.hits.delete(key);
  }
}
