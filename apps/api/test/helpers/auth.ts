import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { vi } from 'vitest';
import { FakeMail, MAIL } from '../../src/core/mail/mail.js';
import { type TestApp } from './app.js';

export const newEmail = () => `${randomUUID()}@test.example`;
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export const fakeMail = (t: TestApp) => t.app.get<FakeMail>(MAIL);

/** Forgets the rate-limit counters, for tests that sign in many times. */
export async function resetLimits(t: TestApp): Promise<void> {
  await t.prisma.rateLimitBucket.deleteMany();
}

/** The code of the latest letter to the address; letters leave after the response. */
export function sentCode(t: TestApp, email: string, after = 0): Promise<string> {
  return vi.waitFor(() => {
    const letters = fakeMail(t).messages.filter((m) => m.to === email && m.code);
    if (letters.length <= after) throw new Error('no letter yet');
    return letters.at(-1)!.code!;
  });
}

export const letterCount = (t: TestApp, email: string) =>
  fakeMail(t).messages.filter((m) => m.to === email && m.code).length;

export async function requestCode(t: TestApp, email: string) {
  await resetLimits(t);
  const before = letterCount(t, email);
  const response = await request(t.server)
    .post('/v1/auth/code')
    .send({ email, locale: 'uk' })
    .expect(202);
  const code = await sentCode(t, email, before);
  return { ...(response.body as { challengeId: string; codeLength: number }), code };
}

export const verify = (t: TestApp, body: Record<string, unknown>) =>
  request(t.server)
    .post('/v1/auth/verify')
    .send({ client: 'mobile', ...body });

export async function signIn(t: TestApp, email = newEmail()) {
  const { challengeId, code } = await requestCode(t, email);
  const response = await verify(t, { challengeId, email, code }).expect(200);
  return {
    email,
    ...(response.body as { accessToken: string; refreshToken: string; user: { id: string } }),
  };
}

export const refresh = (t: TestApp, refreshToken: string) =>
  request(t.server).post('/v1/auth/refresh').send({ refreshToken });

/** A different code of the same length. */
export const wrong = (code: string) => (code[0] === '0' ? '1' : '0') + code.slice(1);
