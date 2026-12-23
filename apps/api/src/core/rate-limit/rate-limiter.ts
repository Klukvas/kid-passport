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
  count: number;
  retryAfterSeconds: number;
}

/** Fixed windows in Postgres. The client IP is `request.ip` (see TRUST_PROXY_HOPS). */
@Injectable()
export class RateLimiter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hmac: AppHmac,
  ) {}

  /** Counts one attempt, refused ones included. */
  async hit(rule: RateLimit, now = new Date()): Promise<RateLimitState> {
    const size = rule.windowSeconds * 1000;
    const start = Math.floor(now.getTime() / size) * size;
    const key = Buffer.from(this.hmac.mac('rate-limit', rule.action, rule.subject)).toString(
      'base64',
    );
    const [row] = await this.prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO rate_limit_buckets (key, "windowStart", count, "expiresAt")
      VALUES (${key}, ${new Date(start)}, 1, ${new Date(start + size)})
      ON CONFLICT (key, "windowStart") DO UPDATE SET count = rate_limit_buckets.count + 1
      RETURNING count`;
    const count = row!.count;
    return {
      allowed: count <= rule.limit,
      count,
      retryAfterSeconds: Math.ceil((start + size - now.getTime()) / 1000),
    };
  }

  async consume(rule: RateLimit, now = new Date()): Promise<void> {
    const { allowed, retryAfterSeconds } = await this.hit(rule, now);
    if (!allowed) throw new ApiError('RATE_LIMITED', { retryAfterSeconds });
  }
}
