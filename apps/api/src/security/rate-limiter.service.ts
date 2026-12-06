import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';

export interface HitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets. */
  resetSec: number;
}

/** Fixed-window counters in Redis. Fails open (and logs) if Redis is unreachable so an outage never locks everyone out. */
@Injectable()
export class RateLimiter {
  private readonly log = new Logger(RateLimiter.name);
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  private slot(key: string, windowSec: number, now: number) {
    const idx = Math.floor(now / 1000 / windowSec);
    return { k: `rl:${key}:${idx}`, resetSec: Math.max(1, (idx + 1) * windowSec - Math.floor(now / 1000)) };
  }

  async hit(key: string, limit: number, windowSec: number, now = Date.now()): Promise<HitResult> {
    const { k, resetSec } = this.slot(key, windowSec, now);
    try {
      const res = await this.redis.multi().incr(k).expire(k, windowSec + 1, 'NX').exec();
      const n = Number(res?.[0]?.[1] ?? 1);
      return { allowed: n <= limit, limit, remaining: Math.max(0, limit - n), resetSec };
    } catch (e) {
      this.log.error(`rate limiter unavailable, failing open: ${(e as Error).message}`);
      return { allowed: true, limit, remaining: limit, resetSec };
    }
  }

  /** Read a counter without incrementing it. */
  async peek(key: string, limit: number, windowSec: number, now = Date.now()): Promise<HitResult> {
    const { k, resetSec } = this.slot(key, windowSec, now);
    try {
      const n = Number((await this.redis.get(k)) ?? 0);
      return { allowed: n < limit, limit, remaining: Math.max(0, limit - n), resetSec };
    } catch {
      return { allowed: true, limit, remaining: limit, resetSec };
    }
  }
}
