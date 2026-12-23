import { Controller, Get, Req } from '@nestjs/common';
import { type Request } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Public } from '../../src/core/authz/declarations.js';
import { RateLimiter } from '../../src/core/rate-limit/rate-limiter.js';
import { startApp, type TestApp } from '../helpers/app.js';

@Controller('limited')
class Limited {
  constructor(private readonly limiter: RateLimiter) {}

  @Public('test')
  @Get()
  async get(@Req() req: Request) {
    await this.limiter.consume({
      action: 'limited',
      subject: req.ip!,
      limit: 2,
      windowSeconds: 3600,
    });
    return { ip: req.ip };
  }
}

let t: TestApp;
beforeAll(async () => {
  t = await startApp({ controllers: [Limited], variables: { TRUST_PROXY_HOPS: '1' } });
});
afterAll(() => t.close());

const rule = { action: 'code', subject: 'person@test.example', limit: 5, windowSeconds: 60 };

describe('rate limiter', () => {
  it('allows exactly the limit under concurrency', async () => {
    const limiter = t.app.get(RateLimiter);
    const now = new Date('2026-12-23T10:00:10Z');
    const results = await Promise.all(Array.from({ length: 40 }, () => limiter.hit(rule, now)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.map((r) => r.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
    expect(results[0]!.retryAfterSeconds).toBe(50);
  });

  it('starts again in the next window and counts subjects apart', async () => {
    const limiter = t.app.get(RateLimiter);
    const at = (time: string) => new Date(`2026-12-23T11:${time}Z`);
    for (let i = 0; i < 6; i++) await limiter.hit(rule, at('00:00'));
    expect((await limiter.hit(rule, at('00:59'))).allowed).toBe(false);
    expect((await limiter.hit({ ...rule, subject: 'b' }, at('00:59'))).allowed).toBe(true);
    expect((await limiter.hit(rule, at('01:00'))).allowed).toBe(true);
  });

  it('stores no address', async () => {
    const rows = await t.prisma.rateLimitBucket.findMany();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => !r.key.includes('@') && r.key.length === 44)).toBe(true);
  });

  it('answers 429 with Retry-After, counting by the address the trusted proxy saw', async () => {
    // A client can prepend anything; only the last hop comes from our proxy.
    const get = (forwarded: string) =>
      request(t.server).get('/v1/limited').set('X-Forwarded-For', forwarded);
    expect((await get('6.6.6.6, 1.1.1.1').expect(200)).body).toEqual({ ip: '1.1.1.1' });
    await get('7.7.7.7, 1.1.1.1').expect(200);
    const refused = await get('8.8.8.8, 1.1.1.1').expect(429);
    expect(refused.body.error.code).toBe('RATE_LIMITED');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    await get('2.2.2.2').expect(200);
  });
});
