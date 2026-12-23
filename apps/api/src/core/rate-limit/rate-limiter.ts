import { Injectable } from '@nestjs/common';
import { AppHmac } from '../crypto/app-hmac.js';
import { ApiError } from '../http/errors.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface RateLimit {
  /** E.g. "code-request-ip". */
  action: string;
  /** Who is counted: an IP, a user id, an e-mail. Stored only as an HMAC. */
  subject: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitState {
  allowed: boolean;
  /** Accepted attempts in the window; `limit + 1` for a refused one. */
  count: number;
  /** Zero while another attempt would be accepted at once. */
  retryAfterSeconds: number;
}

/**
 * Sliding windows in Postgres; a limit of 1 is a cooldown since the last accepted attempt.
 * Refused attempts do not extend the wait. The client IP is `request.ip` (see TRUSTED_PROXIES).
 */
@Injectable()
export class RateLimiter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hmac: AppHmac,
  ) {}

  async hit(rule: RateLimit, now = new Date()): Promise<RateLimitState> {
    const size = rule.windowSeconds * 1000;
    const since = new Date(now.getTime() - size);
    const mac = this.hmac.mac('rate-limit', rule.action, String(rule.windowSeconds), rule.subject);
    const key = Buffer.from(mac).toString('base64');
    // One statement: the row lock of the upsert orders concurrent attempts.
    const [row] = await this.prisma.$queryRaw<{ allowed: boolean; hits: Date[] }[]>`
      INSERT INTO rate_limit_buckets AS b (key, hits, allowed, "expiresAt")
      VALUES (${key}, ARRAY[${now}::timestamptz], true, ${new Date(now.getTime() + size)})
      ON CONFLICT (key) DO UPDATE SET (hits, allowed, "expiresAt") = (
        SELECT CASE WHEN count(*) < ${rule.limit}::int
                 THEN array_append(array_agg(h ORDER BY h), ${now}::timestamptz)
                 ELSE array_agg(h ORDER BY h) END,
               count(*) < ${rule.limit}::int,
               GREATEST(max(h), ${now}::timestamptz) + make_interval(secs => ${rule.windowSeconds}::int)
        FROM unnest(b.hits) AS h WHERE h > ${since}::timestamptz)
      RETURNING allowed, hits`;
    const { allowed, hits } = row!;
    const blocking = hits[hits.length - rule.limit];
    return {
      allowed,
      count: allowed ? hits.length : rule.limit + 1,
      retryAfterSeconds: blocking
        ? Math.ceil((blocking.getTime() + size - now.getTime()) / 1000)
        : 0,
    };
  }

  async consume(rule: RateLimit, now = new Date()): Promise<void> {
    const { allowed, retryAfterSeconds } = await this.hit(rule, now);
    if (!allowed) throw new ApiError('RATE_LIMITED', { retryAfterSeconds });
  }
}
