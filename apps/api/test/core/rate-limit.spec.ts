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
  t = await startApp({ controllers: [Limited], variables: { TRUSTED_PROXIES: '127.0.0.1, ::1' } });
});
afterAll(() => t.close());

const rule = { action: 'code', subject: 'person@test.example', limit: 5, windowSeconds: 60 };

describe('rate limiter', () => {
  it('allows exactly the limit under concurrency', async () => {
    const limiter = t.app.get(RateLimiter);
    const now = new Date('2026-12-23T10:00:10Z');
    const results = await Promise.all(Array.from({ length: 40 }, () => limiter.hit(rule, now)));
    const accepted = results.filter((r) => r.allowed);
    expect(accepted.map((r) => r.count).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(results.filter((r) => r.count === 6)).toHaveLength(35);
    expect(results.filter((r) => !r.allowed).every((r) => r.retryAfterSeconds === 60)).toBe(true);
  });

  it('slides the window instead of starting over at a boundary', async () => {
    const limiter = t.app.get(RateLimiter);
    const at = (time: string) => new Date(`2026-12-23T11:${time}Z`);
    const sliding = { ...rule, subject: 'sliding', limit: 2 };
    expect((await limiter.hit(sliding, at('00:30'))).retryAfterSeconds).toBe(0);
    expect((await limiter.hit(sliding, at('00:50'))).retryAfterSeconds).toBe(40);
    expect(await limiter.hit(sliding, at('01:05'))).toMatchObject({
      allowed: false,
      retryAfterSeconds: 25,
    });
    expect((await limiter.hit({ ...sliding, subject: 'b' }, at('01:05'))).allowed).toBe(true);
    // The first attempt has left the window; the second has not.
    expect((await limiter.hit(sliding, at('01:30'))).allowed).toBe(true);
    expect((await limiter.hit(sliding, at('01:40'))).allowed).toBe(false);
  });

  it('keeps a cooldown from the last accepted attempt, also under concurrency', async () => {
    const limiter = t.app.get(RateLimiter);
    const at = (time: string) => new Date(`2026-12-23T12:${time}Z`);
    const letter = { action: 'letter', subject: 'a', limit: 1, windowSeconds: 60 };
    expect((await limiter.hit(letter, at('00:59'))).allowed).toBe(true);
    const early = await Promise.all(
      Array.from({ length: 5 }, () => limiter.hit(letter, at('01:00'))),
    );
    expect(early.map((r) => r.allowed)).toEqual(Array(5).fill(false));
    // Refused attempts did not move the cooldown.
    expect((await limiter.hit(letter, at('01:59'))).allowed).toBe(true);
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
