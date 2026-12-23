import { parseAccessHeader } from '@kp/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../helpers/app.js';
import { bearer, newEmail, refresh, requestCode, signIn, verify } from '../helpers/auth.js';
import { addMember, later } from '../helpers/factories.js';
import { createKeyedFamily, createPerson } from '../helpers/family.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

const access = (token: string) => request(t.server).get('/v1/me/access').set(bearer(token));

describe('X-KP-Access', () => {
  it('is on the answers of verify and refresh', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    const signedIn = await verify(t, { challengeId, email, code }).expect(200);
    expect(signedIn.headers['x-kp-access']).toBe('none');

    const { familyId } = await createKeyedFamily(t);
    await addMember(t.prisma, familyId, signedIn.body.user.id, 'RELATIVE');
    const refreshed = await refresh(t, signedIn.body.refreshToken).expect(200);
    expect(refreshed.headers['x-kp-access']).toBe(`${familyId}:1:RELATIVE`);
  });

  it('lists a family right after it was created', async () => {
    const { accessToken } = await signIn(t);
    const created = await request(t.server)
      .post('/v1/families')
      .set(bearer(accessToken))
      .send({ child: { firstName: 'Марія', birthDate: '2022-01-01' } })
      .expect(201);
    expect(created.headers['x-kp-access']).toBe(`${created.body.family.id}:1:PARENT`);
  });

  it('follows role changes, expiry and removal on the next answer', async () => {
    const { familyId } = await createKeyedFamily(t);
    const person = await createPerson(t, { familyId, role: 'NANNY' });
    const where = { id: person.membershipId };
    const header = async () =>
      parseAccessHeader((await access(person.token).expect(200)).headers['x-kp-access']);

    expect(await header()).toEqual([{ familyId, version: 1, role: 'NANNY' }]);
    await t.prisma.membership.update({ where, data: { role: 'RELATIVE', version: 2 } });
    expect(await header()).toEqual([{ familyId, version: 2, role: 'RELATIVE' }]);
    await t.prisma.membership.update({ where, data: { expiresAt: later(-1000) } });
    expect(await header()).toEqual([]);
    await t.prisma.membership.update({ where, data: { expiresAt: null, status: 'REMOVED' } });
    const denied = await request(t.server)
      .get(`/v1/families/${familyId}`)
      .set(bearer(person.token))
      .expect(404);
    expect(denied.headers['x-kp-access']).toBe('none');
  });

  it('is absent for web sessions', async () => {
    const email = newEmail();
    const { challengeId, code } = await requestCode(t, email);
    const response = await verify(t, { challengeId, email, code, client: 'web' })
      .set('Origin', 'https://web.test')
      .expect(200);
    expect(response.headers['x-kp-access']).toBeUndefined();
  });
});
