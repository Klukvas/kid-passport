import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginCodeService } from '../../src/features/auth/login-code.service.js';
import { startApp, type TestApp } from '../helpers/app.js';
import {
  fakeMail,
  letterCount,
  newEmail,
  requestCode,
  resetLimits,
  sentCode,
  verify,
  wrong,
} from '../helpers/auth.js';

const SECOND = 1000;
const HOUR = 3600 * SECOND;
/** The start of an hour, so that no limit window ends in the middle of a test. */
const NOON = new Date('2027-03-01T12:00:00Z');

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));
afterEach(() => vi.useRealTimers());

const clock = () => vi.useFakeTimers({ toFake: ['Date'], now: NOON });
const forward = (ms: number) => vi.setSystemTime(Date.now() + ms);
const post = (email: string) =>
  request(t.server).post('/v1/auth/code').send({ email, locale: 'uk' });

const invalid = [{ path: 'code', code: 'invalid_code' }];
const rejected = async (body: Record<string, unknown>) => {
  const response = await verify(t, body).expect(400);
  expect(response.body.error.fields).toEqual(invalid);
};

/** Twenty wrong codes, five per challenge. */
async function attack(email: string) {
  for (let i = 0; i < 4; i += 1) {
    const { challengeId, code } = await requestCode(t, email);
    for (let j = 0; j < 5; j += 1) await rejected({ challengeId, email, code: wrong(code) });
  }
}

describe('login codes', () => {
  it('signs in once with the mailed code and creates the user', async () => {
    const email = newEmail();
    const { challengeId, code, codeLength } = await requestCode(t, email);
    expect(codeLength).toBe(6);
    expect(code).toMatch(/^\d{6}$/);
    const stored = await t.prisma.loginChallenge.findUniqueOrThrow({ where: { id: challengeId } });
    expect(Buffer.from(stored.codeHash).toString('latin1')).not.toContain(code);

    const response = await verify(t, { challengeId, email, code }).expect(200);
    expect(response.body.user).toMatchObject({ email, locale: 'uk' });
    await rejected({ challengeId, email, code });
  });

  it('normalises the address and keeps one user for it', async () => {
    const email = newEmail();
    const first = await requestCode(t, email);
    const one = await verify(t, { ...pick(first), email: ` ${email.toUpperCase()}` }).expect(200);
    const second = await requestCode(t, email);
    const two = await verify(t, { ...pick(second), email }).expect(200);
    expect(two.body.user.id).toBe(one.body.user.id);
  });

  it('expires after ten minutes', async () => {
    clock();
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    forward(10 * 60 * SECOND);
    await rejected({ challengeId, email, code });
  });

  it('allows five attempts per challenge and no other address', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    await rejected({ challengeId, email: newEmail(), code });
    for (let i = 0; i < 5; i += 1) await rejected({ challengeId, email, code: wrong(code) });
    await rejected({ challengeId, email, code });
  });

  it('counts parallel guesses one by one', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    await Promise.all(
      Array.from({ length: 12 }, () => verify(t, { challengeId, email, code: wrong(code) })),
    );
    const stored = await t.prisma.loginChallenge.findUniqueOrThrow({ where: { id: challengeId } });
    expect(stored.attempts).toBe(5);
  });

  it('can be used once even by parallel requests', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => verify(t, { challengeId, email, code })),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 400, 400, 400, 400, 400]);
    expect(await t.prisma.session.count({ where: { user: { email } } })).toBe(1);
  });

  it('answers the same for known and unknown addresses, before the letter is sent', async () => {
    const known = newEmail();
    const first = await requestCode(t, known);
    await verify(t, { ...pick(first), email: known }).expect(200);

    let release = () => {};
    const blocked = new Promise<void>((resolve) => (release = resolve));
    const send = vi.spyOn(fakeMail(t), 'send').mockReturnValue(blocked);
    await resetLimits(t);
    const responses = [await post(known), await post(newEmail())];
    for (const response of responses) {
      expect(response.status).toBe(202);
      expect(Object.keys(response.body).sort()).toEqual(['challengeId', 'codeLength']);
      expect(response.body.codeLength).toBe(6);
    }
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    release();
    send.mockRestore();
  });

  it.each(['known', 'unknown'])(
    'switches to 12 digits after 20 failures without locking out (%s address)',
    async (kind) => {
      clock();
      const email = newEmail();
      if (kind === 'known') {
        const first = await requestCode(t, email);
        await verify(t, { ...pick(first), email }).expect(200);
      }
      const earlier = await requestCode(t, email);
      await attack(email);

      await rejected({ ...pick(earlier), email });
      const long = await requestCode(t, email);
      expect(long.codeLength).toBe(12);
      expect(long.code).toMatch(/^\d{12}$/);
      await verify(t, { ...pick(long), email }).expect(200);

      forward(24 * HOUR);
      expect((await requestCode(t, email)).codeLength).toBe(6);
    },
  );

  it('forgets failures older than a day', async () => {
    clock();
    const email = newEmail();
    for (let i = 0; i < 4; i += 1) {
      if (i === 3) forward(24 * HOUR);
      const { challengeId, code } = await requestCode(t, email);
      for (let j = 0; j < 5; j += 1) await rejected({ challengeId, email, code: wrong(code) });
    }
    expect((await requestCode(t, email)).codeLength).toBe(6);
  });
});

const pick = ({ challengeId, code }: { challengeId: string; code: string }) => ({
  challengeId,
  code,
});

describe('limits', () => {
  it('waits a minute between letters and allows five per hour', async () => {
    clock();
    const email = newEmail();
    await post(email).expect(202);
    const tooSoon = await post(email).expect(429);
    expect(Number(tooSoon.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i < 4; i += 1) {
      forward(61 * SECOND);
      await post(email).expect(202);
    }
    forward(61 * SECOND);
    await post(email).expect(429);
    await sentCode(t, email, 4);
    expect(letterCount(t, email)).toBe(5);
  });

  it('allows thirty requests per hour from one address', async () => {
    clock();
    for (let i = 0; i < 30; i += 1) await post(newEmail()).expect(202);
    await post(newEmail()).expect(429);
  });

  it('never refuses an e-mail because of requests from elsewhere', async () => {
    clock();
    const codes = t.app.get(LoginCodeService);
    const email = newEmail();
    for (let i = 0; i < 35; i += 1) await codes.request(email, 'uk', `192.0.2.${i}`);
  });

  it('allows thirty checks per hour from one address', async () => {
    clock();
    const email = newEmail();
    const body = { challengeId: '00000000-0000-4000-8000-000000000000', email, code: '000000' };
    for (let i = 0; i < 30; i += 1) await verify(t, body).expect(400);
    await verify(t, body).expect(429);
  });
});
