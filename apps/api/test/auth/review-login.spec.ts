import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewAccount } from '../../src/features/auth/review-account.js';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, letterCount, resetLimits, sentCode, verify, wrong } from '../helpers/auth.js';
import { addMember } from '../helpers/factories.js';
import { createKeyedFamily } from '../helpers/family.js';

const email = 'review@test.example';
const code = 'Review-code-0123456789';

let t: TestApp;
beforeAll(async () => {
  t = await startApp({
    variables: {
      REVIEW_LOGIN_EMAIL: 'Review@test.example',
      REVIEW_LOGIN_CODE: code,
      REVIEW_LOGIN_UNTIL: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    },
  });
});
afterAll(() => t.close());
beforeEach(() => resetLimits(t));
afterEach(() => vi.useRealTimers());

async function challenge() {
  const response = await request(t.server)
    .post('/v1/auth/code')
    .send({ email, locale: 'en' })
    .expect(202);
  return response.body as { challengeId: string; codeLength: number };
}

describe('store review login', () => {
  it('accepts the configured code, sends no letter and never creates a family', async () => {
    const { challengeId, codeLength } = await challenge();
    expect(codeLength).toBe(12);
    await verify(t, { challengeId, email, code: wrong(code) }).expect(400);
    const signedIn = await verify(t, { challengeId, email, code }).expect(200);
    expect(letterCount(t, email)).toBe(0);
    await request(t.server)
      .post('/v1/families')
      .set(bearer(signedIn.body.accessToken as string))
      .send({ child: { firstName: 'Demo', birthDate: '2022-01-01' } })
      .expect(403);
  });

  it('works like any other address after REVIEW_LOGIN_UNTIL', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 4 * 86_400_000 });
    const { challengeId, codeLength } = await challenge();
    expect(codeLength).toBe(6);
    await sentCode(t, email);
    await verify(t, { challengeId, email, code }).expect(400);
  });

  it('stops the start when the user is in a second family', async () => {
    const user = await t.prisma.user.upsert({
      where: { email },
      create: { id: '00000000-0000-4000-8000-00000000000a', email },
      update: {},
    });
    const review = t.app.get(ReviewAccount);
    await addMember(t.prisma, (await createKeyedFamily(t)).familyId, user.id, 'PARENT');
    await expect(review.onModuleInit()).resolves.toBeUndefined();
    await addMember(t.prisma, (await createKeyedFamily(t)).familyId, user.id, 'RELATIVE');
    await expect(review.onModuleInit()).rejects.toThrow('more than one family');
  });
});
