interface SlidingWindowBucket {
  timestamps: number[];
}

class InMemoryRateLimiter {
  private readonly buckets = new Map<string, SlidingWindowBucket>();
  private readonly activeCrawlsByOrg = new Map<string, Set<string>>();

  checkAndConsume(key: string, limit: number, windowMs: number): { allowed: boolean; retryAfterMs: number } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= limit) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + windowMs - now);
      this.buckets.set(key, bucket);
      return { allowed: false, retryAfterMs };
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);
    return { allowed: true, retryAfterMs: 0 };
  }

  canStartConcurrentCrawl(orgId: string, maxConcurrent = 2): boolean {
    const active = this.activeCrawlsByOrg.get(orgId);
    return !active || active.size < maxConcurrent;
  }

  markCrawlStarted(orgId: string, jobId: string): void {
    const set = this.activeCrawlsByOrg.get(orgId) ?? new Set<string>();
    set.add(jobId);
    this.activeCrawlsByOrg.set(orgId, set);
  }

  markCrawlFinished(orgId: string, jobId: string): void {
    const set = this.activeCrawlsByOrg.get(orgId);
    if (!set) return;
    set.delete(jobId);
    if (set.size === 0) {
      this.activeCrawlsByOrg.delete(orgId);
    }
  }

  resetForTests(): void {
    this.buckets.clear();
    this.activeCrawlsByOrg.clear();
  }
}

export const crawlRateLimiter = new InMemoryRateLimiter();

export function enforceCrawlStartLimits(params: {
  orgId: string;
  domain: string;
}): { ok: true } | { ok: false; error: string; retryAfterSeconds: number } {
  if (!crawlRateLimiter.canStartConcurrentCrawl(params.orgId, 2)) {
    return {
      ok: false,
      error: 'Maximum of 2 concurrent crawls already running for this organization. Wait for one to finish.',
      retryAfterSeconds: 30,
    };
  }

  // Max 6 crawls per organization per 10 minutes
  const orgLimit = crawlRateLimiter.checkAndConsume(`org:${params.orgId}`, 6, 10 * 60 * 1000);
  if (!orgLimit.allowed) {
    return {
      ok: false,
      error: 'Organization crawl rate limit reached. Please wait before starting another crawl.',
      retryAfterSeconds: Math.ceil(orgLimit.retryAfterMs / 1000),
    };
  }

  // Cooldown: max 2 manual crawls per domain per 2 minutes
  const domainLimit = crawlRateLimiter.checkAndConsume(`domain:${params.domain.toLowerCase()}`, 2, 2 * 60 * 1000);
  if (!domainLimit.allowed) {
    return {
      ok: false,
      error: `Cooldown active for ${params.domain}. Please wait a moment before re-crawling the same domain.`,
      retryAfterSeconds: Math.ceil(domainLimit.retryAfterMs / 1000),
    };
  }

  return { ok: true };
}
